import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createProject,validate} from '../public/model.mjs'
import {phrase,styles} from '../public/phrase.mjs'
import {scales} from '../public/sequence.mjs'

test('all scales and writing modes produce repeatable editable four-bar clips',()=>{
  const p=createProject('empty')
  for (const scale of scales) for (const style of styles) {
    p.scale=scale
    const options={style,octave:5,degrees:[7,-7,3,0],hits:7,inversion:4,spread:true,size:5}
    const c=phrase(p,4,options)
    assert.deepEqual(c,phrase(p,4,options))
    assert.equal(c.length,64)
    assert.equal(c.steps.filter(Boolean).length,28)
    p.scenes[0].clips[4]=c
    validate(p)
  }
})

test('chord, bass and arp use the same four degrees and original scale',()=>{
  const p=createProject('empty')
  const opts={hits:1, degrees:[0,1,2,-1]}
  const key=phrase(p,5,opts)
  const bass=phrase(p,4,{...opts,style:'bass',octave:2})
  const arp=phrase(p,6,{...opts,style:'arp',hits:8})
  assert.deepEqual(key.steps[0].notes,[48,51,55])
  for (let i=0;i<64;i+=16) {
    assert.equal(bass.steps[i].notes[0]+12,key.steps[i].notes[0])
    for (const s of arp.steps.slice(i,i+16)) if (s) assert.ok(key.steps[i].notes.includes(s.notes[0]))
  }
  key.steps[0].notes[0]=52
  assert.equal(arp.steps[0].notes[0],48)
  assert.throws(()=>phrase(p,4,{hits:0}))
})
