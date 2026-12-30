import {phrase, phraseDefaults, styles} from './phrase.mjs'
import {scaleNote, pitchName, eventsAt, duration, songClock} from './sequence.mjs'
import {button, select, icon, count, esc, clamp} from './ui.mjs'
import {miniature} from './views.mjs'

const labels = ['Chords','Arpeggio','Bass','Drums']
const fields = [
  ['hits','Hits per bar',1,16],['rotation','Rotate',-15,15],['octave','Octave',1,5],
  ['size','Voices',2,5],['inversion','Inversion',0,4],['variation','Variation',0,99],
]

// The writer is a draft until Apply. Audition on the same instruments, using
// the exact gates and swing, with no writes to the project or undo stack.
export class Writer {
  constructor(project, lane, scene, transport, modal) {
    this.project=project
    this.lane=lane
    this.scene=scene
    this.transport=transport
    this.modal=modal
    const v=project.tracks[lane]
    const style=['bass','acid','sub'].includes(v.voice)?'bass':
      ['keys','pad','grand','felt','stack','strings'].includes(v.voice)?'chords':
      ['lead','bell','pluck','cello','vowel'].includes(v.voice)?'arp':'drums'
    this.spec={...phraseDefaults, style, degrees:phraseDefaults.degrees.slice(),
      hits:{bass:5,arp:8,chords:1,drums:4}[style],
      octave:style==='bass' || v.voice==='cello'?2:style==='arp'?4:3}
    // Anchor the draft to its cue, even if playback advances while the
    // writer is open. A short section holds its final tempo for the rest
    // of the four-bar draft instead of borrowing the next scene's tempo.
    const current=transport.visible?.section
    const index=project.arrangement[current]?.scene===scene ? current :
      project.arrangement.findIndex(part=>part.scene===scene)
    const part=project.arrangement[index]
    this.origin=0
    this.tempoLabel='Scene tempo · '+project.bpm+' BPM'
    if (transport.mode==='song' && part) {
      this.origin=songClock(project).parts[index].start
      if (part.tempo) {
        this.clock=songClock({...project,arrangement:[part]})
        this.tempoLabel='Section '+(index+1)+' · '+part.tempo.join(' → ')+' BPM'
      }
    }
  }

  open(dialog) {
    const p=this.project
    const options=Array.from({length:15},(_,i)=>{
      const degree=i-7
      return [degree,pitchName(scaleNote(p,degree,3))]
    })
    const track=p.tracks[this.lane]
    dialog('Write four bars',`
      <div class="row"><strong>${esc(track.name)} / ${esc(p.scenes[this.scene].name)}</strong>
        <div class="spacer"></div>${select('phraseStyle','Phrase style',styles.map((s,i)=>[s,labels[i]]),this.spec.style)}</div>
      <div class="score-preview" id="draft-preview"></div>
      <div class="roots">${count(4,i=>`<label>Bar ${i+1}${select('degree'+i,'Root for bar '+(i+1),options,this.spec.degrees[i])}</label>`)}</div>
      <div class="grid writer-controls">${fields.map(([key,label,min,max])=>
        `<label class="field">${label}<input type="number" data-write="${key}" min="${min}" max="${max}" value="${this.spec[key]}"></label>`).join('')}</div>
      <div class="row"><label class="spread"><input type="checkbox" data-write="spread"> Open voicing</label><div class="spacer"></div>
        ${button('varyPhrase','Next variation',icon('random')+'Vary','solid')}</div>
      <p>${this.tempoLabel}. The four roots follow the project scale. Applying replaces just this clip with editable notes.</p>
      <div class="row">${button('previewPhrase','Audition phrase',icon('play')+'Audition','solid')}<div class="spacer"></div>
      ${button('acceptPhrase','Write clip','Write clip','primary')}</div>`)
    this.render()
  }

  change(input) {
    if (input.dataset.change==='phraseStyle') this.spec.style=input.value
    else if (input.dataset.change?.startsWith('degree')) this.spec.degrees[+input.dataset.change.at(-1)]=+input.value
    else if (input.dataset.write) {
      this.spec[input.dataset.write]=input.type==='checkbox'?input.checked:Math.round(clamp(+input.value,+input.min,+input.max))
    } else return
    this.render()
  }

  vary() {
    this.spec.variation=(this.spec.variation+1)%100
    this.modal.querySelector('[data-write="variation"]').value=this.spec.variation
    this.render()
  }

  render() {
    this.stop()
    const drum=this.spec.style==='drums'
    this.clip=phrase(this.project,this.lane,this.spec)
    this.modal.querySelector('#draft-preview').innerHTML=count(4,i=>
      miniature({length:16,steps:this.clip.steps.slice(i*16,i*16+16)},drum))
    for (const input of this.modal.querySelectorAll('input,select')) {
      input.disabled=drum && !['hits','rotation','variation'].includes(input.dataset.write) &&
        input.dataset.change!=='phraseStyle'
    }
  }

  stop() {
    clearInterval(this.timer)
    this.token=null
    for (const cancel of this.releases||[]) cancel?.()
    this.releases=[]
    const button=this.modal.querySelector('[data-do="previewPhrase"]')
    if (button) button.innerHTML=icon('play')+'Audition'
  }

  async preview() {
    if (this.token) return this.stop()
    const token=this.token={}
    const engine=await this.transport.enable()
    if (this.token!==token) return
    const ctx=this.transport.context
    const p=this.project
    const scene=p.scenes[this.scene]
    const clips=scene.clips.slice()
    clips[this.lane]=this.clip
    const draft={...p, scenes:p.scenes.slice()}
    draft.scenes[this.scene]={...scene,clips}
    const start=ctx.currentTime+.08
    const unit=duration(p)
    const time=this.clock?.time ?? (i=>i*unit)
    const horizon=.1+.45*(this.clock?15/this.clock.slowest:unit)
    const preview=this.modal.querySelector('[data-do="previewPhrase"]')
    preview.innerHTML=icon('stop')+'Stop'
    let tick=0
    const play=()=>{
      while (tick<64 && start+time(tick)<ctx.currentTime+horizon) {
        eventsAt(draft,this.origin+tick,this.lane,this.scene,tick,event=>{
          event.time=start+Math.max(0,time(tick)+event.time)
          this.releases.push(engine.play(event))
        },this.clock,tick)
        tick++
      }
      if (ctx.currentTime>=start+time(64)) this.stop()
    }
    play()
    this.timer=setInterval(play,25)
  }
}
