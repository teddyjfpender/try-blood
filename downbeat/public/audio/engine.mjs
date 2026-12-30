import {automationAt, songClock} from '../sequence.mjs'
import {room, Sources} from './source.mjs'
import {Rack} from './rack.mjs'
import {wav} from './wav.mjs'
import {measureMaster} from './master.mjs'
import {Recorder} from './recorder.mjs'
import {Spectrum} from './analysis.mjs'
export {decodeSample} from './source.mjs'

function release({source, volume, end}, now) {
  volume.gain.cancelScheduledValues(now)
  volume.gain.setTargetAtTime(0, now, 0.002)
  source.stop(Math.min(end, now + 0.012))
}

export class Engine {
  constructor(ctx, wasm, project, stem = null) {
    this.ctx = ctx
    this.stem = stem
    this.live = typeof ctx.startRendering !== 'function'
    this.sources = new Sources(ctx, wasm)
    this.rack = new Rack(ctx, room(ctx, wasm))
    this.analyser = this.rack.analyser
    this.meters = this.rack.channels.map(channel => channel.meter)
    this.active = new Set()
    this.polyphony = Array.from({length:8}, () => [])
    this.update(project)
  }

  update(project, performance = {}) {
    this.project = project
    this.rack.update(project, {...project.master, ...performance}, this.stem)
  }

  async prepare(project = this.project) {
    await this.sources.prepare(project.tracks)
  }

  sampleBuffer(index) {
    return this.sources.samples[index]?.buffer ?? null
  }

  // time is absolute AudioContext time in seconds. The optional release
  // function returned here can shorten a held pad without affecting a chord
  // played on another pad or the transport.
  play(event) {
    const {ctx, project} = this
    const track = project.tracks[event.track]
    const lane = this.rack.channels[event.track]
    // An audible kick on a different track can still duck an isolated stem.
    // Retain muted voices live so an unmute mid-note reveals the sustain.
    if (!this.live && !lane.audible) {
      if (lane.trigger) this.rack.hit(event.track, event.time, event.cutoff)
      return
    }
    const {notes} = event
    // Render every member of a chord before scheduling its first note.
    // Cold buffer-cache misses must not strum a chord at live-input time.
    const buffers = track.voice === 'sample' ? null : notes.map(note => {
      const seed = project.seed ^ ((1 + event.track) * 18233 + note * 9283)
      return this.sources.synth(track, note, event.duration, seed, event.velocity)
    })
    const time = Math.max(ctx.currentTime, event.time)
    const input = this.rack.hit(event.track, time, event.cutoff)
    const playing = []
    const laneVoices = this.polyphony[event.track].filter(v => v.end > time)
    this.polyphony[event.track] = laneVoices
    for (const [i, note] of notes.entries()) {
      const source = ctx.createBufferSource()
      const volume = ctx.createGain()
      volume.gain.value = event.velocity / Math.sqrt(notes.length)
      let seconds
      if (buffers) {
        source.buffer = buffers[i]
        seconds = source.buffer.duration
        source.start(time)
      } else {
        seconds = this.sources.playSample(source, volume, track, event, note, time)
        if (!seconds) continue
      }
      // Spread chords before the channel's pan stage, leaving single notes
      // in the centre and respecting hard-left or hard-right bus placement.
      if (buffers && notes.length > 1 && !lane.kick) {
        const spread = ctx.createStereoPanner()
        spread.pan.value = (2 * i / (notes.length - 1) - 1) * 0.37
        source.connect(volume).connect(spread).connect(input)
      } else {
        source.connect(volume).connect(input)
      }
      // Bound retrigger piles on long gates. Use the same oldest-note
      // release policy in real time and offline, including the short fade.
      if (laneVoices.length >= 32) release(laneVoices.shift(), time)
      const voice = {source, volume, end:time + seconds}
      laneVoices.push(voice)
      if (this.live) {
        playing.push(voice)
        this.active.add(voice)
        source.onended = () => {
          this.active.delete(voice)
          const current = this.polyphony[event.track]
          const index = current?.indexOf(voice) ?? -1
          if (index >= 0) current.splice(index, 1)
          source.disconnect()
          volume.disconnect()
        }
      }
    }
    return () => {
      for (const voice of playing) {
        if (this.active.delete(voice)) release(voice, ctx.currentTime)
      }
    }
  }

