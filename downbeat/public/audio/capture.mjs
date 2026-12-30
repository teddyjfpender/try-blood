import {encodePcm} from './wav.mjs'

// Stereo tap after the master output. Transfer ownership once per block
// instead of cloning audio back to the interface on every render quantum.
class Capture extends AudioWorkletProcessor {
  constructor({processorOptions}) {
    super()
    this.bits = processorOptions.bits
    this.limit = processorOptions.frames
    this.total = 0
    this.offset = 0
    this.mono = [null, null]
    this.block = new Uint8Array(16384 * 2 * this.bits / 8)
    this.port.onmessage = ({data}) => {
      if (data === 'stop') {
        if (this.total) this.finish(false)
        else this.endRequested = true
      }
      if (data === 'cancel') this.done = true
    }
  }

  send() {
    const bytes = this.block.subarray(0, this.offset)
    this.port.postMessage(bytes, [bytes.buffer])
    this.offset = 0
  }

  finish(limit) {
    if (this.done) return
    if (this.offset) this.send()
    this.port.postMessage({frames:this.total, limit})
    this.done = true
  }

  process(inputs, outputs) {
    if (this.done) return false
    let input = inputs[0]
    if (input.length === 1) {
      this.mono[0] = this.mono[1] = input[0]
      input = this.mono
    }
    // Even a disconnected input takes up time in a performance. Blank
    // buffers are already zero-filled. The monitor output stays silent.
    let remaining = Math.min(outputs[0][0].length, this.limit - this.total)
    let start = 0
    while (remaining > 0) {
      const bytes = this.bits / 4
      const count = Math.min(remaining, (this.block.length - this.offset) / bytes)
      if (input.length === 2) {
        this.offset = encodePcm(input, start, start + count, this.bits, this.block, this.offset)
      } else {
        this.offset += count * bytes
      }
      start += count
      this.total += count
      remaining -= count
      if (this.offset === this.block.length) {
        const size = this.block.length
        this.send()
        this.block = new Uint8Array(size)
      }
    }
    if (this.endRequested) this.finish(false)
    else if (this.total >= this.limit) this.finish(true)
    return !this.done
  }
}

registerProcessor('downbeat-capture', Capture)
