import {wavParts} from './wav.mjs'

const installed = new WeakMap()

async function install(ctx) {
  if (!ctx.audioWorklet) throw new Error('Live recording needs AudioWorklet on localhost or HTTPS.')
  if (!installed.has(ctx)) {
    const task = ctx.audioWorklet.addModule(new URL('./capture.mjs', import.meta.url))
    installed.set(ctx, task)
    task.catch(() => installed.delete(ctx))
  }
  await installed.get(ctx)
}

export class Recorder {
  constructor(ctx, source, onClose, {bits = 16, seconds = 600, onLimit, onError} = {}) {
    if (bits !== 16 && bits !== 24) throw new Error('Choose 16-bit or 24-bit PCM.')
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Invalid recording length.')
    this.onClose = onClose
    this.ctx = ctx
    this.source = source
    this.bits = bits
    this.frames = Math.min(32000000, Math.ceil(Math.min(600, seconds) * ctx.sampleRate))
    this.onLimit = onLimit
    this.onError = onError
    this.active = true
    this.chunks = []
    this.length = 0
  }

  async start() {
    try {
      await install(this.ctx)
      if (!this.active) throw new Error('Recording cancelled.')
      const node = new AudioWorkletNode(this.ctx, 'downbeat-capture', {
        channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [1],
        processorOptions: {bits:this.bits, frames:this.frames},
      })
      this.node = node
      node.onprocessorerror = () => this.fail(new Error('The recording processor stopped.'))
      node.port.onmessage = ({data}) => {
        if (data instanceof Uint8Array) {
          this.chunks.push(new Blob([data]))
          return
        }
        this.length = data.frames
        this.result = wavParts(this.chunks, data.frames, 2, this.ctx.sampleRate, this.bits)
        this.cleanup()
        this.resolve?.(this.result)
        if (data.limit && !this.finishing) this.onLimit?.(this)
      }
      this.started = this.ctx.currentTime
      this.source.connect(node)
      this.connected = true
      node.connect(this.ctx.destination)
      return this
    } catch (error) {
      this.cleanup()
      throw error
    }
  }

  get elapsed() {
    if (!this.active) return this.length / this.ctx.sampleRate
    return this.started === undefined ? 0 : this.ctx.currentTime - this.started
  }

  stop() {
    if (this.result) return Promise.resolve(this.result)
    if (!this.active) return Promise.reject(new Error('No recording is active.'))
    return this.finishing ??= new Promise((resolve, reject) => {
      this.resolve = resolve
      this.reject = reject
      this.node.port.postMessage('stop')
    })
  }

  cancel() {
    if (!this.active) return
    this.node?.port.postMessage('cancel')
    this.cleanup()
    this.reject?.(new Error('Recording cancelled.'))
  }

  fail(error) {
    this.cleanup()
    if (this.reject) this.reject(error)
    else this.onError?.(error)
  }

  cleanup() {
    if (!this.active) return
    this.active = false
    this.onClose()
    this.chunks.length = 0
    if (!this.node) return
    if (this.connected) this.source.disconnect(this.node)
    this.node.disconnect()
    this.node.port.close()
    this.node = null
  }
}
