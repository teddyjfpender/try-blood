import {wav} from './wav.mjs'

// Copy the trimmed source in its forward direction. Reversal stays editable
// and the original project revision keeps the unmodified sample.
export function stretchSample(wasm, buffer, sample, seconds) {
  const {sampleRate:rate,numberOfChannels:channels}=buffer
  const start=Math.round(sample.start*buffer.length)
  const n=Math.round(sample.end*buffer.length)-start
  const m=Math.round(rate*seconds)
  if (m>2*n+1 || n>2*m+1) throw new Error('Keep pitch works between half and double the original length.')
  if (m*channels*2 > 4.4*1024*1024) throw new Error('Choose a shorter loop for this sample rate.')
  if (n < rate*.06 || m < rate*.06) throw new Error('Trim a longer region before stretching.')
  const bytes=(n+m)*channels*4
  const ptr=wasm.blood_alloc(bytes,16)>>>0
  if (!ptr) throw new Error('Not enough space to stretch this loop.')
  const dst=ptr+n*channels*4
  try {
    for (let c=0;c<channels;c++) {
      const view=new Float32Array(wasm.memory.buffer,ptr+n*c*4,n)
      buffer.copyFromChannel(view,c,start)
    }
    if (!wasm.db_stretch(ptr,n*channels,dst,m*channels,channels,rate))
      throw new Error('This region cannot be stretched. Try varispeed or a different bar count.')
    return wav({
      length:m, sampleRate:rate, numberOfChannels:channels,
      getChannelData:c=>new Float32Array(wasm.memory.buffer,dst+m*c*4,m),
    })
  } finally {
    wasm.blood_free(ptr,bytes)
  }
}

export function asSampleURL(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result.replace(/^data:[^;]*;/,'data:audio/'+(blob.type.split('/')[1]||'wav')+';'))
    reader.onerror=()=>reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export function tempoChoices(bpm) {
  if (!bpm || !Number.isFinite(bpm)) return []
  const choices=[]
  for (const factor of [1,.5,2]) {
    const candidate=Math.round(bpm*factor)
    if (candidate>=60 && candidate<=200) choices.push(candidate)
  }
  return choices
}
