import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, step, validate } from '../public/model.mjs'
import { loadBlood, render, secondsAt, songClock, songSeconds, tempoAt, tickAt } from '../public/sequence.mjs'
import { Transport } from '../public/transport.mjs'
import { Rack } from '../public/audio/rack.mjs'
import { exportMidi, importMidi } from '../public/midi.mjs'

const close = (a,b,tolerance=1e-10) => assert.ok(Math.abs(a-b) < tolerance, a + ' vs ' + b)

test('Blood integrates and inverts extreme slopes, constant tempos and near-flat passages', async () => {
  const b = await loadBlood()
  for (const a of [40,45,78,120,180,219,220]) {
    for (const end of [40,41,100,120,121,180,220]) {
      for (const span of [16,64,512]) {
        for (const x of [0, 1e-7, .13, 1, 6.2, span / 2, span - .008, span]) {
          const exact = a === end ? x*15/a : 15*span/(end-a)*Math.log1p(x*(end-a)/(span*a))
          const played = b.db_seconds(a,end,span,x)
          close(played, exact, 1e-12)
          close(b.db_grid(a,end,span,played), x)
          close(b.db_bpm(a,end,span,x), a+(end-a)*x/span)
        }
      }
    }
  }
})

function rubato() {
  const project = createProject('empty')
  project.humanize = .54
  project.bpm = 100
  project.arrangement = [
    {scene:0, bars:1, tempo:[40,220], automation:{gain:[.3,.85]}},
    {scene:1, bars:1, tempo:[108,62]},
    {scene:2, bars:1},
  ]
  project.tracks[4].voice = 'cello'
  project.tracks[5].voice = 'grand'
  const [a,b,c] = project.scenes
  a.clips[4].steps[0] = step(43, {gate:1.35, velocity:.74})
  a.clips[5].steps[7] = step([58,62,69], {shift:.18, gate:1.75})
  a.clips[4].steps[15] = step(46, {gate:5, shift:-.15})
  b.clips[5].steps[2] = step(74, {repeat:3, gate:.7})
  b.clips[4].steps[6] = step(45, {gate:3.2, velocity:.5})
  c.clips[4].steps[15] = step(41, {gate:4})
  return validate(project)
}

test('clock tracks in-place edits, discontinuities, fractional note ends and section overrides', () => {
  const p = rubato()
  const start = 240/180 * Math.log(220/40)
  const last = start + 240/46 * Math.log(108/62)
  close(songSeconds(p), last + 2.4)
  close(secondsAt(p,16), start)
  close(secondsAt(p,32), last)
  close(tempoAt(p,8),130)
  assert.equal(tempoAt(p,16),108)
  assert.equal(tempoAt(p,32),100)
  for (let tick=-2; tick<=60; tick+=.125) close(tickAt(p,secondsAt(p,tick)),tick)
  const original = songClock(p)
  assert.equal(songClock(p),original)
  p.arrangement[0].tempo[1] = 40
  close(secondsAt(p,16),6)
  assert.notEqual(songClock(p),original)
  close(original.time(16),start)
  p.bpm = 60
  close(secondsAt(p,48)-secondsAt(p,32),4)
  assert.equal(render(p,0).seconds,4)
  for (const tempo of [[39,120],[160,221],[134.5,140],[140],[90,100,100]]) {
    p.arrangement[1].tempo = tempo
    assert.throws(()=>validate(p))
  }
})

