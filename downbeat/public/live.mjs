import {step,voices} from './model.mjs'
import {duration, songClock} from './sequence.mjs'
import {clamp} from './ui.mjs'

// One gesture owns its own release, even if the selected track changes while
// the note is down. The model stores one gate for all pitches in a chord.
export class LiveInput {
  constructor(transport,read,edit) {
    this.t=transport
    this.read=read
    this.edit=edit
    this.held=new Map()
  }

  async start(id,lane,note,velocity=.86,slice) {
    const p=this.read()
    const t=this.t
    const voice=voices.indexOf(p.tracks[lane].voice)
    const held=id && voice>=7 && slice===undefined
    if (id) this.end(id)
    const gate=slice!==undefined?8:2
    const gesture={start:performance.now(),unit:duration(p),lane}
    if (held) this.held.set(id,gesture)
    if (t.playing && t.recording) {
      const target=t.recordingPosition(lane)
      if (target) {
        const {scene,index}=target
        if (t.mode==='song') {
          gesture.clock=songClock(p)
          gesture.tick=target.tick
        }
        this.edit(project=>{
          const steps=project.scenes[scene].clips[lane].steps
          const existing=steps[index]
          const pitches=slice===undefined && existing ? [...new Set([note,...existing.notes])].slice(0,6) : [note]
          const event=step(pitches,{gate,velocity:clamp(velocity,.01,1),...(slice===undefined?{}:{slice})})
          steps[index]=event
          gesture.recorded={event,scene,index}
        },{group:gesture})
      }
    }
    try {
      const release=await t.trigger(lane,[note],velocity,held?16:gate,slice)
      if (!held) return
      gesture.release=release
      if (this.held.get(id)!==gesture) release?.()
    } catch (error) {
      if (this.held.get(id)===gesture) this.held.delete(id)
      throw error
    }
  }

  end(id) {
    const gesture=this.held.get(id)
    if (!gesture) return
    this.held.delete(id)
    gesture.release?.()
    if (!gesture.recorded) return
    const {scene,index,event}=gesture.recorded
    // A second overdub, project switch or undo may have replaced the note.
    if (this.read().scenes[scene].clips[gesture.lane].steps[index]!==event) return
    const seconds=(performance.now()-gesture.start)/1000
    const {clock,tick}=gesture
    const units=clock ? clock.grid(clock.time(tick)+seconds)-tick : seconds/gesture.unit
    this.edit(()=>event.gate=clamp(Math.round(units*10)/10,.25,16),{group:gesture})
  }

  releaseAll() {
    for (const id of this.held.keys()) this.end(id)
  }
}

export function captureClips(project,slots) {
  return slots.map((scene,lane)=>structuredClone(project.scenes[scene].clips[lane]))
}
