import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createProject, step, validate} from '../public/model.mjs'
import {render, totalBars} from '../public/sequence.mjs'
import {connectMidi, exportMidi, importMidi} from '../public/midi.mjs'

// Independent, tiny SMF fixtures. 96 ticks per beat means 24 per grid step.
const size = n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255]
const track = events => [77,84,114,107, ...size(events.length + 4), ...events, 0,255,47,0]
const file = (...tracks) => new Uint8Array([
  77,84,104,100, 0,0,0,6, 0,Number(tracks.length > 1), 0,tracks.length, 0,96,
  ...tracks.flatMap(track),
])
function encode(project) {
  const {events, seconds} = render(project)
  return exportMidi(project, events, seconds)
}

test('format 0 handles running status, sustain, markers, key, tempo and pickup timing', () => {
  const {project, warnings} = importMidi(file([
    0,255,3,4, 75,101,121,115, // Keys
    0,255,6,3, 79,110,101, // One
    0,255,81,3, 9,39,192, // 600,000 microseconds
    0,255,89,2, 254,0, // two flats
    0,192,4,
    0,176,64,127, // pedal down
    6,144,60,96, 0,64,96, 0,67,96,
    24,60,0, 0,64,0, 0,67,0,
    24,176,64,0, // pedal up
  ]), 'Test.MIDI')
  assert.equal(project.name, 'Test')
  assert.equal(project.bpm, 100)
  assert.equal(project.root, 10)
  assert.equal(project.scale, 'major')
  assert.equal(project.tracks[0].name, 'Keys')
  assert.equal(project.scenes[0].name, 'One')
  assert.deepEqual(project.scenes[0].clips[0].steps[0],
    step([60,64,67], {velocity:96/127, shift:0.25, gate:2}))
  assert.deepEqual(warnings, [])
})

test('format 1 separates GM kit pieces and chromatic channels, skips SysEx', () => {
  const {project, warnings} = importMidi(file(
    [0,255,88,4, 3,2,24,8, 24,255,81,3, 9,39,192],
    [0,240,3, 0,1,247, 0,153,36,111, 0,42,92, 24,36,0, 0,42,0],
    [0,194,38, 0,146,48,100, 24,130,48,0],
  ))
  assert.deepEqual(project.tracks.slice(0,3).map(t => t.voice), ['kick','hat','bass'])
  assert.equal(project.bpm, 120)
  assert.match(warnings.join(' '), /4\/4/)
  assert.match(warnings.join(' '), /tempo/i)
})

test('export filters muted and non-solo parts, bakes tuning and retains markers and mix', () => {
  const p = createProject('empty')
  p.arrangement = [{scene:0,bars:1}, {scene:1,bars:1}]
  p.bpm = 136
  p.root = 3
  p.tracks[0].solo = true
  p.tracks[1].solo = true
  p.tracks[1].mute = true
  Object.assign(p.tracks[5], {solo:true, tune:-12, name:'Écho', pan:1, gain:0.77})
  for (const i of [0,1,2]) p.scenes[0].clips[i].steps[0] = step(60)
  p.scenes[1].clips[5].steps[1] = step([60,63,67], {shift:-0.25, gate:2})
  const bytes = encode(p)
  assert.deepEqual([...bytes.slice(0,14)], [77,84,104,100,0,0,0,6,0,1,0,3,3,192])
  const {project:q, warnings} = importMidi(bytes)
  assert.equal(q.bpm, p.bpm)
  assert.equal(q.root, 3)
  assert.equal(q.scale, 'minor')
  assert.equal(q.tracks[0].voice, 'kick')
  assert.equal(q.tracks[1].name, 'Écho')
  assert.equal(q.tracks[1].pan, 1)
  assert.equal(q.tracks[1].gain, 0.77)
  assert.deepEqual(q.arrangement, p.arrangement)
  assert.equal(q.scenes[1].name, p.scenes[1].name)
  const hit = q.scenes[1].clips[1].steps[1]
  assert.deepEqual(hit.notes, [48,51,55])
  assert.equal(hit.shift, -0.25)
  assert.equal(hit.gate, 2)
  assert.deepEqual(warnings, [])
})

