import { clip, step, voices } from '../public/model.mjs'
import { phrase, phraseDefaults, styles } from '../public/phrase.mjs'
import { euclidean, scaleNote, scales, transpose } from '../public/sequence.mjs'
import { array, bool, choice, integer, number, object, string } from './schema.mjs'
import { ProjectError } from './store.mjs'

export const index = integer(0, 7)
export const projectFields = {
  name: string(64), bpm: integer(60, 200), swing: number(0, 0.75), humanize: number(0, 1, 'Seeded variation in velocity and timing'),
  root: integer(0, 11, 'C=0'), scale: choice(scales),
  seed: integer(1, 2147483646, 'Probability seed')
}
const unit = number(0, 1)
const gain = number(0, 1.5)
const eq = number(-12, 12, 'dB')
const midi = integer(0, 127)
const position = integer(0, 63)
const event = {
  notes: array(midi, 6, 'Unique MIDI pitches, defaults to track note'),
  degrees: array(integer(-64, 64), 6, 'Zero-based scale degrees. Negative degrees allowed. Omit notes if using degrees.'),
  octave: integer(-1, 9, 'With degrees, defaults to 3 (C3 = 48)'),
  velocity: number(0.01, 1), gate: number(0.1, 64, 'Sixteenths'), chance: unit,
  repeat: integer(1, 8, 'Hits per step'), shift: number(-0.45, 0.45, 'Sixteenths'),
  cutoff: unit, slice: integer(0, 15, 'Slice within trimmed sample')
}
const endpoints = items => ({ ...array(items, 2, 'Song only. Values at first and last sixteenth.'), minItems: 2 })
const section = object({
  scene: index, bars: integer(1, 32),
  tempo: endpoints(integer(40,220,'Section BPM, linear in beat position')),
  automation: object({
    gain: endpoints(gain), filter: endpoints(number(-1, 1)), crossfade: endpoints(number(-1, 1))
  })
}, ['scene', 'bars'])
const ramp = object({ from: unit, to: unit }, ['from', 'to'])
const phraseControls = {
  style: choice(styles),
  degrees: { ...array(integer(-7, 7), 4, 'One zero-based scale degree per bar.'), minItems: 4 },
  octave: integer(1, 5), size: integer(2, 5, 'Chord size'), inversion: integer(0, 4),
  spread: bool('Use open voicings'), hits: integer(1, 16, 'Hits per bar'),
  rotation: integer(-15, 15, 'Sixteenths'), variation: integer(0, 99)
}
// Advertise the same defaults in the standalone tool and in clip batches.
export const phraseFields = Object.fromEntries(Object.entries(phraseControls).map(
  ([key, field]) => [key, { ...field, default: phraseDefaults[key] }]
))

const clipEdit = object({
  scene: index, track: index,
  copyFrom: object({ scene: index, track: index }, ['scene', 'track']),
  phrase: object(phraseFields, ['style']),
  length: integer(1, 64, 'Sixteenths. Truncates or pads with silence.'),
  clear: bool('Start with rests'),
  euclidean: object({
    hits: integer(1, 64, 'Replace with evenly spaced hits'),
    rotation: integer(-64, 64), ...event
  }, ['hits']),
  remove: array(position, 64),
  events: array(object({ at: position, ...event }, ['at']), 64, 'Replace only the listed steps'),
  reverse: bool('Reverse step order'), rotate: integer(-64, 64, 'Positive moves later'),
  transpose: integer(-127, 127, 'Semitones'), cutoffRamp: ramp, velocityRamp: ramp
}, ['scene', 'track'], 3)

export const editFields = {
  dryRun: bool('Check the batch and preview the resulting project without saving'),
  project: object(projectFields, [], 1),
  master: object({
    gain, filter: number(-1, 1, 'Low-pass to high-pass, 0 bypasses'),
    delay: number(0, 0.9, 'Feedback'), reverb: unit, pump: unit, drive: unit,
    crossfade: number(-1, 1, 'A to B, center plays both')
  }, [], 1),
  tracks: array(object({
    track: index, name: string(24), voice: choice(voices), note: midi, gain, pan: number(-1, 1),
    mute: bool(), solo: bool(), bus: choice(['A', 'B', 'THRU']), low: eq, mid: eq, high: eq,
    cutoff: unit, resonance: unit, attack: unit, decay: number(0.02, 3), tone: unit,
    drive: unit, delay: unit, reverb: unit, tune: number(-24, 24, 'Semitones'),
    sample: object({ start: unit, end: unit, reverse: bool(), root: midi,
      cuts: { ...array(unit,15,'Interior slice positions relative to the trimmed sample'), minItems:15 } }, [], 1)
  }, ['track'], 2), 8, 'Patch mixer or instrument. Sample controls require audio already loaded in the browser.'),
  scenes: array(object({
    scene: index, name: string(24), copyFrom: integer(0, 7, 'Copy all eight clips, preserving target name')
  }, ['scene'], 2), 8),
  clips: array(clipEdit, 64, 'Ordered. Copy, resize, clear or fill, remove, replace, reverse, rotate, transpose, ramp.'),
  arrangement: array(section, 64, 'Replace the running order and section automation. At most 256 bars total.')
}

