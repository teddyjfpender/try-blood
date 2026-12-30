import test from 'node:test'
import assert from 'node:assert/strict'
import { connect, session, silence } from './mcp-client.mjs'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { Store, historyLimit } from '../backend/store.mjs'
import { createProject } from '../public/model.mjs'
import { exportMidi } from '../public/midi.mjs'
import { render } from '../public/sequence.mjs'
import { phrase, phraseDefaults } from '../public/phrase.mjs'

test('stdio discovery, notifications, malformed requests and tool errors', { timeout: 30000 }, async t => {
  const { rpc, call, write, read } = await connect(session(t).run)
  const { tools } = (await rpc('tools/list')).result
  assert.ok(tools.some(tool => tool.name === 'edit_project'))
  assert.ok(tools.every(tool => tool.inputSchema.additionalProperties === false))
  write('{')
  assert.equal(JSON.parse(await read()).error.code, -32700)
  assert.equal((await rpc('unsupported')).error.code, -32601)
  assert.equal((await rpc('tools/call', { name: 'unknown' })).error.code, -32602)
  await call('create_project', { name: 'Bad', bpm: 12 }, 400)
  await call('create_project', { name: 'Bad', filename: 'unknown' }, 400)
  await call('inspect_project', { id: 'missing' }, 404)
  assert.deepEqual(await call('list_projects'), { projects: [] })
})

test('compose, preview, vary, fork and restore through real MCP with Blood timing', { timeout: 30000 }, async t => {
  const { run, home } = session(t)
  const { call } = await connect(run)
  const { id, revision } = await call('create_project', { name: 'Study', bpm: 120 })
  const edits = {
    id, revision, project: { root: 2, scale: 'dorian', swing: 0.2 },
    master: { filter: -0.36, delay: 0.48 },
    tracks: [{ track: 5, voice: 'pad', pan: 0.2, low: -3 }],
    scenes: [{ scene: 1, name: 'Lift' }],
    clips: [
      { scene: 0, track: 5, events: [{ at: 1, degrees: [0, 2, 4], octave: 3, gate: 4, repeat: 2 }] },
      { scene: 1, track: 5, copyFrom: { scene: 0, track: 5 }, rotate: -1, transpose: 12 },
      { scene: 1, track: 2, length: 8, euclidean: { hits: 3, rotation: 1 }, cutoffRamp: { from: 0.2, to: 1 } }
    ],
    arrangement: [{ scene: 0, bars: 1 }, { scene: 1, bars: 1 }]
  }
  const preview = await call('edit_project', { ...edits, dryRun: true })
  assert.equal(preview.scenes[1].hits[2], 3)
  assert.equal(preview.seconds, 4)
  assert.equal((await call('inspect_project', { id })).bars, 4)
  assert.equal((await call('edit_project', edits)).revision, 2)
  assert.equal((await call('edit_project', edits, 409)).revision, 2)
  const clip = await call('read_clip', { id, scene: 1, track: 5 })
  assert.equal(clip.events[0].at, 0)
  assert.deepEqual(clip.events[0].notes, [62, 65, 69])
  const timeline = await call('preview_timeline', { id })
  assert.equal(timeline.triggers, 10)
  assert.equal(timeline.byTrack[2], 6)
  assert.equal(timeline.events[0].time, 0.1375)
  const store = new Store(home)
  const record = store.read(id)
  store.close()
  assert.deepEqual(timeline.events, JSON.parse(JSON.stringify(render(record.project).events)))
  assert.equal(record.project.tracks[5].low, -3)
  assert.equal(record.project.master.filter, -0.36)
  assert.equal(record.project.scenes[1].name, 'Lift')

  const diff = await call('compare_revisions', { id, from: 1 })
  assert.equal(diff.to, 2)
  assert.ok(diff.settings.includes('arrangement'))
  assert.deepEqual(diff.master, ['filter', 'delay'])
  assert.deepEqual(diff.scenes[0].clips[0].steps, [1])
  const analysis = await call('analyze_arrangement', { id })
  assert.deepEqual(analysis.sections.map(s => s.triggers), [2, 8])
  assert.deepEqual(analysis.tracks[5].outsideScale, [])

  const midi = await call('export_midi', { id })
  assert.equal(dirname(midi.file), join(home, 'exports'))
  const { events, seconds } = render(record.project)
  assert.deepEqual(new Uint8Array(readFileSync(midi.file)), exportMidi(record.project, events, seconds))
  const excerpt = await call('export_midi', { id, scene: 0 })
  assert.equal(excerpt.seconds, 2)
  assert.notEqual(excerpt.file, midi.file)
  await call('export_midi', { id, path: 'custom.mid' }, 400)
  assert.equal((await call('inspect_project', { id })).revision, 2)

  // A late failure must roll back earlier changes to the mixer and clips.
  for (const bad of [
    { clips: [{ scene: 0, track: 0, length: 4, events: [{ at: 4 }] }] },
    { clips: [{ scene: 0, track: 0, events: [{ at: 1, notes: [0], degrees: [1] }] }] },
    { tracks: [{ track: 5, sample: { start: 0.1 } }] },
    { arrangement: Array(9).fill({ scene: 0, bars: 32 }) }
  ]) await call('edit_project', { ...edits, revision: 2, project: { bpm: 150 }, ...bad }, 400)
  assert.equal((await call('inspect_project', { id })).bpm, 120)
  const fork = await call('fork_project', { id, name: 'Alternate' })
  assert.notEqual(fork.id, id)
  assert.equal((await call('restore_project', { id, revision: 2, target: 1 })).revision, 3)
  assert.equal((await call('inspect_project', { id })).bars, 4)
  assert.equal((await call('inspect_project', { id: fork.id })).bars, 2)
  await call('edit_project', {
    id: fork.id, revision: 1, master: { crossfade: -1 },
    clips: [{ scene: 0, track: 5, events: [{ at: 10, notes: [61] }] }]
  })
  const review = await call('analyze_arrangement', { id: fork.id })
  assert.deepEqual(review.tracks[5].outsideScale, ['C♯'])
  assert.equal(review.tracks[5].blockedBy, 'crossfader')
  assert.deepEqual(review.sections[0].barsWithoutTriggers, [0])
  const { history } = await call('project_history', { id })
  assert.deepEqual(history.map(h => h.revision), [3, 2, 1])
})

