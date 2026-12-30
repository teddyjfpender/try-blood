import {voices} from '../model.mjs'

// Never hold a typed view across calls. A second engine (e.g. an offline
// export) can use the same module and grow its linear memory.
function writeChannel(wasm, buffer, channel, synthesize) {
  const bytes = buffer.length * 4
  const ptr = wasm.blood_alloc(bytes, 16) >>> 0
  if (!ptr) throw new Error('Out of memory rendering audio. Shorten the note or lower the sample rate.')
  try {
    synthesize(ptr, buffer.length)
    buffer.copyToChannel(new Float32Array(wasm.memory.buffer, ptr, buffer.length), channel)
  } finally {
    wasm.blood_free(ptr, bytes)
  }
}

export function room(ctx, wasm) {
  const ir = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 2), ctx.sampleRate)
  for (let i = 0; i < 2; i++) {
    writeChannel(wasm, ir, i, (ptr, n) => wasm.db_room(ptr, n, ctx.sampleRate, [27183, 92457][i]))
  }
  return ir
}

export async function decodeSample(ctx, data) {
  // Only decode the in-project bytes. Projects never trigger a URL fetch.
  const base64 = data.slice(data.indexOf(',') + 1)
  let buffer
  try {
    const raw = atob(base64)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i)
    buffer = await ctx.decodeAudioData(bytes.buffer)
  } catch {
    throw new Error('Could not decode this sample. Try a PCM WAV file.')
  }
  if (buffer.duration > 120 || buffer.numberOfChannels > 2) {
    throw new Error('Trim the sample to two minutes or less and use mono or stereo.')
  }
  return buffer
}

function reverse(ctx, buffer) {
  const result = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
  for (let i = 0; i < buffer.numberOfChannels; i++) {
    result.copyToChannel(buffer.getChannelData(i), i)
    result.getChannelData(i).reverse()
  }
  return result
}

// Slice numbers always refer to the forward waveform. Reverse changes the
// direction of that selected region, never the position of the chop.
export function sampleRegion(sample, slice, duration) {
  const left = slice === undefined ? 0 : sample.cuts?.[slice-1] ?? slice / 16
  const right = slice === undefined ? 1 : sample.cuts?.[slice] ?? (slice+1) / 16
  const width = (sample.end - sample.start) * (right-left)
  const start = sample.start + left * (sample.end - sample.start)
  const offset = sample.reverse ? 1 - start - width : start
  return {offset: Math.max(0, offset) * duration, length: width * duration}
}

export class Sources {
  constructor(ctx, wasm) {
    this.ctx = ctx
    this.wasm = wasm
    this.samples = []
    this.cache = new Map()
    this.frames = 0
  }

  async prepare(tracks) {
    // Tracks can chop the same take independently. Share the decoded and
    // reversed buffers across those tracks, including after a reorder.
    const decoded = new Map(this.samples.filter(Boolean).map(item => [item.data, item]))
    this.samples = tracks.map(({sample}) => {
      if (!sample) return null
      const {data} = sample
      if (decoded.has(data)) return decoded.get(data)
      const item = {data}
      decoded.set(data, item)
      item.ready = decodeSample(this.ctx, data).then(buffer => { item.buffer = buffer })
      return item
    })
    await Promise.all(this.samples.map(item => item?.ready))
  }

  synth(track, note, duration, seed, velocity = 0.75) {
    const {sampleRate: rate} = this.ctx
    const {attack, decay, tone, tune} = track
    const id = voices.indexOf(track.voice)
    // Percussion rings out for a natural tail after key-up, but short gates
    // still tighten the hit. Pitched notes sustain until key-up.
    const release = track.voice === 'pad' ? decay * 0.68
      : track.voice === 'cello' ? decay * 0.21
      : track.voice === 'strings' ? decay * 0.42
      : track.voice === 'grand' || track.voice === 'felt' ? decay * (note > 88 ? 0.52 : 0.17)
      : Math.min(0.55, decay * 0.35)
    const gate = Math.max(1, Math.round(duration * rate))
    const length = track.voice === 'rumble' ? attack + decay : id < 7
      ? Math.min(attack + decay, duration + Math.min(0.18, decay * 0.45))
      : gate / rate + release
    const frames = Math.max(2, Math.ceil(rate * length))
    // Velocity stays continuous on the gain node. Cache sixteen shades of
    // hammer hardness, bow pressure or transient colour per acoustic patch.
    const layer = id >= 16 ? Math.round(Math.min(1, Math.max(0, velocity)) * 15) : 11
    const key = [id, note, tune, attack, decay, tone, frames, seed, layer].join(',')
    let buffer = this.cache.get(key)
    if (buffer) {
      this.cache.delete(key)
    } else {
      const hz = 440 * 2 ** ((note + tune - 69) / 12)
      buffer = this.ctx.createBuffer(1, frames, rate)
      writeChannel(this.wasm, buffer, 0, (ptr, n) => {
        this.wasm.db_instrument(ptr, n, id, hz, rate, attack, decay, tone, gate / rate, seed, layer / 15)
      })
      this.frames += frames
    }
    this.cache.set(key, buffer)
    // 24 MiB plus references retained by the audio device for active notes.
    while (this.frames > 6 * 1024 * 1024) {
      const oldest = this.cache.keys().next().value
      this.frames -= this.cache.get(oldest).length
      this.cache.delete(oldest)
    }
    return buffer
  }

  playSample(source, volume, track, event, note, time) {
    const item = this.samples[event.track]
    const sample = track.sample
    if (!item?.buffer || !sample || item.data !== sample.data) return 0
    source.buffer = sample.reverse ? (item.reversed ??= reverse(this.ctx, item.buffer)) : item.buffer
    const region = sampleRegion(sample, event.slice, source.buffer.duration)
    const rate = 2 ** ((note + track.tune - sample.root) / 12)
    source.playbackRate.value = rate
    const seconds = Math.min(event.duration, region.length / rate)
    if (seconds * this.ctx.sampleRate < 2) return 0
    const attack = Math.min(seconds * 0.8, Math.max(0.0015, track.attack))
    const end = Math.max(attack, seconds - Math.min(0.032, seconds * 0.2))
    // Keep the transient and soften cuts at arbitrary slice boundaries.
    const gain = volume.gain.value
    volume.gain.setValueAtTime(0, time)
    volume.gain.linearRampToValueAtTime(gain, time + attack)
    const sustain = gain * 0.5
    const slope = track.decay * 0.5
    volume.gain.setTargetAtTime(sustain, time + attack, slope)
    volume.gain.setValueAtTime(sustain * (1 + Math.exp((attack - end) / slope)), time + end)
    volume.gain.linearRampToValueAtTime(0, time + seconds)
    source.start(time, region.offset)
    source.stop(time + seconds)
    return seconds
  }
}
