// A clip owns note onsets. Pitches at the same onset share dynamics, gate
// and articulation, including after a drag or a harmony transformation.
import {loadBlood, pitchName, pitchNames, scaleNote} from './sequence.mjs'
import {step} from './model.mjs'
import {button as b, tool, icon, select, colors, count, clamp, pad, control} from './ui.mjs'

const dsp = await loadBlood()
const bits = notes => notes.reduce((m,n)=>m | 1 << (n % 12),0)
export const scaleMask = p => bits(Array.from({length:12},(_,i)=>scaleNote(p,i,3)))
const allowed = (n,mask) => Boolean(mask & 1 << n%12)
export const projectPitch = (note,p,snap) => dsp.db_interval(note,0,-1,snap?scaleMask(p):0)
const unpack = x => Array.from({length:4},(_,i)=>(x >> i*7)&127)
const chordTypes = [
  ['maj7',[0,4,7,11]],['m7',[0,3,7,10]],['7',[0,4,7,10]],['ø7',[0,3,6,10]],
  ['dim7',[0,3,6,9]],['add9',[0,2,4,7]],['6',[0,4,7,9]],['m6',[0,3,7,9]],
  ['',[0,4,7]],['m',[0,3,7]],['dim',[0,3,6]],['aug',[0,4,8]],
  ['sus4',[0,5,7]],['sus2',[0,2,7]],['5',[0,7]]
]
export function describe(notes) {
  const ordered = [...notes].sort((a,b)=>a-b)
  const bass = ordered[0] % 12
  if (notes.length<2) return notes.length===1?pitchName(notes[0]):'Rest'
  for (const root of ordered) {
    const mask = bits(ordered.map(n=>(n-root+132)%12))
    const quality = chordTypes.find(([,intervals])=>bits(intervals)===mask)
    if (quality) return pitchNames[root%12]+quality[0]+(root%12===bass?'':'/'+pitchNames[bass])
  }
  return ordered.map(pitchName).join(' · ')
}

export function transform(c, p, action, selected=0) {
  const out = structuredClone(c)
  const first = c.steps.find(Boolean)
  if (!first) throw new Error('Draw a note first.')
  const axis = (c.steps[selected] || first).notes[0]
  let previous=0, changed=0
  const mask = scaleMask(p)
  for (const [i,s] of out.steps.entries()) {
    if (!s) continue
    if (action==='lead') {
      const chord = bits(s.notes)
      const packed = dsp.db_lead(chord,previous,45,81,62)
      if (!packed) continue
      previous=packed
      s.notes=unpack(packed)
    } else if (action==='swell') {
      const middle = Math.max(1, Math.floor((c.length+1)*.64))
      const k=dsp.db_bloom(i+1,middle,c.length+1)
      s.velocity=clamp(s.velocity*(.51+.7*k),.01,1)
    } else if (action==='legato') {
      const next = out.steps.findIndex((hit,j)=>hit && j>i)
      s.gate=Math.min(64,(next<0?c.length:next)-i+.08)
    } else if (action==='short') s.gate=Math.min(.72,s.gate)
    else {
      const delta = action==='up'?12:action==='down'?-12:0
      const pivot = action==='invert'?axis:-1
      s.notes = [...new Set(s.notes.map(n=>dsp.db_interval(n,delta,pivot,action==='snap'?mask:0)))]
    }
    changed++
  }
  if (!changed) throw new Error('Voice leading needs chords with four different pitch classes. Try Write → Chords with four voices.')
  return out
}

export function moveNote(c,from,to,source,pitch,gate,copy=false) {
  const old = c.steps[from]
  if (!old?.notes.includes(source) || to<0 || to>=c.length) throw new Error('That note moved. Select it again.')
  const onset = structuredClone(old)
  if (!copy) {
    old.notes=old.notes.filter(n=>n!==source)
    if (!old.notes.length) c.steps[from]=null
  }
  const dest=c.steps[to]
  if (dest) {
    if (!dest.notes.includes(pitch)) {
      if (dest.notes.length>=6) throw new Error('Six notes already start here.')
      dest.notes.push(pitch)
      dest.notes.sort((a,b)=>a-b)
    }
    if (to===from && gate!==undefined) dest.gate=gate
  } else c.steps[to]={...onset,notes:[pitch],gate:gate??onset.gate}
}

