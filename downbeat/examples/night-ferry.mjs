// A complete agent session. All composition goes through the real stdio tools.
// The final project is read back locally, as in the browser's project export.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Store } from '../backend/store.mjs'
import { serialize } from '../public/model.mjs'

const output = process.argv[2] || 'Night-Ferry.downbeat.json'
const home = await mkdtemp(join(tmpdir(), 'downbeat-example-'))
const agent = spawn(process.execPath, ['mcp.mjs'], {
  cwd: new URL('../', import.meta.url), env: { ...process.env, DOWNBEAT_HOME: home },
  stdio: ['pipe', 'pipe', 'inherit']
})
const lines = createInterface({ input: agent.stdout })[Symbol.asyncIterator]()
let serial = 0
function send(message) {
  agent.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
}
async function rpc(method, params) {
  send({ method, params, id: ++serial })
  const reply = JSON.parse((await lines.next()).value)
  if (reply.id !== serial || reply.error) throw new Error(reply.error?.message || 'Unexpected reply')
  return reply.result
}
async function call(name, args) {
  const result = await rpc('tools/call', { name, arguments: args })
  if (result.isError) throw new Error(result.content[0].text)
  return result.structuredContent
}

try {
  await rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {},
    clientInfo: { name: 'night-ferry', version: '1' }
  })
  send({ method: 'notifications/initialized' })
  const { id, revision } = await call('create_project', {
    name: 'Night Ferry', bpm: 124, scale: 'dorian', root: 2, swing: 0.24, seed: 628
  })
  const names = ['Quay', 'Wake', 'Green light', 'Crossing', 'Fog', 'Radio', 'Beacon', 'Landfall']
  const rows = ['256', '012345', '0124567', '01234567', '357', '12356', '01234567', '0256']
  const clips = []
  for (const [scene, lanes] of rows.entries()) {
    const degrees = scene < 4 ? [0, -2, 3, 1] : [0, 4, 1, -2]
    const peak = scene === 3 || scene === 6
    const variation = 13 + scene
    const patterns = [
      { events: [0, 4, 8, 12, ...(peak ? [15] : [])].map(at => ({ at, velocity: at === 15 ? .44 : .96 })) },
      { events: [{ at: 4 }, { at: 12, shift: .06 }, { at: 15, velocity: .36, chance: .35 }] },
      { euclidean: { hits: peak ? 9 : 4, rotation: 2, velocity: .69 } },
      { length: 15, euclidean: { hits: 4, rotation: scene, chance: .78, velocity: .66 } },
      { phrase: { style: 'bass', degrees, octave: 2, hits: peak ? 6 : 4, rotation: 2, variation } },
      { phrase: { style: 'chords', degrees, octave: 3, hits: 1, spread: true, size: 4 } },
      { phrase: { style: 'arp', degrees, octave: 4, hits: peak ? 7 : 3, rotation: 1, variation },
        cutoffRamp: { from: .34, to: .91 } },
      { phrase: { style: 'arp', degrees, octave: 4, hits: 2, rotation: 5, inversion: 1, variation } }
    ]
    for (const lane of lanes) clips.push({ scene, track: Number(lane), ...patterns[lane] })
  }

  const automation = [
    { filter: [-.68, 0] }, null, null, null, { filter: [-.52, -.1] },
    { filter: [0, .57] }, null, { gain: [.8, 0] }
  ]
  const edit = {
    id, revision, clips,
    tracks: [
      { track: 3, voice: 'rim', name: 'Rim 15', delay: .21 },
      { track: 5, voice: 'pad', name: 'Glass', attack: .15, decay: 1.6, gain: .36 },
      { track: 7, voice: 'bell', name: 'Bell', reverb: .47, gain: .33 }
    ],
    scenes: names.map((name, scene) => ({ scene, name })),
    arrangement: [4, 8, 4, 8, 4, 4, 8, 4].map((bars, scene) => ({
      scene, bars, automation: automation[scene] || undefined
    }))
  }
  const preview = await call('edit_project', { ...edit, dryRun: true })
  if (preview.bars !== 44) throw new Error('Unexpected arrangement length')
  await call('edit_project', edit)
  const report = await call('analyze_arrangement', { id })
  if (report.sections.some(s => s.barsWithoutTriggers.length)) throw new Error('Silent bar')

  const store = new Store(home)
  try {
    await writeFile(output, serialize(store.read(id).project), { flag: 'wx' })
  } finally {
    store.close()
  }
  console.log('Wrote', output, 'with', clips.length, 'clips in', preview.bars, 'bars')
} finally {
  if (agent.exitCode === null && agent.signalCode === null) {
    const closed = once(agent, 'exit')
    agent.stdin.end()
    await closed
  }
  await rm(home, { recursive: true, force: true })
}
