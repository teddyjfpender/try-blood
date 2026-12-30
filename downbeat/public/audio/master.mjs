// A stereo meter for the offline export. The ABI in dsp/master.blood
// stores 40 history values and one energy measurement per 100 ms hop.
// Keep two 64k scratch channels instead of copying the entire song to Wasm.
const chunk = 65536
const db = x => x > 0 ? 20 * Math.log10(x) : null
const lufs = x => x <= -120 ? null : x

export async function measureMaster(wasm, buffer, target = null) {
  if (target !== null && (!Number.isFinite(target) || target < -30 || target > -6)) {
    throw new Error('Choose a loudness target between −30 and −6 LUFS, or preserve the mix.')
  }
  const { sampleRate: rate, length, numberOfChannels } = buffer
  if (numberOfChannels !== 2 || !Number.isInteger(rate) || rate < 8000 || rate > 192000 ||
      !Number.isSafeInteger(length) || length < 1 || length > 50000000) {
    throw new Error('Expected a stereo export between 8 and 192 kHz.')
  }
  const entries = 40 + Math.floor(length / Math.floor(rate / 10))
  const bytes = entries * 8 + chunk * 8
  const ptr = wasm.blood_alloc(bytes, 16) >>> 0
  if (!ptr) throw new Error('Not enough memory for the master meter.')
  try {
    const left = ptr + 8 * entries
    const right = left + chunk * 4
    new Float64Array(wasm.memory.buffer, ptr, entries).fill(0)
    let yielded = performance.now()
    for (let offset = 0; offset < length; offset += chunk) {
      const n = Math.min(chunk, length - offset)
      // Rebind after every yield. Another audio operation may have grown memory.
      buffer.copyFromChannel(new Float32Array(wasm.memory.buffer, left, n), 0, offset)
      buffer.copyFromChannel(new Float32Array(wasm.memory.buffer, right, n), 1, offset)
      if (!wasm.db_meter(ptr, entries, left, n, right, n, rate, +(offset + n === length))) {
        throw new Error('Could not measure this export. Check for non-finite samples.')
      }
      if (performance.now() - yielded > 24) {
        await new Promise(resolve => setTimeout(resolve, 0))
        yielded = performance.now()
      }
    }
    if (!wasm.db_master(ptr, entries, target ?? 0)) throw new Error('Could not measure the master.')
    const values = new Float64Array(wasm.memory.buffer, ptr, 11)
    const gain = values[9]
    return {
      gain,
      report: {
        target, inputLufs: lufs(values[6]), lufs: lufs(values[7]),
        truePeakDb: db(values[3] * gain), samplePeakDb: db(values[4] * gain),
        gainDb: values[8], limited: Boolean(values[10]),
      },
    }
  } finally {
    wasm.blood_free(ptr, bytes)
  }
}
