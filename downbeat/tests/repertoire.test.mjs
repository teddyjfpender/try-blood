import test from 'node:test'
import assert from 'node:assert/strict'
import {createProject,validate} from '../public/model.mjs'
import {loadBlood,render,songClock} from '../public/sequence.mjs'
import {repertoire,notes} from '../public/repertoire.mjs'
import {sampleRegion} from '../public/audio/source.mjs'

const dsp = await loadBlood()
const mask = chord => chord.reduce((value,n) => value | 1<<(n%12),0)
const encode = chord => chord.reduceRight((value,pitch) => 128*value+pitch,0)
const unpack = bits => [0,7,14,21].map(i => (bits >>> i)&127)

// Brute-force the cost in the test rather than reconstructing the kernel's
// search order. Different voicings can tie for the same minimum.
test('Blood voicing minimizes travel and spacing cost over a bounded register', () => {
  const before = [54,58,61,65]
  const cost = pitches => {
    const motion = pitches.reduce((sum,n,i) => sum+(n-before[i])**2,0)
    let penalty = 0
    for (let i=1;i<pitches.length;i++) {
      const bass = pitches[i-1], width = pitches[i]-bass
      const required = bass<49 ? 6 : bass<57 ? 3 : 2
      penalty += 7*Math.max(0,required-width)**2 + 2*Math.max(0,width-9)**2
    }
    const shift = pitches.reduce((sum,n) => sum+n-61,0)
    return 6*motion + penalty + Math.floor(shift**2/8) + (pitches[3]-pitches[0]-12)**2
  }
  const minima = new Map()
  for (let a=48;a<=73;a++) for (let b=a+1;b<=73;b++) {
    for (let c=b+1;c<=73;c++) for (let d=c+1;d<=73;d++) {
      const voicing = [a,b,c,d]
      if (new Set(voicing.map(n=>n%12)).size!==4) continue
      const pcs = mask(voicing)
      minima.set(pcs,Math.min(minima.get(pcs)??Infinity,cost(voicing)))
    }
  }
  assert.equal(minima.size,495)
  for (const [pcs,best] of minima) {
    const voicing = unpack(dsp.db_lead(pcs,encode(before),48,73,61))
    assert.equal(mask(voicing),pcs)
    assert.ok(voicing.every((n,i) => n>=48 && n<=73 && (!i || n>voicing[i-1])))
    assert.equal(cost(voicing),best)
  }
  assert.equal(dsp.db_lead(0,0,0,127,60),0)
  assert.equal(dsp.db_lead(15,0,48,49,60),0)
})

test('each original arrangement has eight distinct editable scenes, no empty bars and a deterministic performance', () => {
  assert.equal(Object.keys(repertoire).length,6)
  for (const id of Object.keys(repertoire)) {
    const p = validate(createProject(id))
    assert.ok(notes[id].length>32)
    assert.deepEqual(createProject(id),p)
    const fingerprints = p.scenes.map(s => JSON.stringify(s.clips.map(c => c.steps)))
    assert.equal(new Set(fingerprints).size,8,id)
    assert.ok(p.scenes.every(s=>s.clips.some(c=>c.steps.some(Boolean))),id)
    const {events,seconds} = render(p)
    assert.ok(seconds>60,id)
    const clock = songClock(p)
    for (let t=0;t<clock.ticks;t+=16) {
      const from = clock.time(t)-.04, to = clock.time(t+16)-.04
      assert.ok(events.some(e=>e.time<to && e.time+e.duration>from),id+' bar '+(1+t/16))
    }
  }
})