test('a retrigger releases the old gate first, including at equal timestamps', () => {
  const p = createProject('empty')
  const lane = p.scenes[0].clips[4]
  lane.steps[0] = step(36, {gate:3})
  lane.steps[1] = step(36, {gate:2})
  lane.steps[3] = step(36)
  const {project:q, warnings} = importMidi(encode(p))
  const hits = q.scenes[0].clips[0].steps.filter(Boolean)
  assert.deepEqual(hits.map(s => s.gate), [1,2,1])
  assert.deepEqual(warnings, [])
})

test('repeat compression preserves 256 bars while a ninth distinct page is reported', () => {
  const p = createProject('empty')
  p.arrangement = Array.from({length:8}, () => ({scene:0,bars:32}))
  p.scenes[0].clips[4].steps[0] = step(36, {shift:1/3})
  const {project:q, warnings} = importMidi(encode(p))
  assert.equal(totalBars(q), 256)
  assert.equal(q.scenes[0].clips[0].length, 16)
  assert.deepEqual(warnings, [])

  const notes = Array.from({length:9}, (_, i) =>
    ({track:4, time:i*8, duration:0.125, notes:[36+i], velocity:1}))
  const limited = importMidi(exportMidi(p, notes, 9*8))
  assert.equal(totalBars(limited.project), 32)
  assert.match(limited.warnings.join(' '), /32 bars/)
})

test('channel, chord and timing overflow return a valid bounded project with warnings', () => {
  const events = []
  for (let i=0; i<9; i++) events.push(0,144+i,35,100)
  for (let i=0; i<8; i++) events.push(0,144,60+i,100)
  events.push(1,128,60,0)
  const {project, warnings} = importMidi(file(events))
  validate(project)
  assert.equal(project.scenes[0].clips[0].steps[0].notes.length, 6)
  for (const pattern of [/8 of 9/, /six notes/, /clipped/, /Unclosed/])
    assert.match(warnings.join(' '), pattern)
})

test('malformed MIDI fails before a partial project is returned', () => {
  const valid = file([0,144,60,127, 24,128,60,0])
  for (let n=0; n<valid.length; n++)
    assert.throws(() => importMidi(valid.subarray(0,n)), /MIDI/)
  assert.throws(() => importMidi(file([])), /no notes/)
  assert.throws(() => importMidi(file([0,60,0])), /running status/)
  assert.throws(() => importMidi(file([0,144,129,0])), /data byte/)
  assert.throws(() => importMidi(file([128,128,128,128,0])), /four bytes/)
  assert.throws(() => importMidi(file([0,255,81,3,0,0,0])), /tempo/)
  assert.throws(() => importMidi(file([0,240,127])), /Truncated/)
  const unsupported = valid.slice()
  unsupported[9] = 2
  assert.throws(() => importMidi(unsupported), /format/)
  unsupported[9] = 0
  unsupported[12] = 128
  assert.throws(() => importMidi(unsupported), /PPQ/)
})

test('Web MIDI handles hotplug, note-on zero, channel selection and cleanup', async t => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved)
    else delete globalThis.navigator
  })
  let closes = 0
  const input = Object.assign(new EventTarget(), {
    name:'Test', state:'connected', connection:'closed', async close() { closes++ },
  })
  const access = Object.assign(new EventTarget(), {inputs:new Map([['a',input]])})
  Object.defineProperty(globalThis, 'navigator', {configurable:true, value:{
    requestMIDIAccess: async opts => {
      assert.deepEqual(opts, {sysex:false})
      return access
    },
  }})
  const notes = [], statuses = []
  const close = await connectMidi(note => notes.push(note), state => statuses.push(state.inputs))
  const emit = data => input.dispatchEvent(Object.assign(new Event('midimessage'), {data}))
  emit([0x93, 64, 127])
  emit([0x93, 64, 0])
  emit([0xb0, 7, 1])
  input.state = 'disconnected'
  access.dispatchEvent(new Event('statechange'))
  emit([0x93, 65, 127])
  input.state = 'connected'
  access.dispatchEvent(new Event('statechange'))
  emit([0x83, 61, 127])
  close()
  emit([0x93, 65, 127])
  access.dispatchEvent(new Event('statechange'))
  assert.equal(closes, 2)
  assert.deepEqual(statuses, [['Test'], [], ['Test']])
  assert.deepEqual(notes, [
    {channel:3,note:64,velocity:1,off:false},
    {channel:3,note:64,velocity:0,off:true},
    {channel:3,note:61,velocity:0,off:true},
  ])
})

