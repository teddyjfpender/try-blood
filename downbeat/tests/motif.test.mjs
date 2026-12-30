import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clip, step, createProject, validate} from '../public/model.mjs'
import {scales, scaleNote} from '../public/sequence.mjs'
import {ops, transformMotif as apply} from '../public/motif.mjs'

const major = {root:0, scale:'major'}

test('scale steps and mirrors use the project ladder in every key and scale',()=>{
  for (const scale of scales) for (let root=0; root<12; root++) {
    const p={root,scale}
    const c=clip(16)
    const at=d=>scaleNote(p,d,3)
    c.steps[0]=step([at(-1),at(1),at(3)], {velocity:.47,gate:1.75,cutoff:.39})
    c.steps[6]=step(at(5))
    const original=structuredClone(c)
    const higher=apply(c,p,'degreeUp')
    assert.deepEqual(higher.steps[0].notes, [at(0),at(2),at(4)])
    assert.deepEqual(apply(higher,p,'degreeDown'),c)
    const mirror=apply(c,p,'mirror',0,at(1))
    assert.deepEqual(mirror.steps[0].notes,[at(3),at(1),at(-1)])
    assert.deepEqual(mirror.steps[6].notes,[at(-3)])
    assert.deepEqual(apply(mirror,p,'mirror',0,at(1)),c)
    higher.steps[0].notes[0]=1
    assert.deepEqual(c,original)
  }
})

test('retrograde reflects release times, wraps held notes and preserves subdivisions',()=>{
  const c=clip(16)
  c.steps[0]=step([60,67],{gate:4,velocity:.5,cutoff:.72})
  c.steps[5]=step(62,{gate:1.1,shift:.2})
  c.steps[8]=step(71,{repeat:3,gate:.7})
  c.steps[15]=step(65,{gate:3})
  const r=apply(c,major,'retrograde')
  assert.deepEqual(r.steps[12],c.steps[0])
  assert.equal(r.steps[10].shift,-.3)
  assert.equal(r.steps[7].shift,.1)
  assert.deepEqual(r.steps[14],c.steps[15])
  assert.deepEqual(apply(r,major,'retrograde'),c)
})

test('augmentation and diminution transform the written timing without losing locks or slices',()=>{
  const c=clip(32)
  c.steps[0]=step(60,{shift:-.13,gate:1.5,cutoff:.2,slice:3})
  c.steps[4]=step([64,67],{chance:.7,shift:.08,gate:2})
  c.steps[31]=step(59,{gate:1})
  const long=apply(c,major,'augment')
  assert.equal(long.length,64)
  assert.equal(long.steps[0].shift,-.26)
  assert.equal(long.steps[8].gate,4)
  assert.deepEqual(long.steps[62].notes,[59])
  assert.deepEqual(apply(long,major,'diminish'),c)
})

test('answer fills only open offbeats with quieter diatonic fifths and leaves originals independent',()=>{
  const c=clip(16)
  c.steps[0]=step([60,64,67],{gate:3,velocity:.8,cutoff:.72})
  c.steps[4]=step(65)
  c.steps[6]=step(62)
  c.steps[8]=step(71)
  const out=apply(c,major,'answer')
  assert.deepEqual(out.steps[2].notes,[67,71,74])
  assert.equal(out.steps[2].gate,1.5)
  assert.equal(out.steps[2].cutoff,.72)
  assert.ok(out.steps[2].velocity<c.steps[0].velocity)
  assert.deepEqual(out.steps[6],c.steps[6])
  assert.deepEqual(out.steps[10].notes,[77])
  assert.equal(c.steps[2],null)
  assert.throws(()=>apply(out,major,'answer'),/empty/)
  assert.throws(()=>apply(c,major,'answer',6),/empty/)
  c.steps[8]=null
  assert.equal(apply(c,major,'answer',6).steps[8].notes[0],69)
})

test('a deliberate breath removes pickups and trims releases every bar including the loop edge',()=>{
  const c=clip(32)
  for (const i of [0,16]) {
    c.steps[i]=step(65,{shift:-.1})
    c.steps[i+12]=step(60,{gate:6,shift:.05})
    c.steps[i+15]=step(64)
  }
  const rest=apply(c,major,'breathe')
  for (const i of [0,16]) {
    assert.equal(rest.steps[i].shift,0)
    assert.equal(rest.steps[i+12].gate,2.95)
    assert.equal(rest.steps[i+15],null)
  }
  assert.throws(()=>apply(rest,major,'breathe'),/already/)
  assert.throws(()=>apply({length:1,steps:[step(60)]},major,'breathe'),/silence/)
})

test('invalid or lossy transformations fail atomically',()=>{
  const c=clip()
  c.steps[0]=step(60,{gate:2})
  c.steps[1]=step(62)
  const before=structuredClone(c)
  assert.throws(()=>apply(c,major,'retrograde'),/meet/)
  assert.throws(()=>apply(c,major,'diminish'),/between/)
  assert.throws(()=>apply(c,major,'mirror',2),/Select the note/)
  assert.throws(()=>apply(c,major,'none'),/motif/)
  assert.throws(()=>apply({...c,length:12},major,'augment'),/steps/)
  assert.deepEqual(c,before)
  const one=(note,options)=>({length:2,steps:[step(note,options),null]})
  assert.throws(()=>apply(one(61),major,'degreeUp'),/outside the key/)
  assert.throws(()=>apply(one(127),major,'degreeUp'),/MIDI range/)
  assert.throws(()=>apply(one(0),major,'degreeDown'),/MIDI range/)
  assert.throws(()=>apply(one(128),major,'degreeUp'),/MIDI pitches/)
  assert.throws(()=>apply(one([60,60]),major,'degreeUp'),/distinct/)
  assert.throws(()=>apply(one(60,{gate:33}),major,'augment'),/gate/)
  assert.throws(()=>apply(one(60,{gate:.1}),major,'diminish'),/gate/)
  assert.throws(()=>apply(one(60,{repeat:3}),major,'augment'),/repeats/)
  assert.throws(()=>apply({length:1,steps:[step(60)]},major,'diminish'),/even/)
  const full=clip(64)
  full.steps[0]=step(60)
  assert.throws(()=>apply(full,major,'augment'),/32/)
})

test('each exposed operation returns an editable clip accepted by the project validator',()=>{
  const p=createProject('empty')
  Object.assign(p,major)
  const c=clip(16)
  for (const i of [0,4,8,12]) c.steps[i]=step([60,64],{gate:4})
  assert.equal(ops.length,new Set(ops.map(([id])=>id)).size)
  for (const [op] of ops) {
    p.scenes[0].clips[5]=apply(c,p,op,0)
    validate(p)
  }
})
