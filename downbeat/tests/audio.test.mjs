import test from 'node:test'
import assert from 'node:assert/strict'
import {wav} from '../public/audio/wav.mjs'
import {busGain} from '../public/audio/rack.mjs'
import {sampleRegion} from '../public/audio/source.mjs'
import {loadBlood} from '../public/sequence.mjs'
import {voices} from '../public/model.mjs'

test('the shipped Blood module renders every synth patch at 44.1 and 48 kHz', async () => {
  const wasm = await loadBlood()
  const frames = 24000
  const p = wasm.blood_alloc(frames * 4, 16) >>> 0
  assert.ok(p)
  try {
    for (const rate of [44100,48000]) {
      for (const [i,voice] of voices.entries()) {
        if (voice === 'sample') continue
        const render = (tone) => {
          wasm.db_voice(p, frames, i, 110, rate, 0.005, 0.15, tone, 0.4, 503)
          return new Float32Array(wasm.memory.buffer, p, frames).slice()
        }
        const a = render(0)
        const b = render(1)
        assert.equal(Math.abs(a[0]), 0, voice)
        assert.equal(Math.abs(a.at(-1)), 0, voice)
        assert.ok(a.every(x => Number.isFinite(x) && Math.abs(x) <= 3), voice)
        assert.ok(b.some(x => Math.abs(x) > 0.03), voice)
        assert.notDeepEqual(a, b, voice)
        assert.deepEqual(render(1), b, voice)
      }
    }
  } finally {
    wasm.blood_free(p, frames * 4)
  }
})

test('sub oscillator pitch in Hz is independent of the device sample rate', async () => {
  const wasm = await loadBlood()
  for (const rate of [32000,44100,48000,96000]) {
    const p = wasm.blood_alloc(rate * 4, 16) >>> 0
    assert.ok(p)
    try {
      wasm.db_voice(p, rate, voices.indexOf('sub'), 110, rate, 0, 0.3, 0, 0.9, 4)
      const a = new Float32Array(wasm.memory.buffer, p, rate)
      let up = 0
      for (let i = 1; i < rate; i++) if (a[i] > 0 && a[i-1] <= 0) up++
      assert.equal(up, 110)
    } finally {
      wasm.blood_free(p, rate * 4)
    }
  }
})

test('crossfader centre, end stops and bypass are exact', () => {
  for (const bus of ['A','B','THRU']) assert.equal(busGain(bus, 0), 1)
  assert.equal(busGain('A', 1), 0)
  assert.equal(busGain('B', -1), 0)
  assert.equal(busGain('THRU', 1), 1)
  assert.equal(busGain('THRU', -1), 1)
  assert.ok(Math.abs(busGain('A', 0.5) - Math.SQRT1_2) < 1e-6)
})

test('chops are measured inside the trim range and reverse keeps the slice ID', () => {
  const s = {start:0.125, end:0.625, reverse:false}
  assert.deepEqual(sampleRegion(s, undefined, 16), {offset:2, length:8})
  assert.deepEqual(sampleRegion(s, 3, 16), {offset:3.5, length:0.5})
  s.reverse = true
  assert.deepEqual(sampleRegion(s, undefined, 16), {offset:6, length:8})
  assert.deepEqual(sampleRegion(s, 3, 16), {offset:12, length:0.5})
})

test('WAV encodes little-endian interleaved stereo with full-scale saturation', async () => {
  const data = [[-2, 0.5], [2, -0.125]]
  const buffer = {numberOfChannels:2, length:2, sampleRate:48000, getChannelData:i => data[i]}
  for (const bits of [16,24]) {
    const bytes = Buffer.from(await wav(buffer, bits).arrayBuffer())
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
    assert.equal(bytes.readUInt32LE(4), bytes.length - 8)
    assert.equal(bytes.readUInt16LE(22), 2)
    assert.equal(bytes.readUInt32LE(24), 48000)
    assert.equal(bytes.readUInt16LE(34), bits)
    assert.equal(bytes.readUInt32LE(40), bytes.length - 44)
    const max = 2 ** (bits - 1)
    const pcm = Array.from({length:4}, (_, i) => bytes.readIntLE(44 + i * bits / 8, bits / 8))
    assert.deepEqual(pcm, [-max, max - 1, max / 2, -max / 8])
  }
  assert.throws(() => wav(buffer, 32))
})

test('master spectrum follows low, mid and high tones after growing shared Wasm memory', async () => {
  const {Spectrum} = await import('../public/audio/analysis.mjs')
  const wasm = await loadBlood()
  const rate = 48000
  let hz = 0
  const analyser = {
    fftSize:4096,
    getFloatTimeDomainData(data) {
      for (let i=0; i<data.length; i++) data[i] = 0.5 * Math.sin(2 * Math.PI * i * hz / rate)
    },
  }
  const meter = new Spectrum(wasm, analyser, rate)
  assert.ok(meter.read().every(v => v === 0))
  for (const testHz of [110,440,1000,12000]) {
    hz = testHz
    const size = 1024 * 1024
    const p = wasm.blood_alloc(size, 16) >>> 0
    for (let i=0; i<12; i++) meter.read()
    const peak = Math.max(...meter.values)
    const index = meter.values.indexOf(peak)
    const bandHz = 40 * 400 ** ((index + 0.5) / meter.values.length)
    assert.ok(Math.abs(bandHz / hz - 1) < 0.10)
    assert.ok(peak > 0.86 && peak < 0.93)
    wasm.blood_free(p, size)
  }
  meter.dispose()
})