test('browser API and separate MCP process share live, revision-checked edits', { timeout: 30000 }, async t => {
  const { run } = session(t)
  const server = run('server.mjs')
  const url = (await server.read()).split(' ')[1]
  const { rpc, call } = await connect(run)
  const projects = url + '/api/projects'
  const write = (url, method, body) => fetch(url, {
    method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }
  })
  assert.deepEqual(await (await fetch(projects)).json(), { projects: [] })
  assert.equal((await fetch(url + '/downbeat.wasm')).headers.get('content-type'), 'application/wasm')
  assert.equal((await fetch(url + '/backend/store.mjs')).status, 404)
  assert.equal((await fetch(projects, { headers: { Origin: 'https://example.org' } })).status, 403)
  assert.equal((await write(projects, 'POST', { project: { version: 1 } })).status, 400)
  const project = createProject('empty')
  project.tracks[7].sample = {
    data: silence(256), name: 'Fixture', start: 0, end: 1, reverse: false, root: 60
  }
  const created = await write(projects, 'POST', { project })
  assert.equal(created.status, 201)
  const { id, revision } = await created.json()
  const route = projects + '/' + id
  const stream = await fetch(url + '/api/events', { signal: AbortSignal.timeout(10000) })
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffered = ''
  async function next() {
    for (;;) {
      while (!buffered.includes('\n\n')) {
        const { value, done } = await reader.read()
        assert.equal(done, false)
        buffered += value
      }
      const end = buffered.indexOf('\n\n')
      const message = buffered.slice(0, end)
      buffered = buffered.slice(end + 2)
      if (message.startsWith('data: ')) return JSON.parse(message.slice(6))
    }
  }
  assert.equal((await next()).source, 'browser')
  const summary = await call('inspect_project', { id })
  assert.equal(summary.tracks[7].sample.data, undefined)
  await call('edit_project', { id, revision, tracks: [{ track: 7, sample: { reverse: true } }] })
  const update = await next()
  assert.equal(update.source, 'agent')
  assert.equal(update.revision, 2)
  await reader.cancel()
  const saved = await (await fetch(route)).json()
  assert.deepEqual(saved.project.tracks[7].sample, { ...project.tracks[7].sample, reverse: true })
  const stale = await write(route, 'PUT', { project, revision })
  assert.equal(stale.status, 409)
  assert.equal((await stale.json()).revision, 2)
  assert.deepEqual((await (await fetch(route + '/history/1')).json()).project, project)
  assert.equal((await (await fetch(route + '/history')).json()).history.length, 2)
  const [browser, agent] = await Promise.all([
    write(route, 'PUT', { project, revision: 2 }),
    rpc('tools/call', {
      name: 'edit_project', arguments: { id, revision: 2, project: { bpm: 139 } }
    })
  ])
  assert.equal(browser.ok, agent.result.isError)
  if (!browser.ok) assert.equal(browser.status, 409)
  if (agent.result.isError) assert.equal(agent.result.structuredContent.status, 409)
  assert.equal((await call('inspect_project', { id })).revision, 3)
  const minimal = await fetch(route, {
    method: 'PUT', body: JSON.stringify({ project, revision: 3 }),
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }
  })
  assert.equal(minimal.headers.get('preference-applied'), 'return=minimal')
  const meta = await minimal.json()
  assert.equal(meta.revision, 4)
  assert.equal(meta.project, undefined)
  assert.deepEqual((await (await fetch(route)).json()).project, project)
})