test('ratchet subdivisions stay inside the step and long gates preserve loop length', () => {
  const p = createProject('empty')
  p.arrangement = [{scene:0, bars:1}]
  const steps = p.scenes[0].clips[2].steps
  for (const r of [2,3,4,8]) steps[r] = step(42, {repeat:r})
  p.scenes[0].clips[5].steps[15] = step(72, {gate:3})
  const {project:q, warnings} = importMidi(encode(p))
  assert.equal(totalBars(q), 1)
  assert.equal(q.scenes[0].clips[1].steps[15].gate, 3)
  const hats = q.scenes[0].clips[0].steps.filter(Boolean)
  assert.deepEqual(hats.map(hit => hit.repeat), [2,3,4,8])
  assert.deepEqual(warnings, [])
})

test('short phrase packing recovers exact repetitions across four-bar boundaries', () => {
  const p = createProject('empty')
  const notes = Array.from({length:36}, (_, i) =>
    ({track:4, time:i*2, duration:0.125, notes:[36 + ((i * 7) % 11 % 4)], velocity:1}))
  const {project:q, warnings} = importMidi(exportMidi(p, notes, 36*2))
  assert.equal(totalBars(q), 36)
  assert.deepEqual(render(q).events.map(e => e.notes), notes.map(e => e.notes))
  assert.deepEqual(warnings, [])
})

test('factory performances preserve all sections with an explicit warning for folded variations', () => {
  for (const preset of ['pulse','fracture','haze','echo']) {
    const original = createProject(preset)
    const {project, warnings} = importMidi(encode(original))
    assert.deepEqual(project.arrangement, original.arrangement)
    assert.deepEqual(project.scenes.map(s => s.name), original.scenes.map(s => s.name))
    assert.match(warnings.join(' '), /variations/)
  }
})

test('All Notes Off honours the pedal while All Sound Off cuts immediately', () => {
  const {project, warnings} = importMidi(file([
    0,176,64,127, 0,144,60,100,
    24,176,123,0, 24,176,64,0,
    0,176,64,127, 0,144,62,110,
    24,176,120,0, 24,176,64,0,
  ]))
  const hits = project.scenes[0].clips[0].steps.filter(Boolean)
  assert.deepEqual(hits.map(s => s.gate), [2,1])
  assert.deepEqual(warnings, [])
})

test('swing moves a ratchet group without merging its individual hits into the next step', () => {
  const p = createProject('empty')
  p.swing = 0.36
  const steps = p.scenes[0].clips[2].steps
  steps[0] = step(42, {repeat:2})
  steps[3] = step(42, {repeat:3})
  steps[4] = step(42)
  const {project:q, warnings} = importMidi(encode(p))
  const hats = q.scenes[0].clips[0].steps
  assert.equal(hats[0].repeat, 2)
  assert.equal(hats[3].repeat, 3)
  assert.equal(hats[4].repeat, 1)
  assert.equal(render(q).events.length, render(p).events.length)
  assert.match(warnings.join(' '), /Swing on ratchets/)
})

test('preserve section automation over repeated identical clips without trusting malformed metadata',()=>{
  const p=createProject('empty')
  p.scenes[0].clips[0].steps[0]=step(36)
  p.arrangement=[{scene:0,bars:1,automation:{gain:[0,1.3]}},{scene:0,bars:1,automation:{filter:[-.3,.88],crossfade:[1,-1]}}]
  const bytes=encode(p)
  assert.deepEqual(importMidi(bytes).project.arrangement,p.arrangement)
  const tampered=Buffer.from(bytes)
  const i=tampered.indexOf('1.3')
  assert.ok(i>0)
  tampered[i]=57
  const loaded=importMidi(tampered).project
  assert.equal(loaded.arrangement[0].automation,undefined)
  assert.deepEqual(loaded.arrangement[1].automation,p.arrangement[1].automation)
})
