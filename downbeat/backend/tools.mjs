import { createProject, presets } from '../public/model.mjs'
import { automationAt, render, sceneBars, totalBars, songSeconds, tempoAt } from '../public/sequence.mjs'
import { exportMidi } from '../public/midi.mjs'
import { analyze, compare, scaleMidi, triggerTick } from './review.mjs'
import { applyEdits, editFields, index, phraseFields, projectFields } from './edits.mjs'
import { array, checkInput, choice, integer, object, string } from './schema.mjs'
import { checkProject, ProjectError } from './store.mjs'

const id = string(36, 'Project ID returned by list_projects or create_project')
const revision = integer(1, Number.MAX_SAFE_INTEGER)
const read = { id, revision }
const definitions = new Map()

function tool(name, description, inputSchema, readOnlyHint, run) {
  definitions.set(name, {
    definition: {
      name, description, inputSchema,
      annotations: {
        readOnlyHint,
        destructiveHint: ['edit_project', 'write_phrase', 'restore_project'].includes(name),
        idempotentHint: readOnlyHint,
        openWorldHint: false
      }
    },
    run
  })
}

function metadata({ project, ...summary }) {
  return summary
}

function describeClip(record, scene, track) {
  const { length, steps } = record.project.scenes[scene].clips[track]
  return {
    ...metadata(record), scene, track, length,
    events: steps.flatMap((step, at) => step ? [{ at, ...step }] : [])
  }
}

function edit(store, input) {
  const record = store.read(input.id)
  if (record.revision !== input.revision) {
    throw new ProjectError(409, 'Project changed. Inspect it again before editing.', record.revision)
  }
  applyEdits(record.project, input)
  if (input.dryRun) {
    checkProject(record.project)
    return record
  }
  return store.save(record.project, 'agent', input.id, input.revision)
}

function instrument(track, index) {
  const { sample, ...fields } = track
  if (!sample) return { track: index, ...fields }
  const { data, ...settings } = sample
  return { track: index, ...fields, sample: settings }
}

function overview({ project, ...meta }) {
  const { tracks, scenes, arrangement, ...settings } = project
  const bars = totalBars(project)
  return {
    ...meta, ...settings,
    scaleMidiOctave3: scaleMidi(project),
    bars, seconds: songSeconds(project), arrangement,
    tracks: tracks.map(instrument),
    scenes: scenes.map(({ name, clips }, scene) => ({
      scene, name, lengths: clips.map(c => c.length),
      hits: clips.map(c => c.steps.filter(Boolean).length)
    }))
  }
}

tool('list_projects', 'List saved Downbeat projects, newest first.', object({}), true,
  store => ({ projects: store.list() }))

tool('create_project', 'Create a new project. Defaults to an empty set. Root and scale guide subsequent edits.',
  object({ preset: choice(presets), ...projectFields }, ['name']), false,
  (store, { preset = 'empty', ...settings }) => {
    const project = Object.assign(createProject(preset), settings)
    return overview(store.save(project, 'agent'))
  })

tool('fork_project', 'Save an independent copy of the latest or a specified revision, including audio.',
  object({ ...read, name: projectFields.name }, ['id', 'name']), false,
  (store, { id, name, revision }) => {
    const { project } = store.read(id, revision)
    project.name = name
    return overview(store.save(project, 'agent'))
  })

tool('inspect_project', 'Inspect key, mixer, instruments, arrangement and per-track clip lengths and hit counts in each scene. Omits sample data. Defaults to latest.',
  object(read, ['id']), true, (store, { id, revision }) => overview(store.read(id, revision)))

tool('read_clip', 'Read all occupied steps of one clip. Indices start at zero. All times are sixteenths. Defaults to latest.',
  object({ ...read, scene: index, track: index }, ['id', 'scene', 'track']), true,
  (store, { id, revision, scene, track }) => describeClip(store.read(id, revision), scene, track))

tool('write_phrase', 'Replace one clip with four bars of chords, arpeggio, bass or drums in the project key. Returns the generated steps. Use dryRun to preview. Use edit_project with clips[].phrase to write several tracks together.',
  object({
    ...read, scene: index, track: index, ...phraseFields,
    dryRun: { ...editFields.dryRun, description: 'Return generated steps without saving.' }
  }, ['id', 'revision', 'scene', 'track', 'style']), false,
  (store, { id, revision, scene, track, dryRun = false, ...phrase }) => {
    const record = edit(store, { id, revision, dryRun, clips: [{ scene, track, phrase }] })
    return { dryRun, ...describeClip(record, scene, track) }
  })