test('sample tempo detection follows the trimmed rhythm and fit uses its exact length', async () => {
  const {analyseTempo, fitBars} = await import('../public/audio/analysis.mjs')
  const wasm = await loadBlood()
  const rate = 44100
  for (const bpm of [90,118,120,124,126,128,138]) {
    const data = new Float32Array(Math.ceil(rate * 60 / bpm * 16))
    const buffer = {
      length:data.length, duration:data.length / rate, sampleRate:rate, numberOfChannels:1,
      getChannelData() { return data },
    }
    const track = {sample:{start:0.5, end:1, root:56}}
    assert.equal(analyseTempo(wasm, buffer, track.sample).bpm, null)
    for (let i=0; i<8; i++) data[Math.floor((8 + i) * rate * 60 / bpm)] = 1
    const result = analyseTempo(wasm, buffer, track.sample)
    assert.ok(Math.abs(result.bpm - bpm) < 0.5, bpm + ' read as ' + result.bpm)
    assert.ok(result.confidence > 0.5)
    const fit = fitBars(track, buffer, bpm, 1)
    assert.ok(Math.abs(fit.tune - 12) < 0.001)
    assert.equal(fit.note, 56)
    assert.equal(fit.gate, 16)
    assert.throws(() => fitBars(track, buffer, bpm, 0.25))
  }
})

test('scheduled crossfades drive the sidechain at event time and stop restores manual values', async () => {
  const {Rack} = await import('../public/audio/rack.mjs')
  const fakeParam = () => ({
    calls:[],
    setValueAtTime(...args) { this.calls.push(['set',...args]) },
    linearRampToValueAtTime(...args) { this.calls.push(['ramp',...args]) },
    cancelScheduledValues(...args) { this.calls.push(['cancel',...args]) },
    setTargetAtTime(...args) { this.calls.push(['target',...args]) },
  })
  const rack = Object.assign(Object.create(Rack.prototype), {
    ctx:{currentTime:0, sampleRate:48000}, moves:[],
    settings:{gain:0.8, filter:0, crossfade:0},
    master:{gain:fakeParam()}, lowpass:{frequency:fakeParam()}, highpass:{frequency:fakeParam()},
    channels:['A','B','THRU'].map(bus => ({bus, cross:{gain:fakeParam()}})),
  })
  rack.automate({gain:1, filter:-1, crossfade:-1}, 1)
  rack.automate({gain:0, filter:1, crossfade:1}, 2)
  assert.equal(rack.busLevel('A', 0.5), 1)
  assert.equal(rack.busLevel('B', 1), 0)
  assert.equal(rack.busLevel('A', 1.5), 0.5)
  assert.equal(rack.busLevel('THRU', 1.5), 1)
  assert.equal(rack.busLevel('A', 2.5), 0)
  assert.deepEqual(rack.master.gain.calls,[['set',0.5,1],['ramp',0,2]])
  assert.deepEqual(rack.highpass.frequency.calls,[['set',18,1],['ramp',8500,2]])
  assert.deepEqual(rack.lowpass.frequency.calls,[['set',70,1],['ramp',21000,2]])
  rack.ctx.currentTime = 1.25
  rack.resetAutomation()
  assert.deepEqual(rack.master.gain.calls.slice(-2), [['cancel',1.25],['target',0.4,1.25,0.006]])
  assert.equal(rack.busLevel('A', 2.5), 1)
})

test('the worklet preserves mono, stereo and silence across a partial block at the limit', async t => {
  const messages = []
  let Processor
  // Stand in for the worklet host and simulate the real transfer semantics.
  globalThis.AudioWorkletProcessor = class {
    port = {postMessage(data, transfer) { messages.push(structuredClone(data, {transfer})) }}
  }
  globalThis.registerProcessor = (name, cls) => { Processor = cls }
  t.after(() => {
    delete globalThis.AudioWorkletProcessor
    delete globalThis.registerProcessor
  })
  await import('../public/audio/capture.mjs')
  const processor = new Processor({processorOptions:{bits:16, frames:16391}})
  const left = new Float32Array(16381).fill(0.5)
  const right = new Float32Array(16381).fill(-0.25)
  const process = (samples, count) => processor.process([samples], [[new Float32Array(count)]])
  assert.equal(process([left,right], left.length), true)
  assert.equal(process([left.subarray(0, 5)], 5), true)
  assert.equal(process([], 128), false)
  const [first, last, done] = messages
  assert.equal(first.length, 16384 * 4)
  assert.equal(last.length, 7 * 4)
  assert.deepEqual(done, {frames:16391, limit:true})
  const pcm = Buffer.concat([first, last])
  assert.equal(pcm.readInt16LE(0), 16384)
  assert.equal(pcm.readInt16LE(2), -8192)
  for (let i=16381; i<16386; i++) {
    assert.equal(pcm.readInt16LE(4 * i), 16384)
    assert.equal(pcm.readInt16LE(4 * i + 2), 16384)
  }
  assert.ok(pcm.subarray(16386 * 4).every(x => x === 0))
})
