// Optional integration suite, separate from the dependency-free Node tests.
// Playwright and Chromium are needed for a real Web Audio rendering graph.
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'

const {chromium} = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required','--disable-gpu','--disable-background-timer-throttling'],
  timeout: 120000,
})
const home = mkdtempSync(join(tmpdir(), 'downbeat-audio-'))
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('../', import.meta.url),
  env: {...process.env, DOWNBEAT_HOME:home, PORT:'0'},
  stdio: ['ignore','pipe','inherit'],
})

try {
  const lines = createInterface({input:server.stdout})[Symbol.asyncIterator]()
  const url = (await lines.next()).value.split(' ')[1]
  const page = await browser.newPage()
  page.on('pageerror', error => console.error(error))
  page.on('console', message => { if (message.type() === 'info') console.log(message.text()) })
  await page.goto(url + '/api/projects', {timeout:90000})
  const result = await page.evaluate(async () => {
    const {loadBlood, render} = await import('/sequence.mjs')
    const {createProject} = await import('/model.mjs')
    const {Engine, bounce, decodeSample} = await import('/audio/engine.mjs')
    const {wav} = await import('/audio/wav.mjs')
    const {analyseTempo} = await import('/audio/analysis.mjs')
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
      console.info('Rendering ' + preset)
      const p = createProject(preset)
      const {events, seconds} = render(p, 3)
      const start = performance.now()
      const buffer = await audio(p, events, seconds, {bits: preset === 'haze' ? 24 : 16})
      starts[preset] = {
        ...stats(buffer.getChannelData(0)),
        right: stats(buffer.getChannelData(1)).rms,
        detected: analyseTempo(wasm, buffer, {start:0,end:1}).bpm,
        durationError: Math.abs(buffer.duration - seconds),
        milliseconds: Math.round(performance.now() - start),
      }
    }

    // A single held note crosses an entire automation section without
    // retriggering. Its last quarter must reflect the new master settings.
    console.info('Testing gain, crossfade and filter automation')
    const song = createProject('empty')
    Object.assign(song.tracks[0], {voice:'sub', bus:'A', delay:0, reverb:0})
    const held = [{time:0, track:0, notes:[43], velocity:1, duration:2}]
    const automate = async (automation) => {
      song.arrangement = [{scene:0, bars:1, automation}]
      const data = (await audio(song, held, 2, {song:true})).getChannelData(0)
      return [stats(data,0,11025).rms, stats(data,77175).rms]
    }
    const gainCurve = await automate({gain:[0,1]})
    song.master.crossfade = 1
    const crossCurve = await automate({crossfade:[1,0]})
    song.master.crossfade = 0
    const filterCurve = await automate({filter:[0,1]})

    console.info('Comparing windowed export with a continuously scheduled reference')
    // The held chord, its ducking envelope and a later attack cross an
    // offline suspension. Isolate the dry graph for a PCM comparison.
    const fixture = createProject('empty')
    for (const t of fixture.tracks) t.reverb=t.delay=0
    const phrases = [
      {track:5, notes:[50,57], duration:2.2, velocity:.6, time:7.39},
      {track:0, notes:[36], duration:.3, velocity:.92, time:9.02},
      {track:5, notes:[53,62], duration:.8, velocity:.7, time:10.1},
    ]
    const referenceCtx = new OfflineAudioContext(2, 13 * 44100, 44100)
    const reference = new Engine(referenceCtx,wasm,fixture)
    await reference.prepare()
    phrases.forEach(e=>reference.play(e))
    const continuous = await referenceCtx.startRendering()
    reference.dispose()
    const windowed = await audio(fixture,phrases,13,{bits:24})
    let maxError=0
    for (const channel of [0,1]) {
      const first=continuous.getChannelData(channel)
      const second=windowed.getChannelData(channel)
      for(let i=0;i<first.length;i++) maxError=Math.max(maxError,Math.abs(first[i]-second[i]))
    }

    // Even consecutive uninterrupted Chrome feedback renders can differ
    // in phase. Test the first arrival and decay in musical time instead.
    // The first dotted-eighth crosses the suspension at eight seconds.
    fixture.bpm=120
    fixture.master.delay=.52
    fixture.tracks[0].delay=1
    fixture.tracks[0].decay=.11
    const tap={track:0,notes:[36],duration:.1,velocity:1}
    const wet=await audio(fixture,[{...tap,time:7.8},{...tap,time:11}],13,{bits:24})
    const echoes=[0,1].map(ch=>{
      const channel=wet.getChannelData(ch)
      const rms=(start,len=.13)=>stats(channel,Math.round(start*44100),Math.round((start+len)*44100)).rms
      return [rms(8.02,.13),rms(8.175),rms(8.55),rms(8.925),rms(11.375)]
    })

    console.info('Testing mixer and samples')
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

    console.info('Testing live capture')
    const engine = new Engine(ctx, wasm, p)
    await engine.prepare()
    const length = engine.sampleBuffer(0).length
    const release = engine.play({...chopped[0], time:ctx.currentTime + 0.01})
    release()
    engine.update(p, {filter:0.5})
    engine.play({...chopped[0], time:ctx.currentTime + 1})
    engine.stop()
    const active = engine.active.size
    // Run the stereo performance tap through a real AudioWorklet thread.
    // Record a full transfer block plus a partial one in the same take.
    tracks[0].voice = 'kick'
    tracks[0].tune = 0
    engine.update(p)
    engine.automate({gain:0,filter:0,crossfade:0}, ctx.currentTime + 0.01)
    engine.resetAutomation()
    const take = await engine.record({bits:24})
    console.info('Worklet running at '+ctx.sampleRate+' Hz')
    const bands = engine.spectrum()
    engine.play({...hit, time:ctx.currentTime + 0.05})
    while (take.elapsed < 0.45) await new Promise(resolve => setTimeout(resolve, 20))
    engine.stop()
    const recorded = await take.stop()
    console.info('Read '+recorded.size+' bytes from the recording')
    const live = await ctx.decodeAudioData(await recorded.arrayBuffer())
    const capped = await new Promise((resolve, reject) => {
      engine.record({seconds:0.09, onError:reject, onLimit:resolve}).catch(reject)
    })
    console.info('Reached capture limit')
    const limited = await (await capped.stop()).arrayBuffer()
    const discarded = await engine.record()
    discarded.cancel()
    engine.dispose()
    await ctx.close()
    return {
      starts, muted, stem, solo, faded, cleanTail, wetTail, maxError, echoes,
      gainCurve, crossCurve, filterCurve, bands:bands.length,
      live: stats(live.getChannelData(0)), duration: live.duration, channels: live.numberOfChannels,
      limited: limited.byteLength, cancelled: !discarded.active,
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
  assert.ok(result.maxError<.000001, 'offline scheduling discontinuity')
  const [left,right]=result.echoes
  assert.ok(left[1]>.001 && left[1]>left[0]*10, 'first delay arrives across the pause')
  assert.ok(left[1]>right[1]*2 && right[2]>left[2]*2 && left[3]>right[3]*2, 'echo alternates sides')
  assert.ok(left[1]>right[2] && right[2]>left[3] && left[3]>.0001, 'feedback decays')
  assert.ok(Math.abs(left[4]-left[1])<.1*left[1], 'the next attack excites the same delay')
  assert.equal(result.bands, 48)
  assert.ok(result.gainCurve[1] > result.gainCurve[0] * 3)
  assert.ok(result.crossCurve[1] > result.crossCurve[0] * 3)
  assert.ok(result.filterCurve[1] < result.filterCurve[0] * 0.1)
  assert.equal(result.muted.peak, 0)
  assert.equal(result.solo.peak, 0)
  assert.equal(result.faded.peak, 0)
  assert.ok(result.stem.peak > 0.1)
  assert.ok(result.wetTail > result.cleanTail + 0.0001)
  assert.equal(result.decoded, 44100)
  assert.equal(result.length, 44100)
  assert.equal(result.active, 0)
  assert.ok(result.live.peak > 0.1 && result.duration > 0.4)
  assert.equal(result.channels, 2)
  assert.equal(result.limited, 44 + Math.ceil(44100 * 0.09) * 4)
  assert.equal(result.cancelled, true)
  assert.ok(result.front > 0.025 && result.forwardEnd < 0.001)
  assert.ok(result.back > 0.025 && result.silent === 0)
  assert.ok(result.octave > 0.025 && result.octaveEnd < 0.001)
} finally {
  await browser.close()
  if (server.exitCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  rmSync(home, {recursive:true, force:true})
}