export function editor(p,t,u) {
  const {scene,lane,index}=u, track=p.tracks[lane], clips=p.scenes[scene].clips
  const c=clips[lane], cur=c.steps[index], mask=scaleMask(p)
  const other=u.ghost>=0 && u.ghost!==lane ? clips[u.ghost] : null
  const values=c.steps.flatMap(v=>v?.notes||[])
  const guides=other?.steps.flatMap(v=>v?.notes||[])||[]
  const centre=values.length ? Math.round((Math.max(...values)+Math.min(...values))/2) : track.note
  const low=clamp(Math.min(centre-11,...values,...guides)-5,0,94)
  const high=clamp(Math.max(centre+11,...values,...guides)+5,32,127)
  const rows=Array.from({length:high-low+1},(_,i)=>high-i)
  const pitches=u.fold ? rows.filter(n=>allowed(n,mask)||values.includes(n)||guides.includes(n)):rows
  const lines=pitches.map(n=>'<div class="staff-row '+(allowed(n,mask)?'diatonic ':'')+(n%12===p.root?'root':'')+'" data-midi="'+n+'">'+
    b('listen:'+n,pitchName(n),pitchName(n),'ivory')+'</div>').join('')
  const spans=(which,ghost)=>{
    let markup=''
    for (let j=0;j<c.length;j++) {
      const s=which.steps[j%which.length]
      if (!s) continue
      for (const n of s.notes) {
        const row=pitches.indexOf(n)
        if (row<0) continue
        const css='left:'+100*j/c.length+'%;top:'+row*20+'px;width:'+100*Math.min(s.gate,c.length-j)/c.length+'%;--dyn:'+s.velocity+';'
        if (ghost) markup+='<i class="ghost-note" style="'+css+'"></i>'
        else markup+=b('focus:'+j+':'+n,pitchName(n)+' · step '+(j+1)+' · length '+s.gate.toFixed(1),
          '<span>'+pitchName(n)+'</span><i class="resize-note"></i>','note '+(j===index?'current':''),'data-onset="'+j+'" data-tone="'+n+'" style="'+css+'"')
      }
    }
    return markup
  }
  const ghostChoices=[[-1,'No guide'],...p.tracks.flatMap((v,i)=>i===lane?[]:[[i,'Guide · '+v.name]])]
  const choose=(key,title,items,value)=>select(key,title,items.map((v,i)=>[i,pad(i+1)+'  '+v.name]),value)
  return `<section class="compose" style="--c:${colors[lane]};--steps:${c.length};--zoom:${u.zoom||1}">
    <div class="score-tools row">
      ${choose('scoreScene','Scene',p.scenes,scene)}
      ${choose('scoreLane','Track',p.tracks,lane)}
      ${select('ghost','Show another part',ghostChoices,other?u.ghost:-1)}
      <div class="spacer"></div>
      ${t.mode==='song' && p.arrangement.some(a=>a.tempo)?'<small id="live-bpm"></small>':''}
      ${b('panRoll','Switch between drawing and scrolling',u.panRoll?'Scroll':'Draw','pan-roll '+(u.panRoll?'lit':'solid'))}
      ${b('fold','Hide pitches outside the scale','Fold',u.fold?'lit':'solid')}
      ${b('snapDraw','Snap new notes to the scale','Scale',u.snapDraw?'lit':'solid')}
      ${tool('zoom:-1','Zoom out','minus','solid',14,u.zoom===1?'disabled':'')}
      ${tool('zoom:1','Zoom in','plus','solid',14,u.zoom===4?'disabled':'')}
      ${b('scene:'+scene,'Loop this scene at the project tempo',icon('play',11)+'Scene',t.mode==='session'?'hear-scene':'solid')}
      ${b('playSong','Play the arrangement from this scene or the beginning',icon('play',11)+'Song',t.mode==='song'?'hear-scene':'solid')}
    </div>
    <div class="roll-scroll${u.panRoll?' pan':''}"><div class="sheet" style="min-width:${c.length*13*u.zoom+51}px">
      <div class="ruler"><span>BAR</span>${count(c.length,i=>'<i>'+(i%4?'':(1+Math.floor(i/16))+'.'+(1+i%16/4))+'</i>')}</div>
      <div class="staff">${lines}
        <div class="score-paper">
          ${other?spans(other,true):''}${spans(c,false)}
          <i hidden id="note-head"></i>
        </div>
      </div>
      <div class="touch-strip"><small>VEL</small>${c.steps.map((s,i)=>s?control('step'+i,'velocity',s.velocity,'velocity'):'<i></i>').join('')}</div>
    </div></div>
    <div class="score-detail row">
      <strong>${describe(cur?.notes||[])}</strong>
      ${cur?control('step'+index,'gate',cur.gate,'horizontal','Gate')+control('step'+index,'velocity',cur.velocity,'horizontal','Touch'):''}
      <div class="spacer"></div>
      ${b('detail:'+index,'Edit this onset',icon('dial',15)+'Step '+pad(index+1),'solid')}
      ${tool('eraseTone','Delete selected note','trash','',15,!cur?'disabled':'')}
    </div>
    <div class="score-ops row">
      ${b('writer','Generate four bars',icon('spark',14)+'Write','solid write')}
      ${b('motifs','Develop a motif','Motif','solid')}
      ${[['lead','Voice lead'],['legato','Legato'],['short','Staccato'],['swell','Swell'],['invert','Invert'],['snap','Fit scale'],['down','−8ve'],['up','+8ve']].map(([k,label])=>b('shape:'+k,'Apply '+label+' to this clip',label,'solid')).join('')}
      <div class="spacer"></div>
      <label class="field">Steps <input type="number" min="1" max="64" value="${c.length}" aria-label="Clip length" data-change="length"></label>
    </div>
    <div class="score-tip">Drag to draw or move • Drag the right edge for length • Alt-drag to copy • Right-click to erase • Notes at one step share touch and gate</div>
  </section>`
}

