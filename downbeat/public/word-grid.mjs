import {clip,step} from './model.mjs'
import {Audition} from './audition.mjs'
import {button as b,select,icon,pad,clamp} from './ui.mjs'

// Sixteen decisions, each occupying a sixteenth, eighth or quarter. A rest
// leaves room for the previous word. The next attack gates the previous one.
export function wordClip(cells,root,span) {
  if (![1,2,4].includes(span) || cells.length!==16) throw new Error('Choose a 16-pad rhythm.')
  const result=clip(span*16)
  let next=cells.length
  for (let i=cells.length-1;i>=0;i--) {
    const cell=cells[i]
    if (cell===null) continue
    const {slice,shift}=cell
    if (!Number.isInteger(slice)||slice<0||slice>15||!Number.isInteger(shift)||Math.abs(shift)>12)
      throw new Error('Select a pad and a pitch from the keyboard.')
    const pitch=root+shift
    if (pitch<0||pitch>127) throw new Error('Choose a pitch within MIDI range.')
    result.steps[span*i]=step(pitch,{gate:(next-i)*span,slice,velocity:i%4===0?.98:.86})
    next=i
  }
  return result
}

export class WordGrid {
  constructor(slicer,project,scene,lane,studio,report) {
    this.slicer=slicer
    this.project=project
    this.scene=scene
    this.lane=lane
    this.audition=new Audition(studio,report)
    this.cells=Array(16).fill(null)
    this.index=0
    this.enabled=false
    this.span=2
  }
  markup() {
    const offsets=Array.from({length:25},(_,i)=>[i-12,(i>12?'+':'')+(i-12)+' st'])
    return `<div class="word-grid" hidden>
      <div class="row"><strong>Vocal phrase</strong>
        ${select('division','Pad spacing',[[1,'1 bar · 1/16'],[2,'2 bars · 1/8'],[4,'4 bars · 1/4']],this.span)}
        ${select('pitchCut','Pitch for next pad',offsets,0)}
        ${b('skipWord','Leave the next slot empty','Rest','solid')}
        ${b('clearWords','Clear draft phrase','Clear','solid')}
        <div class="spacer"></div>
        ${b('soloWords','Loop the draft vocal',icon('play',12)+'Solo','solid')}
        ${b('mixWords','Loop draft with the other parts',icon('play',12)+'With scene','solid')}
      </div>
      <div class="word-line"></div>
      <p>Tap a pad above to write it. Select a slot here to replace it. A rest lets the previous word ring. Applying replaces the selected clip.</p>
    </div>`
  }
  draw() {
    const panel=document.querySelector('.word-grid')
    panel.hidden=!this.enabled
    const toggle=document.querySelector('[data-do=writeWords]')
    toggle.classList.toggle('lit',this.enabled)
    toggle.setAttribute('aria-pressed',this.enabled)
    const print=document.querySelector('#printCuts')
    print.disabled=this.enabled
    if (this.enabled) print.checked=false
    print.closest('label').hidden=this.enabled
    const apply=document.querySelector('[data-do=saveCuts]')
    apply.textContent=this.enabled?'Replace clip':'Apply cuts'
    apply.setAttribute('aria-label',apply.textContent)
    apply.title=apply.textContent
    apply.disabled=this.enabled&&!this.cells.some(Boolean)
    panel.querySelector('.word-line').innerHTML=this.cells.map((part,i)=>
      b('wordAt:'+i,'Choose slot '+(i+1),
        part?pad(part.slice+1)+'<small>'+(part.shift>0?'+':'')+part.shift+'</small>':'·',
        (part?'filled ':'')+(this.index===i?'cursor':''))).join('')
    for(const btn of panel.querySelectorAll('[data-do=soloWords],[data-do=mixWords]')) btn.disabled=!this.cells.some(Boolean)
  }
  print() {
    if (!this.cells.some(Boolean)) throw new Error('Tap a pad to begin a vocal phrase.')
    return wordClip(this.cells,this.slicer.v.sample.root,this.span)
  }
  enter(slice) {
    this.audition.stop()
    const shift=this.enabled ? +document.querySelector('[data-change=pitchCut]').value : 0
    if (this.enabled) {
      this.cells[this.index]=slice===null ? null:{slice,shift}
      this.index=(this.index+1)%16
      this.draw()
    }
    if (slice!==null) this.slicer.listen(slice,shift)
  }
  act(key,i) {
    const s=this.slicer
    if (key==='mixWords'||key==='soloWords') {
      s.stopSource()
      const btn=document.querySelector('[data-do='+key+']')
      const voice={...s.v,voice:'sample',sample:{...s.v.sample,cuts:s.cuts.slice()}}
      return this.audition.toggle(btn,this.project,this.scene,this.lane,this.print(),key==='soloWords',voice,this.span)
    }
    this.audition.stop()
    if (key==='skipWord') return this.enter(null)
    if (key==='writeWords') this.enabled=!this.enabled
    if (key==='wordAt') this.index=clamp(i,0,15)
    if (key==='clearWords') { this.cells.fill(null); this.index=0 }
    this.draw()
  }
}
