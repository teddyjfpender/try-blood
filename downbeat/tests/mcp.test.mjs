import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { Store, historyLimit } from '../backend/store.mjs'
import { createProject } from '../public/model.mjs'
import { exportMidi } from '../public/midi.mjs'
import { render } from '../public/sequence.mjs'

function session(t) {
  const home = mkdtempSync(join(tmpdir(), 'downbeat-test-'))
  const children = []
  t.after(async () => {
    for (const proc of children) {
      if (proc.exitCode !== null) continue
      const stopped = once(proc, 'exit')
      proc.kill()
      await stopped
    }
    rmSync(home, { recursive: true, force: true })
  })
  function run(script) {
    const proc = spawn(process.execPath, [script], {
      cwd: new URL('../', import.meta.url),
      env: { ...process.env, DOWNBEAT_HOME: home, PORT: '0' },
      stdio: ['pipe', 'pipe', 'inherit']
    })
    children.push(proc)
    const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
    return {
      write: line => proc.stdin.write(line + '\n'),
      read: async () => (await lines.next()).value
    }
  }
  return { run, home }
}

async function connect(run) {
  const { write, read } = run('mcp.mjs')
  let serial = 0
  async function rpc(method, params) {
    const id = String(++serial)
    write(JSON.stringify({ jsonrpc: '2.0', method, id, params }))
    const response = JSON.parse(await read())
    assert.equal(response.jsonrpc, '2.0')
    assert.equal(response.id, id)
    return response
  }
  async function call(name, args, errorStatus) {
    const response = await rpc('tools/call', { name, arguments: args })
    assert.ok(response.result, JSON.stringify(response.error))
    const { structuredContent, content, isError } = response.result
    assert.deepEqual(structuredContent, JSON.parse(content[0].text))
    assert.equal(isError, Boolean(errorStatus), content[0].text)
    if (errorStatus) assert.equal(structuredContent.status, errorStatus)
    return structuredContent
  }
  const { result } = await rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' }
  })
  assert.equal(result.protocolVersion, '2025-11-25')
  assert.ok(result.capabilities.tools)
  write('{"jsonrpc":"2.0","method":"notifications/initialized"}')
  return { rpc, call, read, write }
}

test('stdio discovery, notifications, malformed requests and tool errors', { timeout: 15000 }, async t => {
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

test('compose, preview, vary, fork and restore through real MCP with Blood timing', { timeout: 15000 }, async t => {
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

test('browser API and separate MCP process share live, revision-checked edits', { timeout: 15000 }, async t => {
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
    data: 'data:audio/wav;base64,UklGRg==', name: 'Fixture', start: 0, end: 1, reverse: false, root: 60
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
})

test('history pruning retains shared samples and survives reopening', t => {
  const { home } = session(t)
  const store = new Store(home)
  const project = createProject('empty')
  const sample = { data: 'data:audio/wav;base64,AA==', name: 'Fixture', start: 0, end: 1, root: 60, reverse: false }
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
