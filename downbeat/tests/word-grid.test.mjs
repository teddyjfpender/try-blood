import test from 'node:test'
import assert from 'node:assert/strict'
import {createProject,validate} from '../public/model.mjs'
import {wordClip} from '../public/word-grid.mjs'

test('a phrase leaves room up to the next word and persists as an ordinary clip',()=>{
  const cells=Array(16).fill(null)
  cells[0]={slice:15,shift:-3}
  cells[3]={slice:0,shift:12}
  const p=createProject('pocket')
  for (const span of [1,2,4]) {
    const clip=wordClip(cells,60,span)
    assert.equal(clip.length,16*span)
    assert.equal(clip.steps.filter(Boolean).length,2)
    assert.equal(clip.steps[0].gate,3*span)
    assert.equal(clip.steps[0].notes[0],57)
    assert.equal(clip.steps[0].slice,15)
    assert.equal(clip.steps[3*span].gate,13*span)
    assert.equal(clip.steps[3*span].notes[0],72)
    assert.equal(clip.steps[3*span].slice,0)
    p.scenes[1].clips[7]=clip
    validate(JSON.parse(JSON.stringify(p)))
  }
})

test('a phrase rejects invalid slots, pitches and unsupported subdivisions',()=>{
  const cells=Array(16).fill(null)
  assert.throws(()=>wordClip(cells,60,3))
  assert.throws(()=>wordClip(cells.slice(1),60,1))
  for (const [slice,shift,root] of [[16,0,60],[1,-13,60],[0,-1,0],[15,2,126],[.5,0,60]]) {
    cells[2]={slice,shift}
    assert.throws(()=>wordClip(cells,root,1))
  }
})