export function scoreGesture(e,{p,u,clip,edit,redraw,sound,report}) {
  const paper = e.target.closest('.score-paper')
  if (!paper || u.panRoll || e.button!==0) return false
  e.preventDefault()
  const sheet=paper.parentElement
  const pitches=Array.from(sheet.querySelectorAll('[data-midi]'),row=>+row.dataset.midi)
  const existing = e.target.closest('[data-onset]')
  const resize = e.target.matches('.resize-note')
  const c=clip(), box=paper.getBoundingClientRect()
  const x=ev=>clamp(Math.floor(c.length*(ev.clientX-box.left)/box.width),0,c.length-1)
  const row=ev=>clamp(Math.floor((ev.clientY-box.top)/20),0,pitches.length-1)
  const start = existing?+existing.dataset.onset:x(e)
  const pitch = existing?+existing.dataset.tone:projectPitch(pitches[row(e)],p(),u.snapDraw)
  const fromRow=row(e)
  const offset=x(e)-start
  let last=start, target=pitch, gate=c.steps[start]?.gate??1
  const shadow=document.createElement('i')
  shadow.className='note draft'
  paper.append(shadow)
  paper.setPointerCapture(e.pointerId)
  function move(ev){
    if (ev.pointerId!==e.pointerId) return
    if (resize || !existing) gate=clamp(x(ev)-start+1,1,64)
    else {
      last=clamp(x(ev)-offset,0,c.length-1)
      if (row(ev) !== fromRow) target=projectPitch(pitches[row(ev)],p(),u.snapDraw)
      else target=pitch
    }
    const at=pitches.indexOf(target)
    Object.assign(shadow.style,{left:100*last/c.length+'%',width:100*Math.min(gate,c.length-last)/c.length+'%',top:Math.max(0,at)*20+'px'})
  }
  move(e)
  const cleanup=()=>{
    shadow.remove()
    paper.removeEventListener('pointermove',move)
    paper.removeEventListener('pointerup',commit)
    paper.removeEventListener('lostpointercapture',cleanup)
  }
  function commit(ev) {
    try { place(ev) } catch (error) { redraw(); report(error) }
  }
  function place(ev) {
    if (ev.pointerId!==e.pointerId) return
    cleanup()
    if (!paper.isConnected || clip()!==c) return
    u.index=last
    u.page=Math.floor(last/16)
    u.tone=target
    if (existing && !resize && last===start && pitch===target) redraw()
    else edit(()=>{
      if (!existing) {
        const s=c.steps[start]
        if (!s) c.steps[start]=step(pitch,{gate})
        else if (!s.notes.includes(pitch)) {
          if (s.notes.length>=6) throw new Error('Six notes already start here.')
          s.notes.push(pitch)
        }
      } else if (resize) c.steps[start].gate=gate
      else moveNote(c,start,last,pitch,target,undefined,ev.altKey)
    })
    const s=c.steps[last]
    if (s) sound([target],s.velocity,Math.min(s.gate,8),s.slice)
  }
  paper.addEventListener('pointermove',move)
  paper.addEventListener('pointerup',commit)
  paper.addEventListener('lostpointercapture',cleanup)
  return true
}
