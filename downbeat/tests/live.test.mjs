import test from 'node:test'
import assert from 'node:assert/strict'
import {createProject, validate} from '../public/model.mjs'
import {LiveInput,captureClips} from '../public/live.mjs'
import {Transport} from '../public/transport.mjs'

function setup() {
  const p=createProject('empty')
  const events=[]
  const moves=[]
  const t=new Transport(()=>p,()=>{},error=>{throw error})
  t.context={currentTime:0}
  t.engine={
    update(){}, prepare(){}, stop(){},
    play:e=>events.push(e), automate:(a,at)=>moves.push({a,at}),
  }
  t.playing=true
  t.next=.055
  const at=seconds=>{
    t.context.currentTime=seconds
    t.pump()
    return t.advance()
  }
  return {p,t,events,moves,at}
}

test('song seek reconstructs the local clip and automation timeline, including the natural end',()=>{
  const {p,t,at,moves}=setup()
  p.arrangement=[{scene:0,bars:2},{scene:4,bars:1,automation:{filter:[-1,1]}}]
  t.mode='song'
  t.tick=32
  at(0)
  assert.equal(moves[0].a.filter,-1)
  assert.equal(at(.06).slots[0],4)
  for(let n=1;n<16;n++) at(n*.125+.055)
  assert.equal(moves.at(-1).a.filter,1)
  at(2.06)
  assert.equal(t.playing,false)
  assert.equal(t.visible.tick,0)
})

test('quantized pad launch changes one lane and restarts only that lane',()=>{
  const {p,t,at}=setup()
  t.quantum=4
  at(0)
  t.launch(2,4)
  for(let n=1;n<4;n++) assert.equal(at(n*.125+.06).slots[4],0)
  const f=at(.56)
  assert.equal(f.slots[4],2)
  assert.equal(f.local[4],0)
  assert.equal(f.local[0],4)
  const snapshot=captureClips(p,f.slots)
  assert.deepEqual(snapshot[4],p.scenes[2].clips[4])
  snapshot[4].steps[0]={}
  validate(p)
})

test('late scheduler skips missed beats instead of replaying a backlog',()=>{
  const {t,at}=setup()
  const f=at(100)
  assert.ok(f.tick===0 || f.tick>=799)
  assert.ok(t.frames.length<=2)
  assert.ok(t.tick>=800)
})

test('held notes release across asynchronous startup, same-step chords do not lose pitches',async()=>{
  const {p,t}=setup()
  let releases=0
  t.recording=true
  t.recordingPosition=()=>({scene:0,index:2})
  t.trigger=async()=>()=>releases++
  const live=new LiveInput(t,()=>p,fn=>fn(p))
  const first=live.start('midi:1',5,60)
  await live.start('midi:2',5,63)
  live.end('midi:1')
  live.releaseAll()
  await first
  const note=p.scenes[0].clips[5].steps[2]
  assert.deepEqual(note.notes,[63,60])
  assert.equal(releases,2)
  assert.ok(note.gate>=.25 && note.gate<=16)
  validate(p)
})
