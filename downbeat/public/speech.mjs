// Bind the existing peak/attack contour to the Blood speech slicer.
// Markers are always relative to the trimmed, forward-playing region.
export function detectSpeech(wasm, wave, seconds) {
  if (wave.length > 8192 || wave.length % 2) throw new Error('Expected up to 4,096 peak/attack pairs.')
  const scratch = wave.length + 2
  const bytes = scratch * 8 + (wave.length + 15) * 4
  const ptr = wasm.blood_alloc(bytes, 16) >>> 0
  if (!ptr) throw new Error('Insufficient memory to find speech boundaries.')
  try {
    const input = ptr + scratch * 8
    const output = input + wave.length * 4
    new Float32Array(wasm.memory.buffer, input, wave.length).set(wave)
    wasm.db_speech(input, wave.length, ptr, scratch, output, 15, seconds)
    return Array.from(new Float32Array(wasm.memory.buffer, output, 15))
  } finally {
    wasm.blood_free(ptr, bytes)
  }
}
