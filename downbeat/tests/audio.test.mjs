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