tool('preview_timeline', 'Run the Blood sequencer for the song or one scene. Return scheduled triggers with times and durations in seconds, including muted tracks, probability, swing and repeats. This does not measure audio levels.',
  object({
    ...read, scene: index, offset: integer(0, 262144), limit: integer(1, 128),
    automationTicks: array(integer(0, 4095), 64, 'Song only. Read master controls at these zero-based sixteenths.')
  }, ['id']), true,
  (store, { id, revision, scene, offset = 0, limit = 24, automationTicks }) => {
    const record = store.read(id, revision)
    const project = record.project
    const ticks = totalBars(project) * 16
    if (automationTicks && (scene !== undefined || automationTicks.some(t => t >= ticks))) {
      throw new ProjectError(400, 'Select automation ticks inside the song and omit scene')
    }
    const { events, seconds } = render(project, scene ?? null)
    const byTrack = Array(8).fill(0)
    for (const event of events) byTrack[event.track]++
    const page = events.slice(offset, offset + limit)
    if (scene === undefined && !automationTicks && project.arrangement.some(s => s.automation || s.tempo)) {
      automationTicks = [...new Set(page.map(event => triggerTick(project, event.time, ticks)))]
    }
    return {
      ...metadata(record), seconds, triggers: events.length, byTrack, offset, events: page,
      automation: automationTicks?.map(tick => ({ tick, ...automationAt(project, tick),
        ...(project.arrangement.some(s => s.tempo) ? { bpm: tempoAt(project, tick) } : {}) }))
    }
  })

tool('edit_project', 'Apply one atomic batch to the inspected revision. Use zero-based indices, MIDI notes or scale degrees and sixteenth-note steps. Project, mixer and scene edits precede clip edits. dryRun previews without saving. On conflict, inspect again and rebase the edits.',
  object({ ...read, ...editFields }, ['id', 'revision']), false,
  (store, input) => {
    const record = edit(store, input)
    return input.dryRun ? { dryRun: true, ...overview(record) } : metadata(record)
  })

tool('analyze_arrangement', 'Find blocked tracks, nominal pitch classes outside the scale before tuning, and sections or bars without new triggers. Track counts include all scheduled events. Section counts reflect master automation and exclude blocked tracks. The analysis uses score events and mixer settings.',
  object(read, ['id']), true, (store, { id, revision }) => {
    const record = store.read(id, revision)
    return { ...metadata(record), ...analyze(record.project) }
  })

tool('compare_revisions', 'Locate changed project, mixer, track, scene and clip fields. Step indices refer to changed events. The destination defaults to the latest revision.',
  object({ id, from: revision, to: revision }, ['id', 'from']), true,
  (store, { id, from, to }) => {
    const before = store.read(id, from)
    const after = store.read(id, to)
    return { id, from, to: after.revision, ...compare(before.project, after.project) }
  })

tool('export_midi', 'Write a new local MIDI file in the Downbeat exports directory. Defaults to the full song. Supply a scene to export one cycle instead. Honors mute and solo. Audio and effects stay in the project.',
  object({ ...read, scene: index }, ['id']), false,
  (store, { id, revision, scene }) => {
    const record = store.read(id, revision)
    const project = record.project
    if (scene !== undefined) project.arrangement = [{ scene, bars: sceneBars(project, scene) }]
    const { events, seconds } = render(project)
    const bytes = exportMidi(project, events, seconds)
    return { ...metadata(record), file: store.writeMidi(bytes), bytes: bytes.length, seconds }
  })

tool('project_history', 'List recent revisions including the current head, latest first. Defaults to 16.',
  object({ id, limit: integer(1, 128) }, ['id']), true,
  (store, { id, limit = 16 }) => ({ history: store.history(id).slice(0, limit) }))

tool('restore_project', 'Append the saved target revision as a new head. Supply the current revision for conflict protection.',
  object({ ...read, target: revision }, ['id', 'revision', 'target']), false,
  (store, { id, revision, target }) => {
    const { project } = store.read(id, target)
    return metadata(store.save(project, 'agent', id, revision))
  })

export const tools = Array.from(definitions.values(), entry => entry.definition)

export function call(store, name, args) {
  const { definition, run } = definitions.get(name)
  checkInput(args, definition.inputSchema)
  return run(store, args)
}
