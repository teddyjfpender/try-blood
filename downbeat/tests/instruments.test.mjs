import assert from 'node:assert/strict'
import test from 'node:test'
import { Sources } from '../public/audio/source.mjs'
import { loadBlood } from '../public/sequence.mjs'
import { voices, defaults } from '../public/model.mjs'

const wasm = await loadBlood()
const rate = 44100

function play(name, hz, velocity, seconds = 1.5) {
  const track = { voice:name, attack:0, decay:defaults[name][1], tune:0, tone:0.58 }
  return new Sources(ctx, wasm).synth(track, 69 + 12 * Math.log2(hz / 440), seconds, 915519, velocity).data
}
const ctx = {
  sampleRate: rate,
  createBuffer(channels, length) {
    assert.equal(channels, 1)
    return { length, copyToChannel(samples) { this.data = samples.slice() } }
  },
}
function stats(x, start, end) {
  let energy = 0, difference = 0
  for (let i = start; i < end; i++) {
    energy += x[i] ** 2
    difference += (x[i] - (x[i-1] ?? 0)) ** 2
  }
  return { rms: Math.sqrt(energy / (end - start)), brightness: Math.sqrt(difference / energy) }
}

test('the seven additional Blood patches respond to dynamics independently of gain', () => {
  for (const name of ['grand','felt','cello','strings','rumble','stack','vowel']) {
    assert.ok(voices.indexOf(name) >= 16)
    const hz = name === 'rumble' ? 61.735 : 220
    const quiet = play(name, hz, 0.18, 0.36)
    const loud = play(name, hz, 0.94, 0.36)
    assert.equal(quiet.length, loud.length)
    assert.ok(loud.every(n => Number.isFinite(n) && Math.abs(n) < 2.5), name)
    assert.ok(loud.some((n,i) => Math.abs(n - quiet[i]) > 0.001), name)
    assert.deepEqual(loud, play(name, hz, 0.94, 0.36))
    assert.equal(Math.abs(loud.at(-1)), 0)
  }
})

test('hammer pressure brightens the piano, felt softens it, and strings sustain', () => {
  const forte = play('grand', 440, 1)
  const piano = play('grand', 440, 0.18)
  const felt = play('felt', 440, 1)
  const early = samples => stats(samples, 0, 8820)
  const late = samples => stats(samples, 44100, 52920)
  assert.ok(early(forte).brightness > early(piano).brightness * 1.15)
  assert.ok(early(forte).brightness > early(felt).brightness * 1.12)
  assert.ok(late(forte).rms < early(forte).rms * 0.5)
  assert.ok(late(forte).rms > 0.005)
  const cello = play('cello', 220, 0.84)
  assert.ok(late(cello).rms > early(cello).rms * 0.72)
})

test('a 35 MIDI rumble kick settles close to G1 and keeps a bounded tail', () => {
  const x = play('rumble', 61.735, 0.94, 0.095)
  const start = Math.round(rate * 0.125)
  const end = Math.round(rate * 0.425)
  assert.equal(x.length, Math.ceil(rate * defaults.rumble[1]))
  assert.ok(stats(x, start, end).rms > 0.07)
  const strength = hz => {
    let real = 0, imag = 0
    for (let i = start; i < end; i++) {
      const p = i * hz * 2 * Math.PI / rate
      real += x[i] * Math.cos(p)
      imag += x[i] * Math.sin(p)
    }
    return Math.hypot(real, imag)
  }
  const root = strength(49.39)
  assert.ok(root > 4 * Math.max(strength(32), strength(61.735), strength(82)))
})

test('the timbre cache distinguishes pressure layers but shares repeated velocities', () => {
  const source = new Sources(ctx, wasm)
  const track = { voice:'grand', tune:0, attack:0, decay:1.1, tone:0.6 }
  const note = v => source.synth(track, 60, 0.125, 23, v)
  assert.equal(note(0.86), note(0.87))
  assert.notEqual(note(0.78), note(0.24))
  assert.equal(source.cache.size, 3)
})
