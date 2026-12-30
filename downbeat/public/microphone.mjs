import {Recorder} from './audio/recorder.mjs'

// The microphone is only opened by the explicit Record button. There is no
// monitoring path back to the speakers. Both cancel and stop release input.
export class Microphone {
  async start(context, onLimit, onError) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone input requires a supported browser on localhost or HTTPS.')
    if (this.recorder || this.opening) throw new Error('A recording is already in progress.')
    const request = this.opening = {}
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}, video:false,
      })
      const release = ()=>stream.getTracks().forEach(track=>track.stop())
      if (request!==this.opening) {
        release()
        return
      }
      this.release=release
      const input=context.createMediaStreamSource(stream)
      // PCM16 stereo with space for the RIFF header and base64 padding.
      this.limit=Math.min(20,Math.floor(4.4*1024*1024/(context.sampleRate*4)))
      const recorder=new Recorder(context,input,release,{seconds:this.limit,onLimit,onError})
      this.recorder=recorder
      await recorder.start()
    } catch (error) {
      if (request===this.opening) {
        this.cancel()
        throw error
      }
    } finally {
      if (request===this.opening) this.opening=null
    }
  }

  cancel() {
    this.opening=null
    this.recorder?.cancel()
    this.release?.()
    this.release=this.recorder=null
  }

  async stop() {
    if (!this.recorder) return
    const recorder=this.recorder
    this.recorder=null
    try {
      const blob=await recorder.stop()
      return new File([blob],'Take '+new Date().toISOString().slice(11,19).replaceAll(':','-')+'.wav',{type:'audio/wav'})
    } finally {
      this.release?.()
      this.release=null
    }
  }
}
