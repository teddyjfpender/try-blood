import assert from 'node:assert/strict'
import test from 'node:test'
import {loadBlood} from '../public/sequence.mjs'
import {contour, uniform} from '../public/cuts.mjs'
import {detectSpeech} from '../public/speech.mjs'
import {voicemail} from '../public/spoken.mjs'

const dsp = await loadBlood()

function boundaries(wave, duration) {
  const before = wave.slice()
  const markers = detectSpeech(dsp, wave, duration)
  assert.deepEqual(wave, before)
  assert.deepEqual(markers, detectSpeech(dsp, wave, duration))
  assert.equal(markers.length, 15)
  const all = [0, ...markers, 1]
  assert.ok(all.slice(1).every((t, i) => t - all[i] >= 0.0002))
  return markers.map(fraction => fraction * duration)
}

test('speech detector preserves natural pauses in the included spoken recording', () => {
  const raw = Buffer.from(voicemail.split(',')[1], 'base64')
  const sampleRate = raw.readUInt32LE(24)
  const pcm = Float32Array.from({length: raw.readUInt32LE(40)/2}, (_,i) => raw.readInt16LE(44+i*2)/32768)
  const buffer = {sampleRate, length:pcm.length, numberOfChannels:1, getChannelData:()=>pcm}
  const wave = contour(dsp, buffer, {start:0,end:1})
  const seconds = pcm.length/sampleRate
  const cuts = boundaries(wave, seconds)
  // Approximate phrase boundaries measured on the PCM, in seconds. No
  // transcript or preset-specific timings are supplied to the detector.
  for (const boundary of [.14, .51, .84, 1.75, 2.85, 3.79]) {
    assert.ok(cuts.some(x => Math.abs(x - boundary) < .05), boundary + ' missing in ' + cuts)
  }
  assert.ok(!cuts.some(t => (t>.56 && t<.8) || (t>1.82 && t<2.78)))
  const level = t => {
    const i = Math.round(t * sampleRate)
    const block = pcm.slice(i - 48, i + 48)
    return block.reduce((sum, x) => sum + x*x, 0) / block.length
  }
  const median = positions => positions.map(level).sort((a,b) => a-b)[7]
  assert.ok(median(cuts) < median(uniform().map(x => x * seconds)))
})

test('sixteen spoken bursts each start on their own pad with room before the consonant', () => {
  const data = new Float32Array(3200 * 2)
  for (let i = 0; i < 3200; i++) {
    const phase = i % 200
    if (phase >= 20 && phase < 115) data[2*i] = 0.4
    if (phase === 20) data[2*i+1] = 0.94
  }
  const cuts = boundaries(data, 6.4)
  for (let i = 1; i <= 15; i++) {
    const lead = i * .4 + .04 - cuts[i-1]
    assert.ok(lead > .003 && lead < .04, 'lead time ' + lead)
  }
  // Relative energy thresholds make the same decision at a quieter level.
  assert.deepEqual(cuts, boundaries(data.map(x => x / 32), 6.4))
})

test('voiced valleys win over plosives and sustained vowel centres when pauses are short', () => {
  const bins = 3200
  const wave = new Float32Array(bins * 2)
  for (let i=0; i<bins; i++) {
    const offset = i % 200
    wave[2*i] = Math.abs(offset-86) < 10 ? .08 : .7
    if (offset === 98) wave[2*i+1] = .87
  }
  const cuts = boundaries(wave, 3.2)
  for (const t of cuts) {
    const at = Math.round(1000*t) % 200
    assert.ok(Math.abs(at-86) < 9, at + ' ms')
  }
})

test('silence, non-finite data and short selections are safe and sparse input preserves handle spacing', () => {
  assert.deepEqual(detectSpeech(dsp, new Float32Array(8192), 4), uniform())
  assert.deepEqual(detectSpeech(dsp, new Float32Array(0), 0), uniform())
  const invalid = new Float32Array(200).fill(.2)
  invalid[53] = NaN
  assert.deepEqual(detectSpeech(dsp, invalid, .5), uniform())
  for (const n of [1, 13, 31, 32, 33, 49, 65, 157, 511, 4096]) {
    const sparse = new Float32Array(n*2)
    sparse[n - n%2] = .7
    boundaries(sparse, 120)
    boundaries(sparse, .012)
  }
  assert.throws(() => detectSpeech(dsp, new Float32Array(5), 3))
  assert.throws(() => detectSpeech(dsp, new Float32Array(8194), 3))
})
