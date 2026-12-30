import assert from 'node:assert/strict'
import {test} from 'node:test'
import {loadBlood} from '../public/sequence.mjs'
import {stretchSample,tempoChoices} from '../public/audio/stretch.mjs'

const wasm=await loadBlood()
function sine(hz,rate=44100) {
  const samples=Float32Array.from({length:rate},(_,i)=>Math.sin(2*Math.PI*hz*i/rate)*.6)
  return {
    sampleRate:rate, length:rate, numberOfChannels:2,
    copyFromChannel(view,c,start) {
      for (let i=0;i<view.length;i++) view[i]=samples[i+start]*(c?-1:1)
    },
  }
}

test('pitch-preserving fit lands on the target frame with phase-locked stereo',async()=>{
  for (const rate of [44100,48000]) for (const hz of [110,440]) for (const ratio of [.5,.8,1,1.6,2]) {
    const audio=sine(hz,rate)
    const out=stretchSample(wasm,audio,{start:.1,end:.9},.8*ratio)
    const samples=new Int16Array(await out.arrayBuffer(),44)
    assert.equal(samples.length,2*Math.round(.8*ratio*rate))
    let crossings=0
    let energy=0
    for (let i=0;i<samples.length;i+=2) {
      if (i>0 && samples[i-2]<0 && samples[i]>=0) crossings++
      energy+=(samples[i]/32768)**2
      assert.ok(Math.abs(samples[i]+samples[i+1])<=1)
    }
    assert.ok(Math.abs(crossings-hz*.8*ratio)<2.2,`Expected ${hz} Hz at ${ratio}, got ${crossings/(.8*ratio)} Hz`)
    assert.ok(energy*2/samples.length>.15)
  }
})

test('reject impractical stretch ratios and show plausible half / double-time readings',()=>{
  assert.throws(()=>stretchSample(wasm,sine(440),{start:0,end:.1},3))
  assert.deepEqual(tempoChoices(66),[66,132])
  assert.deepEqual(tempoChoices(132),[132,66])
  assert.deepEqual(tempoChoices(null),[])
})
