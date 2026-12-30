import {voices} from './model.mjs'
import {colors,format,pad} from './ui.mjs'
import {totalBars, tempoAt} from './sequence.mjs'
import {timecode} from './views.mjs'

export const $ = selector=>document.querySelector(selector)
export const $$ = selector=>document.querySelectorAll(selector)
export function showControl(input) {
  const label=input.closest('.control')
  const key=input.dataset.field.split('.')[1]
  const value=Number(input.value)
  const fraction=(value-input.min)/(input.max-input.min)
  label.style.setProperty('--p',fraction*100+'%')
  label.style.setProperty('--angle',(fraction*270-135)+'deg')
  label.querySelector('output').textContent = format(key,value)
  label.title = label.querySelector('span').textContent+' · '+format(key,value)+' · Double click to reset'
}

export class Display {
  constructor(blood,t,u,read) {
    Object.assign(this,{blood,t,u,read})
    this.samples = new Float32Array(8192)
    this.levels = new Map()
    this.draw = this.draw.bind(this)
  }

  refresh() {
    this.pads = [...$$('[data-pad]')]
    this.scenes = [...$$('[data-scene]')]
    this.meters = [...$$('[data-meter]')]
    this.parts = [...$$('[data-section]')]
    this.cells = [...$$('[data-cell]')]
    this.clock = $('.counter')
    this.spectrum = $('#spectrum')
    this.frame = null
    this.wave()
    for (const input of $$('[data-field]')) showControl(input)
    this.draw()
  }

  // Show real sample peaks, or ask Blood for a preview of the selected synth.
  wave() {
    const canvas=$('#wave')
    if (!canvas) return
    const {lane} = this.u
    const p = this.read()
    const v = p.tracks[lane]
    const ctx = canvas.getContext('2d')
    const {width:w,height:h}=canvas
    ctx.clearRect(0,0,w,h)
    const sampled = v.voice==='sample'
    let data
    if (sampled) {
      data=this.t.engine?.sampleBuffer(lane)?.getChannelData(0)
      if (!data) return
    } else {
      const n=12000, rate=24000, ptr=this.blood.blood_alloc(n*4,16)>>>0
      if (!ptr) return
      const hz = 440*2**((v.note+v.tune-69)/12)
      try {
        this.blood.db_voice(ptr,n,voices.indexOf(v.voice),hz,rate,v.attack,v.decay,v.tone,.28,p.seed)
        data = new Float32Array(this.blood.memory.buffer,ptr,n).slice()
      } finally {
        this.blood.blood_free(ptr,n*4)
      }
    }
    const mid = h*.56
    ctx.strokeStyle = colors[lane]
    ctx.fillStyle = colors[lane]
    ctx.lineWidth = 2.3
    ctx.beginPath()
    let peak=.001
    const env=[]
    const stride = Math.max(1,Math.floor(data.length/(w*12)))
    for (let x=0;x<w;x+=2) {
      let high=0,low=0
      for (let j=Math.floor(x/w*data.length); j<Math.min(data.length,(x+2)/w*data.length); j+=stride) {
        high = Math.max(high,data[j]); low = Math.min(low,data[j])
      }
      peak=Math.max(peak,high,-low)
      env.push([x,high,low])
    }
    for (const [x,high,low] of env) {
      const y1=mid-high/peak*h*.38, y2=mid-low/peak*h*.38
      ctx.moveTo(x,y1)
      ctx.lineTo(x,Math.max(y1+1.1,y2))
    }
    ctx.stroke()
    if (sampled && v.sample) {
      const {start,end}=v.sample
      ctx.fillStyle='#0b0c0fbb'
      ctx.fillRect(0,0,start*w,h)
      ctx.fillRect(end*w,0,w,h)
      for (let i=0;i<=16;i++) {
        ctx.fillStyle=i===0||i===16?'white':'#ffffff44'
        ctx.fillRect(w*(start+(end-start)*(v.sample.cuts?.[i-1]??i/16)),0,2,h)
      }
    }
  }

