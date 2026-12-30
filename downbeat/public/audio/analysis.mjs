function allocate(wasm, count) {
  const p = wasm.blood_alloc(count * 4, 16) >>> 0
  if (!p) throw new Error('Not enough memory to analyse the audio.')
  return p
}

// Read the existing post-master tap. FFT, Hann window and logarithmic band
// reduction all run in Blood. Only visualization smoothing runs here.
export class Spectrum {
  constructor(wasm, analyser, rate) {
    this.wasm = wasm
    this.analyser = analyser
    this.rate = rate
    this.values = new Float32Array(48)
    this.n = analyser.fftSize
    this.input = new Float32Array(this.n)
    this.count = this.n * 2 + this.values.length
    this.ptr = allocate(wasm, this.count)
  }

  read() {
    const {wasm, analyser, ptr, values, n, rate} = this
    const dest = ptr + n * 8
    analyser.getFloatTimeDomainData(this.input)
    new Float32Array(wasm.memory.buffer, ptr, n).set(this.input)
    wasm.db_spectrum(ptr, n * 2, dest, values.length, rate)
    const data = new Float32Array(wasm.memory.buffer, dest, values.length)
    for (let i = 0; i < values.length; i++) {
      values[i] += (data[i] - values[i]) * (data[i] > values[i] ? 0.72 : 0.16)
    }
    return values
  }

  dispose() {
    this.wasm.blood_free(this.ptr, this.count * 4)
  }
}

// Estimate the pulse of the selected region before pitch adjustment. The
// analysis window is bounded so long imports don't stall live playback.
export function analyseTempo(wasm, buffer, sample) {
  const rate = buffer.sampleRate
  const start = Math.floor(sample.start * buffer.length)
  const frames = Math.min(Math.ceil(sample.end * buffer.length) - start, Math.floor(rate * 24))
  if (frames < 1.2 * rate) return {bpm:null, confidence:0}
  const count = frames + 1024
  const ptr = allocate(wasm, count)
  try {
    const input = new Float32Array(wasm.memory.buffer, ptr, frames)
    input.set(buffer.getChannelData(0).subarray(start, start + frames))
    if (buffer.numberOfChannels > 1) {
      const right = buffer.getChannelData(1)
      for (let i = 0; i < frames; i++) input[i] = 0.5 * (input[i] + right[start + i])
    }
    const dest = ptr + 4 * frames
    wasm.db_tempo(ptr, frames, dest, 1024, rate)
    const [bpm, confidence] = new Float32Array(wasm.memory.buffer, dest, 2)
    return {bpm:bpm || null, confidence}
  } finally {
    wasm.blood_free(ptr, count * 4)
  }
}

// Fit by varispeed. No independent pitch correction is implied. Write the
// returned root and gate to a step at the beginning of the loop.
export function fitBars(track, buffer, bpm, bars) {
  if (!track.sample || !buffer) throw new Error('Load a sample first.')
  const {start, end, root} = track.sample
  const sampleTime = buffer.duration * (end - start)
  const seconds = 240 * bars / bpm
  const tune = 12 * Math.log2(sampleTime / seconds)
  const gate = bars * 16
  if (!Number.isInteger(gate) || gate < 1 || gate > 64) throw new Error('Choose up to four bars.')
  if (!Number.isFinite(tune) || Math.abs(tune) > 24) {
    throw new Error('That fit exceeds two octaves. Trim the selection or choose another bar count.')
  }
  return {tune, note:root, gate}
}
