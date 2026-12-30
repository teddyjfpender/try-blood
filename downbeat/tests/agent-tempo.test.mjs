import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { session, connect } from './mcp-client.mjs'
import { Store } from '../backend/store.mjs'
import { render } from '../public/sequence.mjs'
import { importMidi } from '../public/midi.mjs'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' vs ' + b)

test('MCP previews, commits, reviews and exports the same changing tempo as the score', {timeout:60000}, async t => {
  const {run, home} = session(t)
  const {call, rpc} = await connect(run)
  const tools = (await rpc('tools/list')).result.tools
  const schema = tools.find(tool => tool.name === 'edit_project').inputSchema.properties
  const timing = schema.arrangement.items.properties.tempo
  assert.equal(timing.minItems, 2)
  assert.equal(timing.maxItems, 2)
  assert.equal(timing.items.minimum, 40)
  assert.equal(timing.items.maximum, 220)
  assert.equal(schema.project.properties.humanize.maximum, 1)

  const {id, revision} = await call('create_project', {name:'Conductor', bpm:120, humanize:0})
  const arrangement = [
    {scene:0, bars:1, tempo:[60,120], automation:{filter:[-.5,0]}},
    {scene:1, bars:1, tempo:[120,60], automation:{gain:[0,.8]}},
    {scene:2, bars:1},
  ]
  const batch = {
    id, revision, arrangement, project:{humanize:.6},
    tracks:[{track:5,voice:'grand'},{track:6,voice:'cello'}],
    clips:[
      {scene:0,track:5,events:[{at:0,notes:[48,55,62]},{at:8,notes:[57]}]},
      {scene:1,track:6,events:[{at:0,notes:[45]},{at:15,notes:[48]}]},
      {scene:2,track:5,events:[{at:0,notes:[62]}]},
    ],
  }
  const seconds = 8 * Math.log(2) + 2
  const dry = await call('edit_project', {...batch,dryRun:true})
  close(dry.seconds, seconds)
  assert.equal(dry.humanize, .6)
  assert.equal((await call('inspect_project',{id})).humanize, 0)
  const result = await call('edit_project', batch)
  assert.equal(result.revision, revision + 1)
  const preview = await call('preview_timeline', {id,automationTicks:[0,8,16,24,32]})
  assert.deepEqual(preview.automation.map(a => a.bpm), [60,90,120,90,120])
  assert.equal(preview.automation[2].gain, 0)
  close(preview.seconds, seconds)
  close(preview.events[2].time, 4 * Math.log(2))
  const store = new Store(home)
  const {project} = store.read(id)
  store.close()
  assert.deepEqual(preview.events, JSON.parse(JSON.stringify(render(project).events)))
  const scene = await call('preview_timeline', {id, scene:0})
  assert.equal(scene.seconds, 2)
  assert.equal(scene.automation, undefined)
  const auto = await call('preview_timeline', {id})
  assert.equal(auto.automation.find(a => a.tick === 16).bpm, 120)
  const report = await call('analyze_arrangement', {id})
  close(report.seconds, seconds)
  // The first cello hit lands on a silent downbeat. Its near-final hit
  // falls before the following bar, correctly classified under the ramp.
  assert.deepEqual(report.sections.map(s => s.triggers), [2,1,1])
  assert.equal(report.tracks[6].suppressed['master gain'], 1)
  const download = await call('export_midi', {id})
  close(download.seconds, seconds)
  const parsed = importMidi(readFileSync(download.file))
  assert.deepEqual(parsed.project.arrangement, arrangement)
  const diff = await call('compare_revisions', {id, from:revision})
  assert.ok(diff.settings.includes('humanize'))
  assert.ok(diff.settings.includes('arrangement'))
  await call('restore_project', {id, revision:result.revision,target:revision})
  const original = await call('inspect_project', {id})
  assert.equal(original.humanize, 0)
  assert.equal(original.seconds, 8)
})

test('MCP rejects invalid conductor edits atomically and never advances the head', {timeout:60000}, async t => {
  const {call} = await connect(session(t).run)
  const {id,revision} = await call('create_project',{name:'Safe clock'})
  for (const tempo of [[39,100], [40,221], [50.5,70], [100], [90,95,100], ['40',120], null]) {
    await call('edit_project',{
      id,revision,project:{bpm:90},arrangement:[{scene:0, bars:2, tempo}]
    },400)
  }
  for (const humanize of [-.01,1.01,'0.5',null]) {
    await call('edit_project',{id,revision,project:{humanize}},400)
  }
  const current = await call('inspect_project',{id})
  assert.equal(current.bpm, 120)
  assert.equal(current.revision, revision)
  assert.deepEqual(current.arrangement,[{scene:0,bars:4}])
})