test('humanization is reproducible, chord-synchronous and keeps the downbeat fixed', () => {
  const p = rubato()
  p.humanize = 1
  const a = render(p)
  const b = render(structuredClone(p))
  assert.deepEqual(a,b)
  assert.equal(a.events[0].time,0)
  assert.equal(a.events[1].notes.length,3)
  const straight = render({...p, humanize:0})
  assert.equal(straight.seconds, a.seconds)
  assert.notEqual(straight.events[1].time, a.events[1].time)
  for (const [i,event] of a.events.entries()) {
    assert.ok(Math.abs(event.time - straight.events[i].time) <= .015)
    assert.ok(event.velocity > 0 && event.velocity <= 1)
    const ratio = event.velocity / straight.events[i].velocity
    assert.ok(ratio >= .9 && ratio <= 1.1)
  }
  const group = a.events.slice(3,6)
  for (const [i,event] of group.entries()) {
    close(event.time-group[0].time,secondsAt(p,18+i/3)-secondsAt(p,18))
  }
  close(a.events[2].duration,secondsAt(p,19.85)-secondsAt(p,14.85))
  close(a.events.at(-1).duration, .6)
  assert.notDeepEqual(render({...p,seed:104}),a)
})

function host(project) {
  const events = [], moves = []
  const t = new Transport(()=>project,()=>{},err=>{throw err})
  t.mode = 'song'
  t.context = {currentTime:0}
  t.engine = {
    play:e=>events.push(e), stop(){},
    automate:(settings,time,sync)=>moves.push({settings,time,sync}),
  }
  t.next = .055
  t.playing = true
  return {t, events, moves, advance(sec) { t.context.currentTime=sec; t.pump() }}
}

test('live transport, seeks, gate endpoints, dotted echoes and offline export follow one clock', () => {
  const p = rubato()
  const {t,events,moves,advance} = host(p)
  const score = render(p)
  for (let sec=0;sec<score.seconds+.085;sec+=.01) advance(sec)
  assert.equal(t.playing,false)
  assert.equal(events.length,score.events.length)
  for (const [i,event] of events.entries()) {
    const offline = score.events[i]
    close(event.time,offline.time+.055)
    close(event.duration,offline.duration)
    close(event.velocity,offline.velocity)
    assert.deepEqual(event.notes,offline.notes)
  }
  assert.equal(moves.length,48)
  for (const [tick,move] of moves.entries()) {
    close(move.time,secondsAt(p,tick)+.055)
    close(move.sync.bpm,tempoAt(p,tick))
    close(move.sync.delay,secondsAt(p,tick)-secondsAt(p,tick-3))
  }
  const seek = host(p)
  seek.t.startTick=seek.t.tick=16
  seek.advance(0)
  close(seek.moves[0].sync.bpm,108)
  close(seek.moves[0].time,.055)
  const loop = host(p)
  loop.t.loop = true
  loop.advance(.055 + score.seconds * 720 + secondsAt(p,17.5))
  close(loop.moves[0].sync.bpm,tempoAt(p,18))
  assert.ok(loop.t.tick < 24)
})

test('schedule tempo-synced sends and ducking at the kick, restoring manual tempo on stop', () => {
  const calls = [], bpm = []
  const param = {
    setValueAtTime(...args){calls.push(['set',...args])},
    linearRampToValueAtTime(...args){calls.push(['ramp',...args])},
    cancelScheduledValues(...args){calls.push(['cancel',...args])},
    setTargetAtTime(...args){calls.push(['target',...args])},
  }
  const rack = Object.assign(Object.create(Rack.prototype), {
    ctx:{currentTime:0}, moves:[], bpm:120, settings:{crossfade:0},
    fx:{timing:(schedule,seconds)=>schedule(param,seconds)}, levels(){},
    channels:[{bus:'THRU',trigger:true,lock(){},duck:(t,b)=>bpm.push(b)}],
  })
  rack.automate({crossfade:0},1,{bpm:40,delay:1.125})
  rack.automate({crossfade:0},2,{bpm:90,delay:.51})
  rack.hit(0,1.2)
  rack.hit(0,2)
  rack.resetAutomation()
  rack.hit(0,3)
  assert.deepEqual(bpm,[40,90,120])
  assert.deepEqual(calls,[['set',1.125,1],['ramp',.51,2],['cancel',0],['target',.375,0,.006]])
})

