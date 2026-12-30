import test from 'node:test'
import assert from 'node:assert/strict'
import {session,connect} from './mcp-client.mjs'
import {Store} from '../backend/store.mjs'
import {createProject} from '../public/model.mjs'
import {repertoire} from '../public/repertoire.mjs'
import {songClock} from '../public/sequence.mjs'
import {wordClip} from '../public/word-grid.mjs'

test('every featured project opens through stdio with the same clock, notes, audio and boundaries',async t=>{
  const {run,home}=session(t)
  const {call,rpc}=await connect(run)
  const {tools}=(await rpc('tools/list')).result
  const presets=tools.find(tool=>tool.name==='create_project').inputSchema.properties.preset.enum
  for (const preset of Object.keys(repertoire)) {
    assert.ok(presets.includes(preset))
    const p=createProject(preset)
    const result=await call('create_project',{preset,name:p.name})
    assert.equal(result.seconds,songClock(p).seconds)
    assert.equal(result.tracks.some(v=>v.sample?.data),false)
    const store=new Store(home)
    try {
      assert.deepEqual(store.read(result.id).project,JSON.parse(JSON.stringify(p)))
    } finally { store.close() }
  }
})

test('a Postmark phrase can move from editor to agent, change in a dry run, commit and restore',async t=>{
  const {run,home}=session(t)
  const {call}=await connect(run)
  const {id,revision,tracks}=await call('create_project',{name:'Another reading',preset:'letters'})
  const target={id,scene:5,track:7}
  const initial=await call('read_clip',target)
  const cells=Array(16).fill(null)
  cells[0]={slice:0,shift:-2}
  cells[6]={slice:10,shift:3}
  cells[11]={slice:14,shift:-3}
  const clip=wordClip(cells,tracks[7].sample.root,2)
  const expected=clip.steps.flatMap((s,at)=>s?[{at,...s}]:[])
  const cuts=tracks[7].sample.cuts.slice()
  cuts[0]=(cuts[0]+cuts[1])/2
  const patch={id,revision,tracks:[{track:7,sample:{cuts}}],
    clips:[{track:7,scene:5,clear:true,length:clip.length,events:expected}]}
  await call('edit_project',{...patch,dryRun:true})
  assert.deepEqual(await call('read_clip',target),initial)
  const saved=await call('edit_project',patch)
  const edited=await call('read_clip',target)
  assert.equal(edited.length,32)
  assert.deepEqual(edited.events,expected)
  const store=new Store(home)
  const voice=()=>store.read(id).project.tracks[7].sample
  try {
    const source=createProject('letters').tracks[7].sample
    assert.deepEqual(voice(),{...source,cuts})
    await call('restore_project',{id,revision:saved.revision,target:revision})
    assert.deepEqual((await call('read_clip',target)).events,initial.events)
    assert.deepEqual(voice(),source)
  } finally { store.close() }
})