  drawSpectrum() {
    const canvas=this.spectrum
    if (!canvas) return
    const ctx=canvas.getContext('2d')
    const levels=this.t.engine.spectrum()
    ctx.clearRect(0,0,canvas.width,canvas.height)
    for (let i=0;i<levels.length;i++) {
      const x=i*canvas.width/levels.length
      const height=Math.max(2,Math.round(levels[i]*canvas.height))
      ctx.fillStyle=height>2?'#c6fb66':'#3e4148'
      ctx.fillRect(x,canvas.height-height,4.8,height)
    }
  }

  draw() {
    const {t,u}=this
    if (!this.frame || t.playing || this.u.take) {
      const f=t.advance()
      if (this.frame!==f) {
        this.frame=f
        const p=this.read()
        const {tick,slots,local}=f
        this.clock.innerHTML = String(1+Math.floor(tick/16)).padStart(3,'0')+'<span>.</span>'+
          (1+Math.floor(tick%16/4))+'<span>.</span>'+(tick%4+1)
        const bpm = document.querySelector('#live-bpm')
        if (bpm) bpm.textContent = Math.round(tempoAt(p,tick))+' BPM'
        const cursor = document.querySelector('#note-head')
        if (cursor) {
          cursor.hidden = !t.playing || slots[u.lane]!==u.scene
          cursor.style.left = (local[u.lane]%p.scenes[u.scene].clips[u.lane].length)*100/p.scenes[u.scene].clips[u.lane].length+'%'
        }
        this.pads.forEach((pad,i)=>{
          const lane=i%8, scene=i>>3
          const active=slots[lane]===scene
          pad.classList.toggle('active',active)
          pad.classList.toggle('queued',t.pending.get(lane)?.scene===scene)
          const progress=pad.querySelector('.progress')
          progress.style.display=active && t.playing && !pad.classList.contains('empty')?'block':''
          if (active && t.playing) {
            const n=p.scenes[scene].clips[lane].length
            progress.style.width=((local[lane]%n+1)/n*100)+'%'
          }
        })
        this.scenes.forEach((row,i)=>row.classList.toggle('active',slots.every(s=>s===i)))
        const index = local[u.lane] % p.scenes[u.scene].clips[u.lane].length
        const step = t.playing && slots[u.lane]===u.scene ? index-u.page*16 : -1
        this.cells.forEach((cell,i)=>cell.classList.toggle('playing',i===step))
        for (const row of $$('.pitch')) {
          row.querySelector('.playing')?.classList.remove('playing')
          if (step>=0) row.children[step+1]?.classList.add('playing')
        }
        if (this.parts.length) {
          this.parts.forEach((x,i)=>x.classList.toggle('current',i===f.section))
          $('#songhead').style.left = tick/(totalBars(p)*16)*100+'%'
        }
      }
      if (u.take) for (const clock of $$('.elapsed,#take-time')) clock.textContent=timecode(u.take.elapsed)
    }
    const now=performance.now()
    if (t.engine && this.meters.length && (!this.drawn || now-this.drawn>=32)) {
      this.drawn=now
      this.drawSpectrum()
      for (const meter of this.meters) {
        const id=meter.dataset.meter
        const master=id==='master'
        const analyser=master?t.engine.analyser:t.engine.meters[id]
        if (!analyser) continue
        const buf=this.samples.subarray(0,analyser.fftSize)
        analyser.getFloatTimeDomainData(buf)
        let peak=0
        for (let i=0;i<buf.length;i++) peak=Math.max(peak,Math.abs(buf[i]))
        const level=Math.min(1,Math.max(this.levels.get(id)*.86 || 0,1+Math.log10(Math.max(.00001,peak))*.5))
        this.levels.set(id,level)
        meter.firstElementChild.style.transform=(master?'scaleX(':'scaleY(')+level+')'
      }
    }
    if (!this.animation) this.animation=requestAnimationFrame(()=>{
      this.animation=null
      this.draw()
    })
  }
}
