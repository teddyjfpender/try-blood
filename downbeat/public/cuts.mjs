import {WordGrid} from './word-grid.mjs'
import {button as b, clamp, esc, count, pad, icon} from './ui.mjs'

export const uniform = () => Array.from({length:15},(_,i)=>(i+1)/16)

// Max 8 MiB of planar audio plus the returned envelope, regardless of source
// duration. Decimate very long takes by keeping the largest absolute sample.
export function contour(dsp,buffer,sample) {
  const begin=Math.floor(sample.start*buffer.length)
  const len=Math.max(1,Math.ceil(sample.end*buffer.length)-begin)
  const stride=Math.ceil(len/1048576)
  const n=Math.ceil(len/stride)
  const bins=Math.max(1,Math.min(n,4096))
  const bytes=(n+bins)*8
  const ptr=dsp.blood_alloc(bytes,16)>>>0
  if (!ptr) throw new Error('Insufficient memory to analyse the sample.')
  const output=ptr+n*8
  try {
    for (let channel=0;channel<2;channel++) {
      const data=buffer.getChannelData(Math.min(channel,buffer.numberOfChannels-1))
      const dest=new Float32Array(dsp.memory.buffer,ptr+n*channel*4,n)
      if (stride===1) dest.set(data.subarray(begin,begin+len))
      else for (let i=0;i<n;i++) {
        let peak=0
        for(let j=begin+i*stride;j<Math.min(begin+len,begin+(i+1)*stride);j++) peak=Math.max(peak,Math.abs(data[j]))
        dest[i]=peak
      }
    }
    dsp.db_contour(ptr,n*2,output,bins*2,Math.max(8000,buffer.sampleRate/stride))
    return new Float32Array(dsp.memory.buffer,output,bins*2).slice()
  } finally { dsp.blood_free(ptr,bytes) }
}

// Rank the strongest attacks, back up to an adjacent low-amplitude point
// and fill any unused markers by bisecting the longest remaining interval.
export function suggestCuts(data,seconds) {
  const n=data.length/2
  const times=[0,1]
  const gap=clamp(.045/seconds,.014,.047)
  const score=i=>data[2*i+1]??0
  const peaks=[]
  for (let i=1;i<n;i++) if (score(i)>.001 && score(i)>score(i-1) && score(i)>=score(i+1)) peaks.push(i)
  peaks.sort((a,b)=>score(b)-score(a))
  for (const onset of peaks) {
    let k=onset
    for (let j=onset-1;j>=Math.max(0,onset-Math.ceil(.022*n/seconds));j--) {
      if (data[2*j]<data[2*k]) k=j
    }
    const at=k/n
    if (times.every(t=>Math.abs(t-at)>gap)) times.push(at)
    if (times.length===17) break
  }
  while (times.length<17) {
    times.sort((a,b)=>a-b)
    let longest=1
    for (let i=2;i<times.length;i++) if (times[i]-times[i-1]>times[longest]-times[longest-1]) longest=i
    times.push((times[longest]+times[longest-1])/2)
  }
  return times.sort((a,b)=>a-b).slice(1,-1)
}

