// Interleave in chunks so the renderer never needs a second song-sized
// ArrayBuffer in addition to the browser's float audio and final WAV Blob.
export function wav(buffer, bits = 16) {
  if (bits !== 16 && bits !== 24) throw new Error('Choose 16-bit or 24-bit PCM.')
  const {sampleRate, length, numberOfChannels} = buffer
  const channels = Array.from({length: numberOfChannels}, (_, i) => buffer.getChannelData(i))
  const frameBytes = numberOfChannels * bits / 8
  const size = length * frameBytes
  if (size + 36 > 0xffffffff) throw new Error('This recording exceeds the WAV size limit.')
  const header = new DataView(new ArrayBuffer(44))
  const write = (at, text) => {
    for (let i = 0; i < text.length; i++) header.setUint8(at + i, text.charCodeAt(i))
  }
  write(0, 'RIFF')
  header.setUint32(4, size + 36, true)
  write(8, 'WAVEfmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, numberOfChannels, true)
  header.setUint32(24, sampleRate, true)
  header.setUint32(28, sampleRate * frameBytes, true)
  header.setUint16(32, frameBytes, true)
  header.setUint16(34, bits, true)
  write(36, 'data')
  header.setUint32(40, size, true)
  const chunks = [header]
  const scale = 2 ** (bits - 1)
  const block = 131072
  for (let start = 0; start < length; start += block) {
    const end = Math.min(length, start + block)
    const out = new Uint8Array((end - start) * frameBytes)
    let pos = 0
    for (let i = start; i < end; i++) {
      for (let c = 0; c < channels.length; c++) {
        const n = Math.min(scale - 1, Math.max(-scale, Math.round(channels[c][i] * scale)))
        out[pos++] = n
        out[pos++] = n >> 8
        if (bits === 24) out[pos++] = n >> 16
      }
    }
    chunks.push(new Blob([out]))
  }
  return new Blob(chunks, {type: 'audio/wav'})
}