// Parse the actual standard events instead of calling the app's importer.
// Downbeat always emits explicit status bytes and no SysEx or running status.
function readSMF(bytes) {
  const data = Buffer.from(bytes)
  const ppq = data.readUInt16BE(12)
  const tempo=[], notes=[], programs=[]
  let pos=14
  function variable() {
    let n=0,b
    do { b=data[pos++]; n=n*128+(b&127) } while (b&128)
    return n
  }
  while (pos<data.length) {
    assert.equal(data.toString('ascii',pos,pos+4),'MTrk')
    const end=pos+8+data.readUInt32BE(pos+4)
    pos+=8
    let at=0
    while (pos<end) {
      at+=variable()
      const status=data[pos++]
      if (status===255) {
        const type=data[pos++], size=variable()
        if (type===81) tempo.push({at,us:data.readUIntBE(pos,3),pos})
        pos+=size
      } else if ((status>>4)===12) programs.push(data[pos++])
      else {
        const key=data[pos++],level=data[pos++]
        if ((status>>4)===9 || (status>>4)===8)
          notes.push({at,key,level,on:(status>>4)===9})
      }
    }
    assert.equal(pos,end)
  }
  function seconds(tick) {
    let sum=0
    for (const [i,point] of tempo.entries()) {
      if (point.at>=tick) break
      const stop=Math.min(tick,tempo[i+1]?.at ?? Infinity)
      sum+=(stop-point.at)*point.us/(ppq*1e6)
    }
    return sum
  }
  return {ppq,notes,tempo,programs,seconds}
}

test('ordinary MIDI players recover conductor timing, gates and humanized dynamics without private metadata', () => {
  const p=rubato()
  const {events,seconds}=render(p)
  const bytes=exportMidi(p,events,seconds)
  const smf=readSMF(bytes)
  assert.deepEqual(smf.programs,[42,0])
  assert.equal(smf.ppq,960)
  assert.ok(smf.tempo.length>200)
  close(smf.seconds(12*smf.ppq),seconds,2e-6)
  const on=smf.notes.filter(n=>n.on).sort((a,b)=>a.at-b.at)
  assert.equal(on.length,events.flatMap(e=>e.notes).length)
  let i=0
  for (const e of events) {
    for (const key of e.notes) {
      const note=on[i++]
      assert.equal(note.key,key)
      assert.equal(note.level,Math.round(e.velocity*127))
      close(smf.seconds(note.at),e.time,.001)
      const off=smf.notes.find(n=>!n.on&&n.key===key&&n.at>note.at)
      close(smf.seconds(off.at),e.time+e.duration,.001)
    }
  }
  const imported=importMidi(bytes)
  assert.deepEqual(imported.project.arrangement,p.arrangement)
  assert.equal(imported.project.bpm,p.bpm)
  assert.equal(imported.project.tracks[0].voice,'cello')
  assert.equal(imported.project.tracks[1].voice,'grand')
  close(songSeconds(imported.project),seconds)

  // An external tempo edit takes precedence over stale sequencer metadata.
  const changed=Uint8Array.from(bytes)
  changed[smf.tempo[3].pos+2]^=1
  const edited=importMidi(changed)
  assert.notDeepEqual(edited.project.arrangement[0].tempo,p.arrangement[0].tempo)
  assert.match(edited.warnings.join(' '),/tempo/i)
})

test('ordinary MIDI bar-aligned changes become editable constant-tempo sections', () => {
  const events=[
    0,255,81,3,7,161,32, // 120 BPM
    0,192,48, 0,144,62,95, 24,128,62,0,
    130,104,255,81,3,9,39,192, // 360 ticks later at bar two, 100 BPM
    0,144,60,88, 24,128,60,0,
    130,104,255,47,0,
  ]
  const {project,warnings}=importMidi(Uint8Array.from([
    77,84,104,100,0,0,0,6,0,0,0,1,0,96,77,84,114,107,0,0,0,events.length,...events,
  ]))
  assert.equal(project.tracks[0].voice,'strings')
  assert.deepEqual(warnings,[])
  assert.deepEqual(project.arrangement,[{scene:0,bars:1},{scene:1,bars:1,tempo:[100,100]}])
  close(songSeconds(project),4.4)
})