export class SliceEditor {
  constructor(buffer,v,wasm,ctx) {
    this.buffer=buffer
    this.v=v
    this.ctx=ctx
    this.wave=contour(wasm,buffer,v.sample)
    this.duration=buffer.duration*(v.sample.end-v.sample.start)
    this.cuts=v.sample.cuts?.slice()??uniform()
    this.active=0
  }
  open(dialog,project,scene,lane,studio,report) {
    this.words=new WordGrid(this,project,scene,lane,studio,report)
    dialog('Slice editor',`<div class="cut-meta row"><strong>${esc(this.v.sample.name)}</strong>
      <div class="spacer"></div><small>${this.duration.toFixed(2)} SEC · 16 PADS</small></div>
      <div class="cut-paper"><canvas width="1920" height="360" id="cut-view"></canvas></div>
      <div class="cut-keys">${count(16,i=>b('testCut:'+i,'Preview slice '+(i+1),pad(i+1)))}</div>
      <div class="row cut-controls">
        ${b('fullCut','Listen to the whole trimmed phrase',icon('play',12)+'Full phrase','solid')}
        ${b('speechCuts','Use pauses and quiet boundaries for speech',icon('wave',13)+'Find pauses','solid')}
        ${b('detectCuts','Place markers near attacks',icon('wave')+'Find attacks','solid')}
        ${b('equalCuts','Reset to equal slices','Equal cuts','solid')}
        ${b('writeWords','Build a phrase from pads',icon('steps',14)+'Write phrase','solid')}
        <div class="spacer"></div><span id="slice-time"></span></div>
      ${this.words.markup()}
      <p>Drag any divider. Tap a segment to hear its dry audio. Arrow keys move the selected divider 1 ms. Hold Shift for 10 ms. Cuts apply to every clip on this track.</p>
      <div class="row"><label class="spread"><input type="checkbox" id="printCuts"> Write pads 1–16 to this clip</label><div class="spacer"></div>
      ${b('saveCuts','Save slice markers','Apply cuts','primary')}</div>`)
    this.canvas=document.querySelector('#cut-view')
    this.sheet=this.canvas.parentNode
    this.sheet.insertAdjacentHTML('beforeend',count(15,i=>`<button type="button" class="knife" role="slider" aria-label="Cut ${i+1}" aria-orientation="horizontal" data-cut="${i}"><i></i></button>`))
    const at=e=>{
      const box=this.sheet.getBoundingClientRect()
      return clamp((e.clientX-box.left)/box.width,0,1)
    }
    this.sheet.onpointerdown=e=>{
      const knife=e.target.closest('[data-cut]')
      if (!knife) return this.words.enter(this.cuts.filter(t=>t<=at(e)).length)
      const i=+knife.dataset.cut
      knife.setPointerCapture(e.pointerId)
      knife.onpointermove=ev=>this.move(i,at(ev))
      knife.onlostpointercapture=()=>{knife.onpointermove=null}
    }
    this.sheet.onkeydown=e=>{
      if (!e.key.startsWith('Arrow')) return
      e.preventDefault()
      const i=+e.target.dataset.cut
      this.move(i,this.cuts[i]+(e.shiftKey?.01:.001)*(e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:1)/this.duration)
    }
    this.draw()
  }
  move(i,x) {
    this.stop()
    this.cuts[i]=clamp(x,(this.cuts[i-1]??0)+.0002,(this.cuts[i+1]??1)-.0002)
    this.active=i+1
    this.draw()
  }
  stop() {
    this.words?.audition.stop()
    this.stopSource()
  }
  stopSource() {
    this.source?.stop()
    this.source=null
  }
  listen(i,shift=0) {
    this.stop()
    this.active=i
    this.draw()
    const {ctx,buffer}=this
    const {start,reverse}=this.v.sample
    const offset=start*buffer.duration+(i===null?0:(this.cuts[i-1]??0))*this.duration
    const len=i===null?this.duration:((this.cuts[i]??1)-(this.cuts[i-1]??0))*this.duration
    const src=this.source=ctx.createBufferSource()
    if (reverse) {
      const frames=Math.max(1,Math.round(len*buffer.sampleRate))
      const at=Math.floor(offset*buffer.sampleRate)
      src.buffer=ctx.createBuffer(buffer.numberOfChannels,frames,buffer.sampleRate)
      for(let c=0;c<buffer.numberOfChannels;c++) src.buffer.copyToChannel(buffer.getChannelData(c).slice(at,at+frames).reverse(),c)
    } else src.buffer=buffer
    const amp=ctx.createGain(), now=ctx.currentTime
    const ratio=2**(shift/12)
    src.playbackRate.value=ratio
    const seconds=len/ratio
    amp.gain.setValueAtTime(0,now)
    amp.gain.linearRampToValueAtTime(.72,now+Math.min(.002,seconds*.2))
    amp.gain.setValueAtTime(.72,now+seconds*.72)
    amp.gain.linearRampToValueAtTime(0,now+seconds)
    src.connect(amp).connect(ctx.destination)
    src.start(now,reverse?0:offset)
    src.stop(now+seconds)
  }
  draw() {
    const {canvas,wave,active,cuts}=this, ctx=canvas.getContext('2d')
    const {width:w,height:h}=canvas, n=wave.length/2
    const left=active===null?0:cuts[active-1]??0, right=active===null?1:cuts[active]??1
    const color=getComputedStyle(this.sheet).getPropertyValue('--c').trim()
    ctx.clearRect(0,0,w,h)
    ctx.fillStyle=color+'32'
    ctx.fillRect(left*w,0,(right-left)*w,h)
    let peak=.01
    for(let i=0;i<n;i++) peak=Math.max(peak,wave[2*i])
    for(let x=0;x<w;x+=3) {
      let v=0
      for(let i=Math.floor(n*x/w);i<Math.ceil(n*(x+3)/w);i++) v=Math.max(v,wave[i*2]||0)
      ctx.fillStyle=x/w>=left&&x/w<right?'white':color
      ctx.fillRect(x,h*.52-v/peak*h*.39,2,Math.max(2,v/peak*h*.78))
    }
    this.sheet.querySelectorAll('.knife').forEach((el,i)=>{
      el.style.left=cuts[i]*100+'%'
      for(const [k,f] of [['min',cuts[i-1]??0],['now',cuts[i]],['max',cuts[i+1]??1]]) el.setAttribute('aria-value'+k,Math.round(f*this.duration*1000))
      el.setAttribute('aria-valuetext',Math.round(cuts[i]*this.duration*1000)+' ms')
    })
    document.querySelectorAll('.cut-keys button').forEach((el,i)=>el.classList.toggle('selected',i===active))
    document.querySelector('#slice-time').textContent=(active===null?'Full phrase':'Pad '+pad(active+1))+' · '+Math.round((right-left)*this.duration*1000)+' ms'
  }
}