test('concerto relinquishes the stage to piano, duet remains two playable cello lines', () => {
  const piano = createProject('concerto')
  const events = scene => render(piano,scene).events
  assert.ok(events(0).some(e=>piano.tracks[e.track].voice==='strings'))
  assert.ok(events(5).every(e=>piano.tracks[e.track].voice==='grand'))
  assert.ok(events(6).some(e=>piano.tracks[e.track].voice==='strings'))
  const duet = createProject('duet')
  const {events: bows} = render(duet)
  assert.deepEqual(new Set(bows.map(e=>e.track)),new Set([0,1]))
  assert.ok(bows.every(e=>e.notes.length===1 && e.notes[0]>=36 && duet.tracks[e.track].voice==='cello'))
  assert.equal(duet.scenes[3].clips[0].steps[0].notes[0]<duet.scenes[3].clips[1].steps[0].notes[0],true)
  assert.equal(duet.scenes[7].clips[0].steps[48].notes[0],duet.scenes[7].clips[1].steps[48].notes[0])
  assert.ok(songClock(duet).variable && songClock(piano).variable)
})

test('melodic techno holds a beat clear before the kick returns, broken beat lanes cycle independently', () => {
  const club = createProject('summit')
  const lift = render(club,4)
  assert.ok(lift.events.every(e=>e.track!==0 && e.track!==4))
  assert.ok(lift.events.every(e=>e.time<lift.seconds-60/club.bpm))
  assert.ok(render(club,5).events.some(e=>e.time<.01 && e.track===0))
  const loops = createProject('fracture2').scenes[2].clips.map(c=>c.length)
  assert.ok(loops.includes(7) && loops.includes(15) && loops.includes(64))
})

test('the four-second spoken sample embeds a complete reading and audible nonuniform slices', () => {
  const p = createProject('pocket')
  const sample = p.tracks[7].sample
  const source = Buffer.from(sample.data.split(',')[1],'base64')
  assert.equal(source.toString('ascii',0,4),'RIFF')
  assert.equal(source.readUInt16LE(22),1)
  const rate = source.readUInt32LE(24)
  const start = source.indexOf('data')+8
  assert.equal((source.length-start)/(rate*2),4)
  const voice = render(p).events.filter(e=>e.track===7)
  assert.ok(voice.some(e=>e.slice===undefined && e.duration>=4))
  const slices = new Set(voice.flatMap(e=>e.slice===undefined?[]:[e.slice]))
  assert.ok(slices.size>=8)
  for (const slice of slices) {
    const {offset,length} = sampleRegion(sample,slice,4)
    let peak = 0
    for (let i=Math.round(offset*rate);i<Math.round((offset+length)*rate);i++) {
      peak = Math.max(peak,Math.abs(source.readInt16LE(start+i*2)))
    }
    assert.ok(peak>1024,'unexpectedly quiet slice '+slice)
  }
})

test('Postmark transforms the prior voice memo through a drumless quote and a pitched return', () => {
  const p = validate(createProject('letters'))
  assert.equal(p.bpm,110)
  assert.equal(songClock(p).ticks,40*16)
  assert.equal(p.tracks[7].voice,'sample')
  const sample = p.tracks[7].sample
  const first = createProject('pocket').tracks[7].sample
  assert.equal(sample.data,first.data)
  assert.notDeepEqual(sample.cuts,first.cuts)
  const hush = render(p,4).events
  assert.ok(hush.every(e=>e.track>=3))
  const reading = hush.find(e=>e.track===7 && e.slice===undefined)
  assert.deepEqual(reading.notes,[sample.root-2])
  const region = sampleRegion(sample,undefined,4)
  assert.ok(reading.duration >= region.length*2**(2/12))
  const reprise = render(p,5).events
  const words = reprise.filter(e=>e.track===7)
  assert.ok(new Set(words.map(e=>e.slice)).size>=6)
  assert.ok(new Set(words.map(e=>e.notes[0])).size>=4)
  assert.ok(reprise.some(e=>e.track===6 && p.tracks[e.track].voice==='felt'))
  assert.ok(reprise.some(e=>e.track===0 && e.time>0.78 && e.time<0.87))
  assert.ok(render(p,7).events.every(e=>e.track!==0))
})