  automate(settings, time, sync) {
    this.rack.automate(settings, time, sync)
  }

  resetAutomation() {
    this.rack.resetAutomation()
  }

  spectrum() {
    this.meter ??= new Spectrum(this.sources.wasm, this.analyser, this.ctx.sampleRate)
    return this.meter.read()
  }

  async record(options) {
    if (!this.live || this.recording?.active) throw new Error('A live audio session with no active recording is required.')
    const recorder = new Recorder(this.ctx, this.analyser, () => {
      if (this.recording === recorder) this.recording = null
    }, options)
    this.recording = recorder
    return recorder.start()
  }

  stop() {
    for (const voice of this.active) release(voice, this.ctx.currentTime)
    this.active.clear()
    this.polyphony.forEach(voices => { voices.length = 0 })
    this.rack.reset()
  }

  dispose() {
    this.meter?.dispose()
    this.meter = null
    this.recording?.cancel()
    this.recording = null
    for (const voice of this.active) voice.source.stop()
    this.active.clear()
    this.polyphony = []
    this.rack.dispose()
    this.sources.cache.clear()
    this.sources.samples = []
  }
}

export async function bounce(wasm, project, events, duration, {
  stem = null, tail = 2, rate = 44100, bits = 16, song = false,
  target = null, onMeasure = null,
} = {}) {
  if (stem !== null && (!Number.isInteger(stem) || stem < 0 || stem > 7)) throw new Error('Invalid stem.')
  const frames = Math.ceil((duration + tail) * rate)
  if (!Number.isSafeInteger(frames) || frames <= 0 || frames > 50000000) {
    throw new Error('Choose a shorter arrangement or a lower export rate.')
  }
  let count = 0
  for (const e of events) {
    if (stem === null || e.track === stem) count += e.notes.length
    if (count > 80000) throw new Error('Too many notes in one bounce. Render by scene or stem.')
  }

  // An edit in the live UI during rendering cannot alter the bounced take.
  // Events can share their note arrays with the editor's steps.
  const {snapshot, queue} = structuredClone({snapshot:project, queue:events})
  const ctx = new OfflineAudioContext(2, frames, rate)
  const engine = new Engine(ctx, wasm, snapshot, stem)
  try {
    await engine.prepare()
    if (song && snapshot.arrangement.some(part => part.automation || part.tempo)) {
      const clock = songClock(snapshot)
      for (let i = 0; i < clock.ticks; i++) {
        engine.automate(automationAt(snapshot, i), clock.time(i), clock.sync(i))
      }
    }
    let yielded = performance.now()
    // Schedule long exports a few seconds at a time. Suspending a single
    // offline graph preserves the reverb, automation, held notes and sample
    // position without keeping thousands of pending sources alive at once.
    // Schedule one second ahead of each pause to tolerate quantum rounding.
    let rendering
    let boundary = 8
    const windowed = duration > 12 && typeof ctx.suspend === 'function' && typeof ctx.resume === 'function'
    queue.sort((a,b) => a.time - b.time)
    for (const event of queue) {
      if (windowed && event.time >= boundary + 1 && boundary + 1 < duration) {
        const pause = ctx.suspend(boundary)
        if (!rendering) rendering = ctx.startRendering()
        else await ctx.resume()
        await Promise.race([pause, rendering])
        boundary = Math.max(boundary + 8, event.time + 1)
      }
      engine.play(event)
      if (performance.now() - yielded > 24) {
        await new Promise(resolve => setTimeout(resolve, 0))
        yielded = performance.now()
      }
    }
    if (rendering) await ctx.resume()
    const rendered = await (rendering ?? ctx.startRendering())
    if (target === null && !onMeasure) return wav(rendered, bits)
    const {gain, report} = await measureMaster(wasm, rendered, target)
    const file = wav(rendered, bits, gain)
    onMeasure?.(report)
    return file
  } finally {
    engine.dispose()
  }
}