function invalid(reason) {
  throw new ProjectError(400, reason)
}

function makeEvent(project, track, { notes, degrees, octave, ...params }) {
  if (notes && degrees) invalid('Choose either notes or degrees')
  if (octave !== undefined && !degrees) invalid('Octave requires degrees')
  const pitches = degrees?.map(d => scaleNote(project, d, octave ?? 3)) ?? notes ?? [project.tracks[track].note]
  if (new Set(pitches).size !== pitches.length) invalid('Use distinct pitches within the MIDI range')
  return step(pitches, params)
}

function rewrite(project, edit) {
  const { scene, track, copyFrom, clear, length, events, remove } = edit
  const row = project.scenes[scene].clips
  if (edit.phrase && (copyFrom || clear || edit.euclidean)) {
    invalid('Use one source per clip edit. A phrase replaces the previous pattern.')
  }
  let source = copyFrom ? project.scenes[copyFrom.scene].clips[copyFrom.track] : row[track]
  if (edit.phrase) source = phrase(project, track, edit.phrase)
  const next = clip(length ?? source.length)
  if (edit.euclidean) {
    const { hits, rotation, ...hit } = edit.euclidean
    if (hits > next.length) invalid('Euclidean hits exceed clip length')
    next.steps = euclidean(next.length, hits, rotation ?? 0).map(on => on ? makeEvent(project, track, hit) : null)
  } else if (!clear) {
    for (let i = 0; i < Math.min(next.length, source.length); i++) {
      next.steps[i] = structuredClone(source.steps[i])
    }
  }
  function check(at) {
    if (at >= next.length) invalid(`Step ${at} outside clip of length ${next.length}`)
  }
  for (const at of remove ?? []) {
    check(at)
    next.steps[at] = null
  }
  for (const { at, ...hit } of events ?? []) {
    check(at)
    next.steps[at] = makeEvent(project, track, hit)
  }
  if (edit.reverse) next.steps.reverse()
  if (edit.rotate) {
    const split = -edit.rotate % next.length
    next.steps = next.steps.slice(split).concat(next.steps.slice(0, split))
  }
  next.steps.forEach((hit, i) => {
    if (!hit) return
    const t = i / Math.max(1, next.length - 1)
    const interpolate = ({ from, to }) => from * (1 - t) + to * t
    if (edit.cutoffRamp) hit.cutoff = interpolate(edit.cutoffRamp)
    if (edit.velocityRamp) hit.velocity = Math.max(0.01, interpolate(edit.velocityRamp))
  })
  row[track] = edit.transpose ? transpose(next, edit.transpose) : next
}

// Mutate the private copy that came from Store.read(). Publish only after the
// entire batch, including relationships across fields, has passed validation.
export function applyEdits(project, input) {
  if (!(input.project || input.master || input.tracks || input.scenes || input.clips || input.arrangement)) {
    invalid('Provide a project, master, tracks, scenes, clips or arrangement edit')
  }
  Object.assign(project, input.project)
  Object.assign(project.master, input.master)
  for (const { track, sample, ...patch } of input.tracks ?? []) {
    const lane = project.tracks[track]
    Object.assign(lane, patch)
    if (sample) {
      if (!lane.sample) invalid(`Load a sample in track ${track} first`)
      Object.assign(lane.sample, sample)
    }
  }
  for (const { scene, copyFrom, name } of input.scenes ?? []) {
    const row = project.scenes[scene]
    if (copyFrom !== undefined) row.clips = structuredClone(project.scenes[copyFrom].clips)
    if (name !== undefined) row.name = name
  }
  for (const edit of input.clips ?? []) rewrite(project, edit)
  if (input.arrangement) project.arrangement = input.arrangement
}
