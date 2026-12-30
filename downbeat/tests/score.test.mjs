import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createProject, presets, step, clip, validate, serialize} from '../public/model.mjs'
import {render, eventsAt, scaleNote, position, euclidean, transpose} from '../public/sequence.mjs'

test('factory starts survive serialization and produce identical time-ordered performances', () => {
  for (const preset of presets) {
    const p = createProject(preset)
    const saved = validate(JSON.parse(serialize(p)))
    const {events, seconds} = render(saved)
    assert.deepEqual(render(p).events,events)
    assert.equal(events.length===0,preset==='empty')
    for (const [i,e] of events.entries()) {
      assert.ok(e.time>=0 && e.time<seconds)
      assert.ok(!i || e.time>=events[i-1].time)
      assert.ok(e.velocity>0 && e.velocity<=1)
    }
  }
})

test('Blood drives section changes, polymeter, timing, chance and ratchets', () => {
  const p = createProject('empty')
  p.arrangement = [{scene:1,bars:1}, {scene:2,bars:2}]
  p.swing = .5
  p.scenes[1].clips[2] = clip(3)
  p.scenes[1].clips[2].steps[1] = step([50,54,57],{repeat:2,shift:-.125})
  p.scenes[1].clips[2].steps[2] = step(60,{chance:0})
  p.scenes[2].clips[2].steps[0] = step(40)
  assert.deepEqual(position(p,16),{section:1,scene:2,local:0})
  assert.equal(position(p,48),null)
  const {events,seconds} = render(validate(p))
  assert.equal(seconds,6)
  assert.equal(events.length,12)
  assert.deepEqual(events.slice(0,2).map(e=>e.time),[.140625,.1875])
  assert.deepEqual(events.slice(-2).map(e=>e.time),[2,4])
  const live = []
  eventsAt(p, 1, 2, 1, 1, e=>live.push({...e,time:e.time+.125}))
  assert.deepEqual(events.slice(0,2), live)
})

test('scale and clip transformations preserve their inputs', () => {
  const p = createProject('empty')
  assert.deepEqual([0,2,4,-1].map(i=>scaleNote(p,i)), [48,51,55,46])
  assert.deepEqual(euclidean(8,3,-1),[false,false,true,false,false,true,false,true])
  const c = {length:1, steps:[step([112,115,120])]}
  assert.deepEqual(transpose(c,14).steps[0].notes,[126,127])
  assert.deepEqual(c.steps[0].notes,[112,115,120])
})

test('reject corrupt nested state before any revision becomes playable', () => {
  for (const change of [
    p => p.version++,
    p => p.scenes.pop(),
    p => p.scenes[7].clips[1].steps.length++,
    p => p.tracks[0].gain = NaN,
    p => p.tracks[2].extra = 'x',
    p => p.scenes[0].clips[2].steps[3] = step([12,12]),
    p => p.scenes[1].clips[4].steps[0] = step(60,{shift:1}),
    p => p.arrangement = Array(9).fill({scene:1,bars:32}),
    p => p.master.filter = 1.1,
  ]) {
    const p = createProject('empty')
    change(p)
    assert.throws(()=>validate(p))
  }
})

test('section automation starts, lands and returns to the project mix when seeking', async () => {
  const {automationAt}=await import('../public/sequence.mjs')
  const p=createProject('empty')
  p.arrangement=[{scene:0,bars:1,automation:{filter:[-.5,.5],gain:[0,1],crossfade:[1,-1]}},{scene:1,bars:1}]
  assert.deepEqual(automationAt(validate(p),0),{filter:-.5,gain:0,crossfade:1})
  assert.deepEqual(automationAt(p,15),{filter:.5,gain:1,crossfade:-1})
  assert.deepEqual(automationAt(p,16),{filter:0,gain:p.master.gain,crossfade:0})
  assert.deepEqual(automationAt(p,5).gain,1/3)
  p.arrangement[0].automation={gain:[.3,2]}
  assert.throws(()=>validate(p))
})
