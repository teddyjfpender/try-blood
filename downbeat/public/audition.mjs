import {Transport} from './transport.mjs'

// Audition an unsaved clip in isolation or over its scene. Sharing the live
// engine would put a draft into the player's mixer and history. Give the
// preview a separate clock, sample cache and finite lifetime.
export class Audition {
  constructor(studio,report) {
    this.studio=studio
    this.report=report
  }
  stop() {
    const t=this.player
    if (!t) return
    this.player=null
    this.button?.classList.remove('listening')
    this.button?.setAttribute('aria-pressed','false')
    t.stop(true)
    const dispose=()=>{
      t.engine?.dispose()
      t.context?.close().catch(()=>{})
    }
    if (this.pending) this.pending.then(dispose,dispose)
    else dispose()
  }
  toggle(button,project,scene,lane,clip,solo=false,track=project.tracks[lane],bars=null) {
    const pause=this.player && button===this.button
    this.stop()
    if (pause) return
    if (this.studio.playing || this.studio.starting) this.studio.stop()
    const tracks=project.tracks.map((other,j)=>j===lane
      ?{...track,solo,mute:false}:{...other,solo:false,mute:solo||other.mute})
    const clips=project.scenes[scene].clips.slice()
    clips[lane]=clip
    const at=this.studio.visible.section
    const part=project.arrangement[at]?.scene===scene?project.arrangement[at]:
      project.arrangement.find(v=>v.scene===scene)
    const mapped=this.studio.mode==='song'?part:null
    const length=bars??mapped?.bars??Math.ceil(Math.max(...clips.map(v=>v.length))/16)
    const draft={...project,tracks,scenes:[{name:'Preview',clips}],arrangement:[{...mapped,scene:0,bars:length}]}
    const play=new Transport(()=>draft,()=>{},error=>{
      if (this.player===play) { this.stop(); this.report(error) }
    })
    this.player=play
    this.button=button
    play.mode='song'
    play.loop=true
    button.classList.add('listening')
    button.setAttribute('aria-pressed','true')
    this.pending=play.play().catch(error=>{
      if (this.player===play) { this.stop(); this.report(error) }
    })
  }
}
