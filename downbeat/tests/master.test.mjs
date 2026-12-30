import assert from 'node:assert/strict'
import test from 'node:test'
import { loadBlood } from '../public/sequence.mjs'
import { measureMaster } from '../public/audio/master.mjs'
import { wav } from '../public/audio/wav.mjs'

const wasm = await loadBlood()
const sine = (hz, gain) => t => gain * Math.sin(2 * Math.PI * hz * t + Math.PI / 4)
const silence = () => 0

function stereo(sampleRate, seconds, left, right = left) {
  const length = Math.round(sampleRate * seconds)
  const channels = [left, right].map(render =>
    Float32Array.from({length}, (_, i) => render(i / sampleRate, i)))
  return {
    sampleRate, length, numberOfChannels: 2,
    getChannelData(c) { return channels[c] },
    copyFromChannel(out, c, start) { out.set(channels[c].subarray(start, start + out.length)) },
  }
}
const near = (actual, expected, tolerance = 0.1) =>
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) < tolerance, actual + ' vs ' + expected)

test('gated stereo loudness agrees with FFmpeg ebur128 reference measurements', async () => {
  // Measured from three-second 24-bit WAVs using -af ebur128=peak=true
  // at both rates. The last 1 s of the stepped tones falls below the relative gate.
  for (const rate of [44100, 48000]) {
    for (const [hz, reference] of [[997, -14], [71, -20.6], [3100, -14.6]]) {
      const tone = sine(hz, 1)
      const signal = stereo(rate, 3, t => {
        const amplitude = hz === 997 ? 0.2 : t < 1 ? 0.05 : t < 1.5 ? 0.15 : t < 2 ? 0.2 : 0.002
        return amplitude * tone(t)
      })
      const {gain, report} = await measureMaster(wasm, signal)
      assert.equal(gain, 1)
      assert.equal(report.gainDb, 0)
      assert.equal(report.inputLufs, report.lufs)
      near(report.lufs, reference)
      near(report.truePeakDb, -14)
    }
  }
})

test('the 4x FIR detects inter-sample peaks and caps loudness gain without flattening transients', async () => {
  // At one quarter of the sample rate, this phase misses both sine peaks.
  // Add silence to stress both gates before asking for a high delivery level.
  const wave = sine(12000, 0.44)
  const buffer = stereo(48000, 3, t => t < 0.42 ? wave(t) : 0)
  const stats = await measureMaster(wasm, buffer)
  assert.ok(stats.report.truePeakDb > stats.report.samplePeakDb + 2.8)
  const burst = stereo(48000, 3, t => t < 0.01 ? wave(t) : 0)
  const limited = await measureMaster(wasm, burst, -6)
  assert.equal(limited.report.limited, true)
  near(limited.report.truePeakDb, -1, 0.001)
  assert.ok(limited.report.lufs < -6)
  near(limited.report.lufs - limited.report.inputLufs, limited.report.gainDb, 0.001)
})

test('master gain is linked across channels and the WAV reaches its measured target', async () => {
  const buffer = stereo(44100, 2, sine(997, 0.07), sine(997, 0.035))
  const old = buffer.getChannelData(0).slice()
  const {gain, report} = await measureMaster(wasm, buffer, -14)
  assert.ok(gain > 1 && !report.limited)
  near(report.lufs, -14, 0.001)
  const bytes = Buffer.from(await wav(buffer, 24, gain).arrayBuffer())
  const at = ch => (_, i) => bytes.readIntLE(44 + 6 * i + 3 * ch, 3) / 8388608
  const result = stereo(44100, 2, at(0), at(1))
  near((await measureMaster(wasm, result)).report.lufs, -14, 0.001)
  near(result.getChannelData(0)[170], result.getChannelData(1)[170] * 2, 0.00001)
  assert.deepEqual(buffer.getChannelData(0), old)
})

test('silence and short clips have no integrated number, and low-level material has a gain limit', async () => {
  const empty = stereo(48000, 1, silence)
  const {gain, report} = await measureMaster(wasm, empty, -16)
  assert.equal(gain, 1)
  assert.equal(report.lufs, null)
  assert.equal(report.truePeakDb, null)
  assert.equal(report.samplePeakDb, null)
  const tiny = await measureMaster(wasm, stereo(48000, 0.22, sine(997, 0.2)), -14)
  assert.equal(tiny.report.lufs, null)
  near(tiny.report.samplePeakDb, -14)
  assert.equal(tiny.gain, 1)
  const low = await measureMaster(wasm, stereo(48000, 1, sine(997, 0.001)), -14)
  assert.ok(low.report.limited)
  near(low.report.gainDb, 24)
  const oneSide = await measureMaster(wasm, stereo(48000, 1, silence, sine(997, 0.5)))
  near(oneSide.report.lufs, -9.03)
  for (const invalid of [0, -31, -5, NaN, Infinity]) await assert.rejects(measureMaster(wasm, empty, invalid))
  await assert.rejects(measureMaster(wasm, stereo(48000, 1, () => NaN)))
})

test('the peak meter preserves its history across chunks and flushes the last sample', async () => {
  // At offset 65536 the test pair straddles adjacent Wasm calls.
  const findPeak = at => measureMaster(wasm, stereo(48000, 2, (_, i) => i === at || i === at + 1 ? 0.72 : 0))
  const baseline = (await findPeak(1900)).report
  assert.ok(baseline.truePeakDb > baseline.samplePeakDb + 1)
  for (const position of [65535,95998]) {
    const current = (await findPeak(position)).report
    near(current.truePeakDb, baseline.truePeakDb, 1e-7)
  }
})