test('history pruning retains shared samples and survives reopening', t => {
  const { home } = session(t)
  const store = new Store(home)
  const project = createProject('empty')
  const sample = { data: silence(32), name: 'Fixture', start: 0, end: 1, root: 60, reverse: false }
  project.tracks[0].sample = sample
  const { id } = store.save(project, 'browser')
  const fork = store.save(project, 'agent')
  delete project.tracks[0].sample
  for (let i = 1; i <= historyLimit; i++) store.save(project, 'browser', id, i)
  assert.equal(store.history(id).length, historyLimit)
  assert.throws(() => store.read(id, 1), { status: 404 })
  store.close()
  const reopened = new Store(home)
  assert.deepEqual(reopened.read(fork.id).project.tracks[0].sample, sample)
  reopened.close()
})

test('compact PUTs retain only matching audio and enforce the reconstructed size limit', t => {
  const { home } = session(t)
  const store = new Store(home)
  try {
    const project = createProject('empty')
    const data = silence(1966080) // just over 5 MiB as a data URL
    for (const lane of project.tracks.slice(0, 3)) {
      lane.sample = { name: 'Clip', data, start: 0, end: 1, root: 60, reverse: false }
    }
    const { id } = store.save(project, 'browser')
    for (const lane of project.tracks.slice(0, 3)) lane.sample.data = null
    project.tracks[2].sample.start = 0.25
    const meta = store.save(project, 'browser', id, 1, true)
    assert.equal(meta.project, undefined)
    const saved = store.read(id)
    assert.equal(saved.project.tracks[2].sample.start, 0.25)
    assert.equal(saved.project.tracks[2].sample.data, data)
    assert.throws(() => store.save(project, 'browser', id, 1, true), { status: 409 })
    assert.throws(() => store.save(project, 'browser', id, 2), { status: 400 })
    project.tracks[3].sample = { ...project.tracks[0].sample }
    assert.throws(() => store.save(project, 'browser', id, 2, true), /No saved sample/)
    project.tracks[3].sample.data = silence(393216) // another 1 MiB
    assert.throws(() => store.save(project, 'browser', id, 2, true), /16 MiB/)
    assert.equal(store.history(id)[0].revision, 2)
  } finally {
    store.close()
  }
})

