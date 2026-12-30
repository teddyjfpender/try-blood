import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createProject, step, validate, clip} from '../public/model.mjs'
import {loadBlood} from '../public/sequence.mjs'
import {sampleRegion} from '../public/audio/source.mjs'
import {describe, transform, moveNote, projectPitch} from '../public/compose.mjs'
import {uniform, suggestCuts, contour} from '../public/cuts.mjs'
import {connect, session, silence} from './mcp-client.mjs'

test('detect chord inversion and apply minimum-motion voicings to editable onsets', () => {
  assert.equal(describe([67,72,76]),'C/G')
  assert.equal(describe([60,63,67,70]),'Cm7')
  const c = clip(16)
  const p = createProject('empty')
  c.steps[0]=step([48,64,79,95])
  c.steps[8]=step([60,64,67,69])
  const voiced=transform(c,p,'lead')
  assert.equal(c.steps[0].notes[3],95)
  const pcs=s=>s.notes.map(n=>n%12).sort((a,b)=>a-b)
  for (const i of [0,8]) {
    const notes=voiced.steps[i].notes
    assert.deepEqual(pcs(voiced.steps[i]), pcs(c.steps[i]))
    assert.ok(notes.every((n,k)=>n>=45 && n<=81 && (!k||notes[k-1]<n)))
  }
  const legato=transform(c,p,'legato')
  assert.equal(legato.steps[0].gate,8.08)
  assert.equal(transform(c,p,'short').steps[8].gate,.72)
  assert.equal(transform(c,p,'invert').steps[8].notes[0],36)
  p.scale='major'
  assert.equal(projectPitch(61,p,true),62)
  assert.equal(projectPitch(61,p,false),61)
})

test('moving one member of a chord retains phrasing, copies are independent',()=>{
  const c=clip(16)
  c.steps[1]=step([44,65],{velocity:.6,gate:4.5,shift:.2})
  moveNote(c,1,2,44,46)
  assert.deepEqual(c.steps[1].notes,[65])
  assert.deepEqual(c.steps[2],step(46,{velocity:.6,gate:4.5,shift:.2}))
  moveNote(c,2,4,46,48,1,true)
  c.steps[4].notes[0]=49
  assert.equal(c.steps[2].notes[0],46)
  assert.equal(c.steps[2].gate,4.5)
  assert.equal(c.steps[4].gate,1)
})

test('Bloodshot detector preserves opposite-polarity attacks and silence yields equal cuts', async()=>{
  const frames=16000
  const left=new Float32Array(frames)
  const right=new Float32Array(frames)
  const buffer={length:frames,sampleRate:16000,numberOfChannels:2,getChannelData:c=>c?right:left}
  const dsp=await loadBlood()
  assert.deepEqual(suggestCuts(contour(dsp,buffer,{start:0,end:1}),1),uniform())
  for (const x of [.18,.34,.54,.84]) {
    left.fill(.95,Math.floor(x*frames),Math.floor((x+.026)*frames))
    right.fill(-.95,Math.floor(x*frames),Math.floor((x+.026)*frames))
  }
  const cuts=suggestCuts(contour(dsp,buffer,{start:0,end:1}),1)
  assert.equal(cuts.length,15)
  assert.ok(cuts.every((v,i)=>v>(cuts[i-1]??0)&&v<1))
  for (const x of [.18,.34,.54,.84]) assert.ok(cuts.some(v=>Math.abs(v-x)<.009),String(cuts))
})

test('arbitrary slices keep source identity after trim, reversal, JSON and MCP edits',async t=>{
  const sample={name:'Room',root:60,reverse:false,start:.125,end:.625,cuts:uniform(),data:silence(320)}
  sample.cuts[0]=.1
  assert.deepEqual(sampleRegion(sample,0,10),{offset:1.25,length:.5})
  assert.deepEqual(sampleRegion({...sample,reverse:true},0,10),{offset:8.25,length:.5})
  const p=createProject('empty')
  Object.assign(p.tracks[0],{sample,voice:'sample'})
  assert.deepEqual(validate(JSON.parse(JSON.stringify(p))),p)
  const {run}=session(t)
  const server=run('server.mjs')
  const url=(await server.read()).split(' ')[1]+'/api/projects'
  const {id,revision}=await (await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:p})})).json()
  const {call}=await connect(run)
  const cuts=sample.cuts.slice()
  cuts[0]=.11
  await call('edit_project',{id,revision,tracks:[{track:0,sample:{cuts}}]})
  const record=await (await fetch(url+'/'+id)).json()
  assert.deepEqual(record.project.tracks[0].sample,{...sample,cuts})
  cuts[0]=.13
  await call('edit_project',{id,revision:record.revision,tracks:[{track:0,sample:{cuts}}]},400)
})
