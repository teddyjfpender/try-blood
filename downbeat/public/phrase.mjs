import {clip,step} from './model.mjs'
import {loadBlood,scales} from './sequence.mjs'

const blood=await loadBlood()

export const phraseDefaults=Object.freeze({
  style:'chords',degrees:Object.freeze([0,3,1,4]),octave:3,size:3,inversion:0,
  spread:false,hits:4,rotation:0,variation:0,
})
export const styles=['chords','arp','bass','drums']

// Return independent, ordinary step data. Nothing is generated at playback:
// a user can freely change single notes after accepting the phrase.
export function phrase(project,trackIndex,options={}) {
  const {style,degrees,octave,size,inversion,spread,hits,rotation,variation}={...phraseDefaults,...options}
  const index=styles.indexOf(style)
  const track=project.tracks[trackIndex]
  const bounds=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max
  if (index<0 || !track || !bounds(octave,1,5) || !bounds(size,2,5) || !bounds(inversion,0,4)
      || !bounds(hits,1,16) || !bounds(rotation,-15,15) || !bounds(variation,0,99)
      || typeof spread!=='boolean' || !Array.isArray(degrees) || degrees.length!==4
      || !degrees.every(n=>bounds(n,-7,7))) throw new Error('Invalid phrase settings')
  const result=clip(64)
  const seed=project.seed ^ (trackIndex+1)*727
  const scale=scales.indexOf(project.scale)
  for (let bar=0;bar<4;bar++) {
    const notes=Array.from({length:size},(_,v)=>
      blood.db_chord(project.root,scale,degrees[bar],octave,size,inversion,+spread,v))
    const chord=[...new Set(notes)].sort((a,b)=>a-b)
    for (let j=0;j<16;j++) {
      const tick=bar*16+j
      const voice=blood.db_phrase(seed,variation,index,size,hits,rotation,tick)
      if (voice<0) continue
      const velocity=+blood.db_accent(seed,variation,tick).toFixed(3)
      const pitch=style==='chords' ? chord.slice() : style==='drums' ? track.note : notes[voice]
      const gate=style==='chords'?Math.min(16-j,Math.floor(16/hits)*.92):
        style==='drums'?1:Math.min(style==='arp'?1.45:2.8,12/hits)
      const accent=style==='bass'||style==='arp'?{cutoff:Math.min(1,track.cutoff*(.55+velocity*.63))}:{}
      result.steps[tick]=step(pitch,{velocity,gate,...accent})
    }
  }
  return result
}