test('song automation uses Blood interpolation and reports routed triggers', { timeout: 30000 }, async t => {
  const { call } = await connect(session(t).run)
  const { id, revision } = await call('create_project', { name: 'Sweep' })
  const edit = {
    id, revision,
    clips: [{ scene: 0, track: 5, events: [{ at: 0 }, { at: 7 }, { at: 15 }] }],
    arrangement: [
      { scene: 0, bars: 1, automation: { gain: [0, 1], filter: [-0.5, -0.2], crossfade: [-1, 1] } },
      { scene: 0, bars: 1, automation: { crossfade: [-1, -1] } },
      { scene: 0, bars: 1 }
    ]
  }
  for (const automation of [{ filter: [0] }, { gain: [1, 1.75] }, { crossfade: [0, 0, 0] }]) {
    await call('edit_project', { id, revision, arrangement: [{ scene: 0, bars: 1, automation }] }, 400)
  }
  await call('edit_project', edit)
  const { automation } = await call('preview_timeline', { id, automationTicks: [0, 7, 15, 16, 32] })
  assert.deepEqual(automation[0], { tick: 0, gain: 0, filter: -0.5, crossfade: -1 })
  assert.equal(automation[1].gain, 7 / 15)
  assert.deepEqual(automation[2], { tick: 15, gain: 1, filter: -0.2, crossfade: 1 })
  assert.equal(automation[3].crossfade, -1)
  assert.deepEqual(automation[4], { tick: 32, gain: 0.8, filter: 0, crossfade: 0 })
  const page = await call('preview_timeline', { id, offset: 2, limit: 2 })
  assert.deepEqual(page.automation.map(a => a.tick), [15, 16])
  assert.equal((await call('preview_timeline', { id, scene: 0 })).automation, undefined)
  await call('preview_timeline', { id, scene: 0, automationTicks: [0] }, 400)
  await call('preview_timeline', { id, automationTicks: [48] }, 400)
  const review = await call('analyze_arrangement', { id })
  assert.deepEqual(review.sections.map(s => s.triggers), [2, 0, 3])
  assert.equal(review.tracks[5].routed, 5)
  assert.deepEqual(review.tracks[5].suppressed, { 'master gain': 1, crossfader: 3 })
  const comparison = await call('compare_revisions', { id, from: 1 })
  assert.deepEqual(comparison.sections, [0, 1, 2])
})

test('phrase previews match the studio and coordinated edits commit together', { timeout: 30000 }, async t => {
  const { rpc, call } = await connect(session(t).run)
  const definition = (await rpc('tools/list')).result.tools.find(tool => tool.name === 'write_phrase')
  assert.ok(definition.annotations.destructiveHint)
  assert.deepEqual(definition.inputSchema.required, ['id', 'revision', 'scene', 'track', 'style'])
  for (const [key, field] of Object.entries(definition.inputSchema.properties)) {
    if (Object.hasOwn(phraseDefaults, key)) assert.deepEqual(field.default, phraseDefaults[key])
  }
  const { id, revision } = await call('create_project', { name: 'Phrases', preset: 'empty' })
  const target = { id, revision, scene: 2, track: 5 }
  const project = createProject('empty')
  const events = (track, options) => phrase(project, track, { ...phraseDefaults, ...options })
    .steps.flatMap((value, at) => value ? [{ at, ...value }] : [])
  const variations = [
    [5, { style: 'chords' }],
    [6, { style: 'arp', variation: 73, inversion: 2, spread: true, size: 4 }],
    [4, { style: 'bass', octave: 2, degrees: [-1, 1, 4, 2] }],
    [2, { style: 'drums', rotation: -2, hits: 7 }]
  ]
  for (const [track, options] of variations) {
    const preview = await call('write_phrase', { ...target, track, ...options, dryRun: true })
    assert.equal(preview.revision, revision)
    assert.equal(preview.length, 64)
    assert.ok(preview.events.length)
    assert.deepEqual(preview.events, events(track, options))
  }
  assert.equal((await call('read_clip', target)).events.length, 0)
  await call('write_phrase', target, 400)
  for (const bad of [
    { style: 'unknown' }, { degrees: [1, 2] }, { degrees: [-8, 0, 0, 0] }, { hits: 17 },
    { octave: 0 }, { size: 6 }, { rotation: 16 }, { inversion: 5 }, { spread: 1 }, { variation: 100 }
  ]) await call('write_phrase', { ...target, style: 'arp', ...bad }, 400)

  const saved = await call('write_phrase', { ...target, style: 'chords' })
  assert.equal(saved.revision, revision + 1)
  assert.deepEqual(saved.events, events(5, { style: 'chords' }))
  assert.deepEqual((await call('read_clip', { ...target, revision: saved.revision })).events, saved.events)
  await call('write_phrase', { ...target, style: 'drums', dryRun: true }, 409)

  const clips = variations.map(([track, phrase]) => ({ scene: 1, track, phrase }))
  const batch = { id, revision: saved.revision, clips }
  await call('edit_project', { ...batch, clips: [...clips, { ...clips[0], clear: true }] }, 400)
  const next = await call('edit_project', batch)
  assert.equal(next.revision, saved.revision + 1)
  for (const [track, options] of variations) {
    const clip = await call('read_clip', { id, scene: 1, track })
    assert.deepEqual(clip.events, events(track, options))
  }
  assert.equal((await call('project_history', { id })).history.length, 3)
})
