import {room, Sources} from './source.mjs'
import {Rack} from './rack.mjs'
import {wav} from './wav.mjs'
import {Recorder} from './recorder.mjs'
export {decodeSample} from './source.mjs'

function release({source, volume}, now) {
  volume.gain.cancelScheduledValues(now)
  volume.gain.setTargetAtTime(0, now, 0.002)
  source.stop(now + 0.012)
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
    const time = Math.max(ctx.currentTime, event.time)
    const input = this.rack.hit(event.track, time, event.cutoff)
    if (this.stem !== null && event.track !== this.stem) return
    const playing = []
    for (const note of event.notes) {
      const source = ctx.createBufferSource()
      const volume = ctx.createGain()
      volume.gain.value = event.velocity / Math.sqrt(event.notes.length)
      if (track.voice === 'sample') {
        if (!this.sources.playSample(source, volume, track, event, note, time)) continue
      } else {
        const seed = project.seed ^ ((1 + event.track) * 18233 + note * 9283)
        source.buffer = this.sources.synth(track, note, event.duration, seed)
        source.start(time)
      }
      source.connect(volume).connect(input)
      if (this.live) {
        const voice = {source, volume}
        playing.push(voice)
        this.active.add(voice)
        source.onended = () => {
          this.active.delete(voice)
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
    this.rack.reset()
  }

  dispose() {
    this.recording?.cancel()
    this.recording = null
    for (const voice of this.active) voice.source.stop()
    this.active.clear()
    this.rack.dispose()
    this.sources.cache.clear()
    this.sources.samples = []
  }
}

export async function bounce(wasm, project, events, duration, {
  stem = null, tail = 2, rate = 44100, bits = 16,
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
  const snapshot = structuredClone(project)
  const ctx = new OfflineAudioContext(2, frames, rate)
  const engine = new Engine(ctx, wasm, snapshot, stem)
  try {
    await engine.prepare()
    let yielded = performance.now()
    for (const event of events) {
      engine.play(event)
      if (performance.now() - yielded > 24) {
        await new Promise(resolve => setTimeout(resolve, 0))
        yielded = performance.now()
      }
    }
    return wav(await ctx.startRendering(), bits)
  } finally {
    engine.dispose()
  }
}
