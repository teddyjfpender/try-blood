// Optional integration suite, separate from the dependency-free Node tests.
// Playwright and Chromium are needed for a real Web Audio rendering graph.
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const {chromium} = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required'],
})
try {
  const page = await browser.newPage()
  await page.route('http://localhost/**', route => {
    const name = new URL(route.request().url()).pathname
    if (name === '/') return route.fulfill({body: '<!doctype html><title>Audio tests</title>', contentType:'text/html'})
    if (!/^\/(audio\/)?[a-z]+\.(mjs|wasm)$/.test(name)) return route.abort()
    return route.fulfill({
      path: fileURLToPath(new URL('../public' + name, import.meta.url)),
      contentType: name.endsWith('mjs') ? 'text/javascript' : 'application/wasm',
    })
  })
  await page.goto('http://localhost/')
  const result = await page.evaluate(async () => {
    const {loadBlood, render} = await import('/sequence.mjs')
    const {createProject} = await import('/model.mjs')
    const {Engine, bounce, decodeSample} = await import('/audio/engine.mjs')
    const {wav} = await import('/audio/wav.mjs')
    const wasm = await loadBlood()
    const ctx = new AudioContext({sampleRate: 44100})
    await ctx.resume()
    function stats(data, start = 0, end = data.length) {
      let peak = 0
      let energy = 0
      for (let i = start; i < end; i++) {
        peak = Math.max(peak, Math.abs(data[i]))
        energy += data[i] ** 2
      }
      return {peak, rms: Math.sqrt(energy / (end - start))}
    }
    async function audio(p, events, seconds, settings) {
      const blob = await bounce(wasm, p, events, seconds, {tail: 0, ...settings})
      return ctx.decodeAudioData(await blob.arrayBuffer())
    }
    const starts = {}
    for (const preset of ['pulse', 'fracture', 'haze', 'echo']) {
      const p = createProject(preset)
      const {events, seconds} = render(p, 3)
      const start = performance.now()
      const buffer = await audio(p, events, seconds, {bits: preset === 'haze' ? 24 : 16})
      starts[preset] = {
        ...stats(buffer.getChannelData(0)),
        right: stats(buffer.getChannelData(1)).rms,
        durationError: Math.abs(buffer.duration - seconds),
        milliseconds: Math.round(performance.now() - start),
      }
    }

    const p = createProject('empty')
    const hit = {time:0,track:0,notes:[36],velocity:1,duration:0.25}
    const {tracks, master} = p
    const test = async (options, events = [hit]) => {
      const buffer = await audio(p, events, 0.8, options)
      return buffer.getChannelData(0)
    }
    tracks[0].mute = true
    const muted = stats(await test())
    const stem = stats(await test({stem:0}))
    tracks[0].mute = false
    tracks[3].solo = true
    const solo = stats(await test())
    tracks[3].solo = false
    tracks[0].bus = 'A'
    master.crossfade = 1
    const faded = stats(await test())
    master.crossfade = 0
    const clean = await test()
    const cleanTail = stats(clean, 22050).rms
    tracks[0].delay = 1
    tracks[0].reverb = 1
    const wetTail = stats(await test(), 22050).rms

    // A synthetic test pulse at the beginning of the third slice. This is
    // also a round trip through real WAV encoding and sample decoding.
    const mono = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const values = mono.getChannelData(0)
    for (let i = 5700; i < 6150; i++) values[i] = 0.8 * Math.sin(i * 0.11)
    const data = await new Promise(resolve => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsDataURL(wav(mono))
    })
    const decoded = await decodeSample(ctx, data)
    tracks[0].voice = 'sample'
    tracks[0].sample = {name:'pulse.wav', data, start:0, end:1, reverse:false, root:36}
    tracks[0].delay = tracks[0].reverb = 0
    const chopped = [{...hit, slice:2}]
    const forward = await test({}, chopped)
    const silentSlice = await test({}, [{...hit, slice:3}])
    tracks[0].sample.reverse = true
    const backward = await test({}, chopped)
    tracks[0].tune = 12
    const faster = await test({}, chopped)

    const engine = new Engine(ctx, wasm, p)
    await engine.prepare()
    const length = engine.sampleBuffer(0).length
    const release = engine.play({...chopped[0], time:ctx.currentTime + 0.01})
    release()
    engine.update(p, {filter:0.5})
    engine.play({...chopped[0], time:ctx.currentTime + 1})
    engine.stop()
    const active = engine.active.size
    engine.dispose()
    await ctx.close()
    return {
      starts, muted, stem, solo, faded, cleanTail, wetTail,
      decoded:decoded.length, length, active,
      front:stats(forward,0,1250).rms, forwardEnd:stats(forward,1500,2800).rms,
      back:stats(backward,1500,2800).rms, silent:stats(silentSlice).peak,
      octave:stats(faster,700,1500).rms, octaveEnd:stats(faster,1650,2800).rms,
    }
  })
  console.log(result)
  for (const m of Object.values(result.starts)) {
    assert.ok(m.peak < 1 && m.rms > 0.025 && m.right > 0.025)
    assert.ok(m.durationError <= 1 / 44100)
  }
  assert.equal(result.muted.peak, 0)
  assert.equal(result.solo.peak, 0)
  assert.equal(result.faded.peak, 0)
  assert.ok(result.stem.peak > 0.1)
  assert.ok(result.wetTail > result.cleanTail + 0.0001)
  assert.equal(result.decoded, 44100)
  assert.equal(result.length, 44100)
  assert.equal(result.active, 0)
  assert.ok(result.front > 0.025 && result.forwardEnd < 0.001)
  assert.ok(result.back > 0.025 && result.silent === 0)
  assert.ok(result.octave > 0.025 && result.octaveEnd < 0.001)
} finally {
  await browser.close()
}
