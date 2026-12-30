import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createProject} from '../public/model.mjs'
import {Transport} from '../public/transport.mjs'
import {Writer} from '../public/writer.mjs'

function fixture() {
  const project=createProject('empty')
  project.arrangement=[
    {scene:2,bars:3},
    {scene:6,bars:2,tempo:[72,84]},
    {scene:2,bars:4,tempo:[96,128]},
  ]
  const transport=new Transport(()=>project,()=>{},err=>{throw err})
  return {project,transport}
}

test('stopped transport follows cue through section edits before opening audio',()=>{
  const {project,transport:t}=fixture()
  t.slots[5]=3
  t.seek(1)
  assert.equal(t.mode,'song')
  assert.equal(t.startTick,48)
  assert.equal(t.visible.section,1)
  assert.deepEqual(t.visible.slots,Array(8).fill(6))
  t.stop()
  assert.equal(t.visible.tick,48)
  assert.equal(t.visible.section,1)
  project.arrangement[1].scene=5
  t.update()
  assert.deepEqual(t.visible.slots,Array(8).fill(5))
  project.arrangement.splice(1)
  t.update()
  assert.equal(t.visible.section,0)
  assert.equal(t.startTick,0)
  assert.equal(t.visible.tick,0)
  assert.deepEqual(t.visible.slots,Array(8).fill(2))
  t.mode='session'
  t.seek()
  assert.equal(t.mode,'session')
  assert.equal(t.visible.slots[5],3)
  assert.equal(t.context,undefined)
})

test('seek clamps section index and derives local position after bar-count changes',()=>{
  const {project,transport:t}=fixture()
  t.seek(64)
  assert.equal(t.visible.section,2)
  assert.equal(t.visible.tick,80)
  project.arrangement[0].bars=2
  assert.deepEqual(t.advance().local,Array(8).fill(16))
  t.seek(-5)
  assert.equal(t.visible.tick,0)
  assert.equal(t.visible.section,0)
  t.startTick=NaN
  t.stop()
  assert.equal(t.startTick,0)
})

test('writer follows the cued occurrence of a scene and chooses melodic defaults',()=>{
  const {project,transport:t}=fixture()
  t.seek(2)
  for (const [voice,style] of Object.entries({
    grand:'chords',felt:'chords',strings:'chords',stack:'chords',
    vowel:'arp',cello:'arp',rumble:'drums',bass:'bass',
  })) {
    project.tracks[4].voice=voice
    const w=new Writer(project,4,2,t,null)
    assert.equal(w.spec.style,style)
    assert.equal(w.clock.tempo(0),96)
    assert.equal(w.clock.tempo(64),128)
    assert.equal(w.origin,80)
  }
  const short=new Writer(project,4,6,t,null)
  assert.equal(short.clock.tempo(32),84)
  assert.equal(short.clock.tempo(64),84)
  t.mode='session'
  const base=new Writer(project,4,6,t,null)
  assert.equal(base.clock,undefined)
  assert.equal(base.origin,0)
})
