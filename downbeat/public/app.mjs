import {LibraryPreview} from './gallery.mjs'
import {Audition} from './audition.mjs'
import {ops,transformMotif} from './motif.mjs'
import {detectSpeech} from './speech.mjs'
import {SliceEditor,uniform,suggestCuts} from './cuts.mjs'
import {editor as scoreEditor,scoreGesture,transform,moveNote} from './compose.mjs'
import {songSeconds} from './sequence.mjs'
import {LiveInput,captureClips} from './live.mjs'
import {Writer} from './writer.mjs'
import {Microphone} from './microphone.mjs'
import {Library} from './library.mjs'
import {Transport} from './transport.mjs'
import {loadBlood,scaleNote,pitchName,scales,pitchNames,render,euclidean,transpose,totalBars,sceneBars,duration} from './sequence.mjs'
import {clip,step,createProject,defaults,serialize,validate,palette} from './model.mjs'
import {stretchSample,asSampleURL,tempoChoices} from './audio/stretch.mjs'
import {analyseTempo,fitBars} from './audio/analysis.mjs'
import {bounce,decodeSample} from './audio/engine.mjs'
import {importMidi,exportMidi,connectMidi} from './midi.mjs'
import {esc,button as b,icon,tool,select,pad,colors,clamp,count,cap,control} from './ui.mjs'
import {Display,$,$$,showControl} from './display.mjs'
import * as view from './views.mjs'

const blood = await loadBlood()
const u = {
  scene:1, lane:4, tab:'steps', rack:'sound', view:'session', index:2, page:0, octave:3,
  zoom:1, ghost:-1, fold:false, snapDraw:false, tone:null, take:null, midi:null, inputs:[], taps:[], clipboard:null,
}
const modal = $('#modal')
const p = ()=>library.project
const channel = ()=>p().tracks[u.lane]
const scene = ()=>p().scenes[u.scene]
const current = ()=>scene().clips[u.lane]
const transport = new Transport(p, redraw, report)
const display = new Display(blood,transport,u,p)
const library = new Library({onStatus:status,onOpen:open,onNotice:notice,onError:report})
const t = transport
const gallery = new LibraryPreview(report)
const live = new LiveInput(transport,p,edit)
let saveState = 'Saved', noticeTimer

function notice(message) {
  clearTimeout(noticeTimer)
  $('#notice').textContent = message
  noticeTimer=setTimeout(()=>$('#notice').textContent='',4600)
}

function report(error) {
  console.error(error)
  if (!modal.open) return notice(error.message || String(error))
  const message=$('#modal .error') || document.createElement('p')
  message.className='error'
  message.textContent=error.message || String(error)
  modal.append(message)
}

function status(state=saveState) {
  document.title=p().name+' · Downbeat'
  saveState=state
  if (!$('#saving')) return
  $('#saving').innerHTML = '<i></i>'+esc(state)+' · v'+library.record.revision
  $('#saving').classList.toggle('warn',state==='Unsaved')
  $('#project-name').textContent = p().name
  $('[data-do=undo]').disabled=!library.undo.length
  $('[data-do=redo]').disabled=!library.redo.length
}

function open(live=false) {
  if (modal.open) modal.close()
  if (!live) {
    t.stop(true)
    const conducted=p().arrangement.some(a=>a.tempo)
    const hasGroove=p().scenes[1].clips.some(c=>c.steps.some(Boolean))
    u.scene=conducted?p().arrangement[0].scene:hasGroove?1:0
    u.lastMaster=null
    const clips=p().scenes[u.scene].clips
    const first=clips.findIndex(c=>c.steps.some(Boolean))
    u.lane=clips[4].steps.some(Boolean)?4:Math.max(first,0)
    u.ghost=-1
    u.tone=null
    u.tab='steps'
    u.rack='sound'
    u.page=u.index=0
    t.reset(u.scene)
    t.mode=conducted?'song':'session'
    u.view=t.mode
    focusClip()
  }
  t.update(true)
  redraw()
  t.preparing?.then(()=>display.wave()).catch(report)
}

function focusClip() {
  u.tone=null
  const idx=current().steps.findIndex(Boolean)
  u.index=Math.max(0,idx)
  u.page=Math.floor(u.index/16)
  u.octave=clamp(Math.floor((current().steps[u.index]?.notes[0]??channel().note)/12)-1,0,7)
  if (u.tab==='slices' && !channel().sample) u.tab='steps'
}

function redraw() {
  if (!library.record) return
  const prior=$('.roll-scroll')
  // Keep the pitch under the pointer anchored if moving the highest or
  // lowest note extends the range. Redrawing must not move the keyboard.
  const rollId=[u.scene,u.lane,u.ghost,u.fold].join('.')
  let anchor
  if (prior?.dataset.id===rollId) {
    const rows=prior.querySelectorAll('[data-midi]')
    const mid=clamp(Math.floor((prior.scrollTop+prior.clientHeight/2-24)/20),0,rows.length-1)
    anchor={pitch:rows[mid].dataset.midi,y:prior.scrollTop-mid*20,x:prior.scrollLeft,zoom:+prior.dataset.zoom}
  }
  const piano=$('.piano')?.parentElement
  const rollY=piano?.scrollTop
  const deckScroll=$('#deck').scrollLeft
  const partsY=$('.parts')?.scrollTop
  u.index=clamp(u.index,0,current().length-1)
  u.page=clamp(u.page,0,Math.ceil(current().length/16)-1)
  $('#top').innerHTML=view.top(p(),t,library,u)
  status()
  $('#toolbar').innerHTML=view.toolbar(p(),t,u)
  $('#stage').classList.toggle('writing',u.view==='compose')
  $('#deck').setAttribute('aria-label',({compose:'Compose',song:'Arrange',fx:'Perform'})[u.view]||cap(u.view))
  const modes={compose:scoreEditor,session:view.matrix,song:view.arrangement,mixer:view.mixer,fx:view.performance}
  $('#deck').innerHTML=modes[u.view](p(),t,u)
  $('#deck').scrollLeft=deckScroll
  if ($('.parts')) $('.parts').scrollTop=partsY||0
  const sheet=$('.roll-scroll')
  if (sheet) {
    sheet.dataset.id=rollId
    sheet.dataset.zoom=u.zoom
    const row=anchor ? [...sheet.querySelectorAll('[data-midi]')].findIndex(r=>r.dataset.midi===anchor.pitch) : -1
    sheet.scrollTop=row>=0?row*20+anchor.y:(sheet.scrollHeight-sheet.clientHeight)/2
    const selected=51+(u.index+.5)/current().length*(sheet.scrollWidth-51)
    sheet.scrollLeft=anchor?.zoom===u.zoom?anchor.x:Math.max(0,selected-sheet.clientWidth/2)
  }
  $('#editor').innerHTML=sheet?'':view.editor(p(),u,t)
  if ($('.piano')) $('.piano').parentElement.scrollTop=rollY??190
  $('#inspector').innerHTML=view.inspector(p(),u)
  $('#status').innerHTML=`<i class="status-dot"></i><span>Blood</span><span class="desktop">/</span>
    <div class="desktop">${t.context?t.context.sampleRate/1000+' kHz':'Audio ready'}</div>
    <div class="spacer"></div><div class="desktop">Space to play · 1–8 for pads · Right-click a step to edit</div>
    <div class="spacer"></div>${b('midi','Connect MIDI input',icon('keys')+(u.midi?'MIDI · '+u.inputs.length:'MIDI'),u.midi?'lit':'')}${tool('help','Keyboard shortcuts','command', '',13)}`
  display.refresh()
}

function edit(change, {samples=false, group=null, draw=true}={}) {
  library.edit(change,group)
  t.update(samples)
  if (draw) redraw()
}

function pick(s,l) {
  u.lane=l
  u.scene=s
  focusClip()
}

function selectTrack(lane) {
  pick(u.scene,lane)
  redraw()
}

function launch(s,l=null) {
  if (u.view==='song') u.view='session'
  pick(s,l??u.lane)
  if (l!==null && !current().steps.some(Boolean)) {
    redraw()
    if (t.playing) return t.launch(s,l)
    t.slots[l]=t.visible.slots[l]=s
    display.frame=null
    return
  }
  return t.launch(s,l)
}

function sound(notes=[channel().note],velocity=.86,gate=3,slice=undefined,lane=u.lane) {
  return t.trigger(lane,notes,velocity,gate,slice).catch(report)
}

function toggleStep(n,note) {
  if (n>=current().length) return
  u.index=n
  edit(()=>{
    const steps=current().steps
    const s=steps[n]
    if (note===undefined) steps[n]=s?null:step(channel().note)
    else if (!s) steps[n]=step(note)
    else if (s.notes.includes(note)) {
      s.notes=s.notes.filter(x=>x!==note)
      if (!s.notes.length) steps[n]=null
    } else {
      if (s.notes.length>=6) throw new Error('This step already has six notes.')
      s.notes.push(note)
    }
  })
  const s=current().steps[n]
  if (s && !t.playing) sound(s.notes,s.velocity,s.gate,s.slice)
}

function resize(length,double=false) {
  edit(()=>{
    const c=current()
    c.steps=double?[...c.steps,...structuredClone(c.steps)]:Array.from({length},(_,i)=>c.steps[i]??null)
    c.length=length
  })
}

function viewMode(mode) {
  const next=mode==='song'?'song':mode==='session'?'session':t.mode
  if (t.mode!==next) {
    const resume=t.playing
    t.stop(true)
    t.startTick=0
    t.mode=next
    if (resume) t.play().catch(report)
  }
  u.view=mode
  redraw()
}

function partEdit(fn) {
  edit(project=>{
    fn(project.arrangement)
    if (project.arrangement.length>64 || totalBars(project)>256) throw new Error('Maximum 64 sections and 256 bars')
  })
  if (t.startTick>=totalBars(p())*16) t.startTick=0
}

function onChange(input) {
  const [key,arg]=input.dataset.change.split(':')
  const value=input.value
  const n=input.type==='number'? Math.round(clamp(Number(value),Number(input.min),Number(input.max))) : Number(value)
  if (key==='division' && u.slicer) {
    u.slicer.words.audition.stop()
    u.slicer.words.span=n
    return
  }
  if (key==='motifTrack') return u.motif?.audition.stop()
  if (key==='scoreScene') {
    pick(n,u.lane)
    if (!t.playing) {
      const part=p().arrangement.findIndex(a=>a.scene===n)
      if (t.mode==='song' && part>=0) return t.seek(part)
      t.mode='session'
      t.reset(n)
    }
    return redraw()
  }
  if (key==='scoreLane') return selectTrack(n)
  if (key==='ghost') { u.ghost=n; return redraw() }
  if (key==='bpm') return edit(project=>project.bpm=n)
  if (key==='length') return resize(n)
  if (key==='quantum') { t.quantum=n; return }
  if (key==='bars') return partEdit(items=>items[arg].bars=n)
  if (key==='section') return partEdit(items=>items[arg].scene=n)
  if (key==='bus') return edit(project=>project.tracks[arg].bus=value)
  if (key==='voice') {
    u.rack=value==='sample'?'sample':'sound'
    edit(()=>{
      const v=channel()
      v.voice=value
      v.note=defaults[value][0]
      v.attack=value==='pad'?.12:0
      v.decay=defaults[value][1]
    },{samples:true})
    if (!t.playing) sound()
  }
}

function tap() {
  const now=performance.now()
  if (now-u.taps.at(-1)>1500) u.taps=[]
  u.taps.push(now)
  u.taps=u.taps.slice(-7)
  if (u.taps.length<2) return notice('Tap again to set the tempo')
  edit(project=>project.bpm=clamp(Math.round(60000*(u.taps.length-1)/(now-u.taps[0])),60,200))
}

function record() {
  t.recording=!t.recording
  redraw()
  if (t.recording && !t.playing) return t.play()
}

function clipMenu() {
  dialog('Clip tools',`<p>${esc(channel().name)} · ${esc(scene().name)} · ${current().length} steps</p>
    <div class="grid">${[
      ['copy','Copy clip'],['paste','Paste clip'],['rotate:-1','Rotate left'],['rotate:1','Rotate right'],
      ['shift:-12','Octave down'],['shift:12','Octave up'],['shift:-1','Semitone down'],['shift:1','Semitone up'],
      ['reverseClip','Reverse steps'],['humanize','Humanize'],['generate','Generate rhythm'],['clear','Clear clip'],
    ].map(([k,label])=>b(k,label,label,'solid',k==='paste'&&!u.clipboard?'disabled':'')).join('')}</div>
    <p>Drag a clip onto another pad to copy it. Shift-click a pad to edit without launching.</p>`)
}

function dialog(title,html) {
  modal.innerHTML=`<div class="row dialog-title"><h2>${esc(title)}</h2>${tool('close','Close','x')}</div>
    <div class="dialog-body">${html}</div>`
  modal.style.setProperty('--c',colors[u.lane])
  if (!modal.open) modal.showModal()
  for (const input of $$('#modal [data-field]')) showControl(input)
}

function develop() {
  const source=current()
  if (!source.steps.some(Boolean)) return notice('Draw a note first.')
  const sliced=source.steps.some(s=>s?.slice!=null)
  const tracks=p().tracks.map((v,i)=>[i,(i+1)+' · '+v.name])
    .filter(([i])=>i===u.lane || (!sliced && p().tracks[i].voice!=='sample'))
  u.motif={source,audition:new Audition(t,report)}
  dialog('Develop a motif',`
    <div class="motif-pair">
      <div>${esc(channel().name)} · step ${u.index+1}${view.miniature(source,false)}</div>
      <div id="variation"></div>
    </div>
    <div class="grid motif-options">${ops.map(([k,label])=>b('motif:'+k,label,label,'solid')).join('')}</div>
    <p role="status" id="motif-help">Choose a variation. Each starts from the original clip.</p>
    ${choice('motifTrack','Replace clip on',tracks,u.lane)}
    <div class="row">
      ${b('soloMotif','Listen to the new part',icon('play',12)+'Solo','solid','disabled')}
      ${b('mixMotif','Listen to the new part with this scene',icon('play',12)+'With scene','solid','disabled')}
      <div class="spacer"></div>${b('applyMotif','Replace the destination clip','Replace clip','primary','disabled')}
    </div>`)
}

function variation(op) {
  const draft=u.motif
  draft.audition.stop()
  draft.clip=null
  const help={
    degreeUp:'Move every note up one degree of the current scale.',
    degreeDown:'Move every note down one degree of the current scale.',
    mirror:'Reflect the melody and chords around the selected note, staying in key.',
    retrograde:'Read the phrase backwards, keeping the length of each sound.',
    augment:'Double the spacing and duration of the notes.',
    diminish:'Halve the spacing and duration of the notes.',
    answer:'Answer the chosen pulse with a quieter fifth one eighth later, in empty spaces only.',
    breathe:'Leave a sixteenth of silence before the selected pulse in each bar.'
  }
  for (const btn of $$('.motif-options button')) {
    const active=btn.dataset.do==='motif:'+op
    btn.classList.toggle('lit',active)
    btn.setAttribute('aria-pressed',active)
  }
  const message=$('#motif-help')
  try {
    const result=transformMotif(draft.source,p(),op,u.index,u.tone)
    draft.clip=result
    $('#variation').innerHTML=ops.find(([k])=>k===op)[1]+' · '+result.length+' steps'+view.miniature(result,false)
    message.textContent=help[op]
  } catch(e) {
    if (!(e instanceof RangeError)) throw e
    $('#variation').replaceChildren()
    message.textContent=e.message
  }
  for (const btn of $$('#modal [data-do$=Motif]')) btn.disabled=!draft.clip
}

const field=(label,name,value,max=24,min=null)=>`<label class="field">${esc(label)}<input id="${name}" value="${esc(value)}" ${min===null?'maxlength="'+max+'"':'type="number" min="'+min+'" max="'+max+'"'}></label>`
const apply=(action,label='Apply')=>b(action,label,label,'primary')
const choice=(id,label,items,value)=>`<div class="row"><span>${label}</span>${select(id,label,items,value)}</div>`
const read=id=>$('[data-change="'+id+'"]').value
const integer=id=>{
  const input=$('#'+id)
  if (!input.value || !input.validity.valid) throw new Error('Choose a whole number from '+input.min+' to '+input.max)
  return Number(input.value)
}

function detail(n) {
  u.index=n
  const source=current().steps[n]
  u.draft=structuredClone(source||step(channel().note))
  showDetail()
}

function showDetail() {
  const s=u.draft
  dialog('Step '+pad(u.index+1),`
    <div class="row">${s.notes.map((v,i)=>b('removeNote:'+i,'Remove '+pitchName(v),pitchName(v)+icon('x',12),'solid',s.notes.length<=1?'disabled':'')).join('')}
    <div class="spacer"></div>${tool('previewStep','Preview chord','play','lit')}</div>
    <div class="row">${select('pitch','Pitch',Array.from({length:128},(_,i)=>[i,pitchName(i)]),s.notes[0])}
      ${b('replaceNote','Set note','Set','solid')}${b('addNote','Add pitch to chord','Add','solid')}
      ${b('triad','Build triad in key','Triad','solid')}</div>
    ${['velocity','gate','chance','repeat','shift'].map(k=>control('draft',k,s[k],'horizontal')).join('')}
    <div class="row">${b('lock','Set or release cutoff automation',s.cutoff===undefined?'Lock filter':'Unlock filter',s.cutoff===undefined?'solid':'lit')}
    ${s.cutoff!==undefined?control('draft','cutoff',s.cutoff,'horizontal'):''}</div>
    ${channel().sample?choice('sliceIndex','Slice',[[-1,'Full sample'],...Array.from({length:16},(_,i)=>[i,pad(i+1)])],s.slice??-1):''}
    <p>Length and nudge use sixteenth notes. Chance rolls once per step before any repeats.</p>
    <div class="row">${b('erase','Erase step',icon('trash')+'Erase','solid')}<div class="spacer"></div>${apply('saveStep','Save step')}</div>`)
}

function generator() {
  u.generate={density:Math.min(current().length,current().steps.filter(Boolean).length||4),rotation:0}
  dialog('Euclidean rhythm',`
    <p>Spread hits evenly across the ${current().length} steps of this clip. Rotation shifts the first accent.</p>
    ${field('Hits','hits',u.generate.density,current().length,1)}
    ${field('Rotate','rotation',0,current().length-1,0)}
    <div class="pattern"></div>
    ${choice('pitchShape','Notes',[['root','Track note'],['arp','Rising arpeggio'],['chord','Triads in key'],['slice','Sequential slices']],'root')}
    ${apply('usePattern','Replace clip')}`)
  showPattern()
}

function showPattern() {
  const hits=clamp(Number($('#hits').value),1,current().length)
  const pattern=euclidean(current().length,hits,Number($('#rotation').value))
  $('.pattern').innerHTML=pattern.map(on=>'<i class="'+(on?'on':'')+'"></i>').join('')
  return pattern
}

function usePattern() {
  integer('hits'); integer('rotation')
  const shape=read('pitchShape')
  if (shape==='slice' && !channel().sample) throw new Error('Load a sample on this track first.')
  let hit=0
  const steps=showPattern().map((on,i)=>{
    if (!on) return null
    const degree=[0,2,4,6][hit%4]
    const notes=shape==='arp'?scaleNote(p(),degree,u.octave):
      shape==='chord'?[0,2,4].map(n=>scaleNote(p(),degree+n,u.octave)):channel().note
    const options={velocity:i%4===0?.93:.72}
    if (shape==='slice') options.slice=hit%16
    hit++
    return step(notes,options)
  })
  edit(()=>current().steps=steps)
  modal.close()
}

async function projects() {
  const list=await library.list()
  dialog('Projects',`
    <div class="grid">
      ${apply('new','New project')}${b('import','Import project or MIDI',icon('upload')+'Import','solid')}
      ${b('rename','Rename','Rename','solid')}${b('saveCopy','Save as','Save as…','solid')}
    </div>
    <div class="row"><h3>Saved on this computer</h3><div class="spacer"></div>${b('history','Revision history',icon('clock')+'History','solid')}</div>
    <div class="list">${list.map(item=>b('open:'+item.id,item.name,esc(item.name)+'<small>v'+item.revision+' · '+new Date(item.updatedAt).toLocaleString()+' · '+(item.source==='agent'?'MCP':'Studio')+'</small>',item.id===library.record.id?'current':'')).join('')}</div>
    <p>Edits save automatically. Export a project file for a portable copy with samples.</p>`)
}

async function revisions() {
  await library.flush()
  const items=await library.history()
  dialog('Revision history',`<p>Choose a revision to restore it as a new edit. You can undo this action.</p>
    <div class="list">${items.map(item=>b('restore:'+item.revision,'Restore revision '+item.revision,'v'+item.revision+' · '+esc(item.name)+'<small>'+new Date(item.updatedAt).toLocaleString()+' · '+(item.source==='agent'?'MCP':'Studio')+'</small>',item.revision===library.record.revision?'current':'',item.revision===library.record.revision?'disabled':'')).join('')}</div>`)
}

function newProject() {
  gallery.show(dialog)
}

function agent() {
  dialog('Production assistant',`
    <p>Connect an MCP client to this computer’s project library. Run this from the repository root to register with Codex.</p>
    <pre>codex mcp add downbeat -- node "$PWD/downbeat/mcp.mjs"</pre>
    <h3>Current project · v${library.record.revision}</h3>
    <pre id="context">Use Downbeat to inspect “${esc(p().name)}” (ID ${library.record.id}). Review the arrangement. Propose a variation on the ${esc(scene().name)} section, preview its timing, then save it as a new project.</pre>
    ${b('copyPrompt','Copy agent prompt',icon('copy')+'Copy prompt','solid')}
    <p>Agents can read and revise your local projects. Saved edits appear here automatically. Restore previous versions in Projects → History.</p>`)
}

function help() {
  dialog('Playing Downbeat',`
    <p>Click a scene to launch the whole row. Click a colored pad to swap just one track at the launch boundary. Shift-click to select silently. Drag a pad to copy its clip.</p>
    <p>In Steps, click a pad to toggle a hit. Click its number or right-click for pitch, chords, length, repeats, chance and filter locks. Drag the bars below for velocity.</p>
    <p>Arrange plays the song from left to right. Mixer and Perform keep the current playback mode. Record overdubs your keyboard, pads or MIDI onto playing clips.</p>
    ${[['Space','Play / stop'],['1–8','Trigger a track'],['A W S E D…','Play the selected scale'],['R','Arm or disarm overdub'],['Shift + 1–8','Launch a scene'],['Z / X','Octave down / up'],['⌘ / Ctrl Z','Undo · Shift to redo'],['⌘ / Ctrl S','Save'],['?','This guide']].map(([a,b])=>'<div class="row"><kbd>'+a+'</kbd><div class="spacer"></div>'+b+'</div>').join('')}
    <p>Drag knobs vertically or use arrow keys. Double-click to reset. Drop an audio file on the desired track to start slicing.</p>`)
}

function exportDialog() {
  const bars=totalBars(p())
  dialog('Export',`
    ${choice('format','Format',[['wav','Stereo WAV'],['midi','MIDI file'],['json','Project with samples']],'wav')}
    <div class="dialog-body" id="scope-options">
      ${choice('range','Range',[['song','Song · '+bars+' bars · '+view.timecode(songSeconds(p()))],['scene',scene().name+' · '+sceneBars(p(),u.scene)+' bars'],['live','Active clips']],'song')}
      <div class="dialog-body" id="audio-options">
        ${choice('stem','Source',[[-1,'Master'],...p().tracks.map((v,i)=>[i,'Stem · '+v.name])],-1)}
        ${choice('rate','Sample rate',[[44100,'44.1 kHz'],[48000,'48 kHz']],44100)}
        ${choice('bits','Bit depth',[[16,'16 bit'],[24,'24 bit']],24)}
        ${choice('level','Loudness',[['mix','Preserve mix'],[-20,'−20 LUFS · Dynamic'],[-16,'−16 LUFS · Listening'],[-14,'−14 LUFS · Balanced'],[-10,'−10 LUFS · Loud']],'mix')}
        ${choice('tail','Effect tails',[[0,'None · seamless length'],[2,'2 seconds'],[5,'5 seconds']],2)}
      </div>
    </div>
    <p id="level-note" hidden>Applies constant gain with a −1 dBTP estimated ceiling. The mix may stay quieter to preserve its dynamics.</p>
    ${u.lastMaster?'<div class="snapshot last-render"><small>Last bounce</small><br>'+esc(u.lastMaster)+'</div>':''}
    <p id="export-info">Offline mix with track effects and the master chain. Choose a single stem for isolated audio.</p>
    ${apply('download','Export WAV')}`)
}

function updateExport() {
  const format=read('format')
  const stem=read('stem')!=='-1'
  const level=$('[data-change=level]')
  if (stem) level.value='mix'
  level.disabled=stem
  $('#level-note').hidden=format!=='wav'||level.value==='mix'
  $('#scope-options').hidden=format==='json'
  $('#audio-options').hidden=format!=='wav'
  $('#export-info').textContent={
    wav:'Offline mix with track effects and the master chain. Choose a single stem for isolated audio.',
    json:'The complete editable project, with every pattern, mixer setting and imported sample.',
    midi:'Notes, pitch, timing and velocity for a DAW. Samples and instrument sounds stay in the project.',
  }[format]
  $('[data-do=download]').textContent='Export '+format.toUpperCase()
}

function download(blob,name) {
  const url=URL.createObjectURL(blob)
  const a=document.createElement('a')
  a.href=url
  a.download=name.replace(/[^a-zA-Z0-9._ -]/g,'_')
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}

async function saveFile() {
  let project=validate(p())
  const format=read('format')
  const active=read('range')==='live' && format!=='json'
  const scene=read('range')==='song'?null:u.scene
  if (active) {
    project={...project,scenes:project.scenes.slice()}
    project.scenes[scene]={name:'Active clips',clips:captureClips(project,t.visible.slots)}
  }
  const prefix=project.name+(scene===null?'':' - '+project.scenes[scene].name)
  const action=$('[data-do=download]')
  if (format==='json') download(new Blob([serialize(project)],{type:'application/json'}),project.name+'.downbeat.json')
  else {
    const {events,seconds}=render(project,scene)
    if (!events.length) throw new Error('The selected range has no notes yet.')
    if (format==='midi') {
      const score=scene===null?project:{...project,arrangement:[{scene,bars:sceneBars(project,scene)}]}
      download(new Blob([exportMidi(score,events,seconds)],{type:'audio/midi'}),prefix+'.mid')
    } else {
      const lane=Number(read('stem')), stem=lane<0?null:lane
      const output=prefix+(stem===null?'':' - '+project.tracks[stem].name)+'.wav'
      action.textContent='Rendering…'
      action.disabled=true
      try {
        const target=stem===null && read('level')!=='mix' ? +read('level') : null
        const id=library.record.id
        const blob=await bounce(blood,project,events,seconds,{
          song:scene===null,stem,tail:+read('tail'),rate:+read('rate'),bits:+read('bits'),target,
          onMeasure:report=>{
            if (id!==library.record.id) return
            const num=x=>x==null?'—':x.toFixed(1)
            u.lastMaster=output+' · '+num(report.lufs)+' LUFS · '+num(report.truePeakDb)+' dBTP est.'+
              (report.limited?' · Gain capped':'')
            notice(u.lastMaster)
          }
        })
        download(blob,output)
      } finally {
        action.disabled=false
        action.textContent='Export WAV'
      }
    }
  }
  if (action.isConnected) modal.close()
}

async function importFile(file) {
  if (file.size>16*1024*1024) throw new Error('File exceeds 16 MiB')
  if (/\.midi?$/i.test(file.name)) {
    const result=importMidi(new Uint8Array(await file.arrayBuffer()),file.name.replace(/\.midi?$/i,''))
    await library.create(result.project)
    if (result.warnings.length) dialog('MIDI import',result.warnings.map(w=>'<p>'+esc(w)+'</p>').join(''))
  } else {
    await library.create(validate(JSON.parse(await file.text())))
  }
}

async function sampleFile(file,lane) {
  if (!file) return
  if (file.size>4.49*1024*1024) throw new Error('Use a sample below 4.49 MiB')
  const id=library.record.id
  const enabled=t.enable()
  const [data]=await Promise.all([asSampleURL(file),enabled])
  const buffer=await decodeSample(t.context,data)
  if (id!==library.record.id) throw new Error('Project changed during import')
  u.lane=lane
  u.rack='sample'
  edit(project=>{
    const v=project.tracks[lane]
    v.sample={data,name:file.name.slice(0,100),start:0,end:1,root:v.note,reverse:false}
    v.voice='sample'
    validate(project)
  },{samples:true})
  await t.preparing
  display.wave()
  notice('Sample loaded · '+buffer.duration.toFixed(2)+' s')
}

const microphone=new Microphone()
let micClock
function cancelMic() {
  clearInterval(micClock)
  microphone.cancel()
}
modal.addEventListener('close',()=>{
  if (modal.open) return
  cancelMic()
  gallery.stop()
  u.slicer?.stop()
  u.slicer=null
  u.motif?.audition.stop()
  u.motif=null
  u.writer?.stop()
  u.writer=null
})
window.addEventListener('pagehide',cancelMic)

function micDialog() {
  dialog('Record a sample',`
    <p>Record up to 20 seconds into ${esc(channel().name)}. Input stays local. The saved take becomes part of this project and its revision history.</p>
    <p>Use headphones to keep playback out of the recording. Microphone monitoring is off.</p>
    <div class="row" id="mic-actions">${apply('startMic','Start recording')}${b('close','Cancel','Cancel','solid')}</div>`)
}

async function startMic() {
  const actions=$('#mic-actions')
  actions.innerHTML='<span>Waiting for microphone…</span>'+b('close','Cancel','Cancel','solid')
  await t.enable()
  if (!modal.open || !actions.isConnected) return
  await microphone.start(t.context,()=>finishMic().catch(report),error=>{cancelMic();report(error)})
  if (!microphone.recorder || !modal.open) return
  actions.innerHTML=apply('finishMic','Use recording')+b('close','Discard','Discard','solid')+'<span class="red" id="mic-time"></span>'
  micClock=setInterval(()=>{
    const clock=$('#mic-time')
    if (clock && microphone.recorder) clock.textContent=microphone.recorder.elapsed.toFixed(1)+' / '+microphone.limit+' s'
  },100)
}

async function finishMic() {
  clearInterval(micClock)
  const actions=$('#mic-actions')
  const lane=u.lane
  const file=await microphone.stop()
  if (!file || !actions?.isConnected || !modal.open) return
  modal.close()
  await sampleFile(file,lane)
}

async function connect() {
  if (u.midi) {
    live.releaseAll()
    u.midi()
    u.midi=null
    u.inputs=[]
    redraw()
    return
  }
  await t.enable()
  u.midi=await connectMidi(({note,velocity,off,channel})=>{
    const id='midi:'+channel+':'+note
    if (off) live.end(id)
    else live.start(id,u.lane,note,velocity).catch(report)
  },({inputs})=>{
    u.inputs=inputs
    notice(inputs.length?'Connected · '+inputs.join(', '):'MIDI enabled · waiting for an input')
    redraw()
  })
  redraw()
}

async function finishTake(rec) {
  const name=u.takeName
  u.take=null
  redraw()
  const blob=await rec.stop()
  download(blob,name+' - live.wav')
}

async function capture() {
  if (u.take) return finishTake(u.take)
  const engine=await t.enable()
  u.takeName=p().name
  u.take=await engine.record({
    onLimit:rec=>finishTake(rec).catch(report),
    onError:err=>{ u.take=null; redraw(); report(err) },
  })
  redraw()
}

function named(action,title,value,max=24) {
  dialog(title,field('Name','name',value,max)+apply(action))
  $('#name').select()
}

function validName() {
  const value=$('#name').value.trim()
  if (!value || /[\x00-\x1f\x7f]/.test(value)) throw new Error('Choose a name with printable characters.')
  return value
}

function captureScene() {
  const slots=t.visible.slots.slice()
  u.clips=captureClips(p(),slots)
  const summary=slots.map((s,l)=>'<div class="row"><span style="color:'+colors[l]+'">'+esc(p().tracks[l].name)+
    '</span><div class="spacer"></div>'+esc(p().scenes[s].name)+'</div>').join('')
  const empty=p().scenes.findIndex(s=>s.clips.every(c=>!c.steps.some(Boolean)))
  const destination=empty<0?7:empty
  dialog('Capture active clips',
    '<p>Keep the eight active patterns together as a scene. Launches that are still queued are excluded.</p>'+
    '<div class="snapshot">'+summary+'</div>'+
    choice('destination','Replace scene',p().scenes.map((s,i)=>[i,s.name]),destination)+
    field('Scene name','name','Live mix')+
    '<p>The destination row will be replaced. Undo brings it back.</p>'+apply('printScene','Save scene'))
}

function sceneMenu(i) {
  u.scene=i
  focusClip()
  redraw()
  dialog('Scene settings',field('Name','name',scene().name)+apply('renameScene')+
    choice('destination','Copy to',p().scenes.flatMap((s,n)=>n===i?[]:[[n,s.name]]), (i+1)%8)+
    b('copyScene','Copy scene','Replace destination clips','solid')+
    b('appendCurrent','Add to song','Append 4 bars to song','solid')+
    b('captureScene','Capture active clips','Capture active clips…','solid'))
}

function keyMenu() {
  dialog('Key and scale',choice('root','Tonic',pitchNames.map((n,i)=>[i,n]),p().root)+
    choice('scale','Scale',scales,p().scale)+
    '<p>The scale guides Keys, the piano roll, chord building and generation. Existing notes stay where you played them.</p>'+
    apply('saveKey'))
}

async function fitDialog() {
  const engine=await t.enable()
  const buffer=engine.sampleBuffer(u.lane)
  const v=channel()
  if (!buffer || !v.sample) throw new Error('Load a sample first')
  const {bpm,confidence}=analyseTempo(blood,buffer,v.sample)
  const seconds=(v.sample.end-v.sample.start)*buffer.duration
  const options=[]
  for (const bars of [1,2,4]) {
    try {
      const result=fitBars(v,buffer,p().bpm,bars)
      options.push([bars,bars+' bar'+(bars===1?'':'s'),Math.abs(result.tune)])
    } catch { /* Outside the instrument’s tuning range */ }
  }
  const tip=bpm ? 'Estimated tempo '+bpm.toFixed(1)+' BPM · '+Math.round(confidence*100)+'% confidence'
    : 'No stable pulse detected. Short or syncopated loops can be ambiguous.'
  const best=options.slice().sort((a,b)=>a[2]-b[2])[0]
  const choices=tempoChoices(bpm)
  dialog('Fit sample to tempo',`
    <p>${esc(v.sample.name)} · ${seconds.toFixed(2)} s</p>
    <p>${tip}</p>
    ${choices.length?'<div class="row">Set tempo '+choices.map(n=>b('match:'+n,'Set tempo to '+n,n+' BPM','solid')).join('')+'</div>':''}
    ${options.length?choice('fitBars','Length',options,best[0])+
      choice('fitMode','Playback',[['pitch','Keep pitch'],['rate','Varispeed']],best[2]<=12?'pitch':'rate')+
      '<p id="fitNote"></p><p>Replaces this clip with one continuous hit. Changing the sample affects the entire track. Undo restores the original.</p>'+
      apply('fitApply','Fit to '+p().bpm+' BPM'):'<p>Trim a longer section or choose another sample to fit within two octaves.</p>'}`)
  if (options.length) fitNote()
}

function fitNote() {
  const {tune}=fitBars(channel(),t.engine.sampleBuffer(u.lane),p().bpm,+read('fitBars'))
  const pitch=read('fitMode')==='pitch'
  const outside=pitch && Math.abs(tune)>12
  $('[data-do="fitApply"]').disabled=outside
  $('#fitNote').textContent=outside?'Keep pitch supports half to double the duration. Choose another length or varispeed.':
    pitch?'Stretch the selected region to a fresh WAV at the original pitch. Sharp attacks may soften.':
    'Use the original sample and shift pitch by '+tune.toFixed(2)+' semitones.'
}

async function applyFit() {
  const target=+read('fitBars')
  const buffer=t.engine.sampleBuffer(u.lane)
  const v=channel()
  const {tune,note,gate}=fitBars(v,buffer,p().bpm,target)
  const pitch=read('fitMode')==='pitch'
  const data=pitch ? await asSampleURL(stretchSample(blood,buffer,v.sample,target*240/p().bpm)) : null
  if (channel()!==v || !modal.open) return
  edit(project=>{
    if (pitch) {
      v.sample={...v.sample,start:0,end:1,name:v.sample.name.slice(0,83)+' · stretched.wav',data}
    }
    const c=clip(gate)
    c.steps[0]=step(note,{gate})
    scene().clips[u.lane]=c
    Object.assign(v,{tune:pitch?0:tune,note,voice:'sample'})
    validate(project)
    u.tab='steps'
    focusClip()
  },{samples:true})
  modal.close()
  await t.preparing
  display.wave()
}

function envelopes(i) {
  const part=p().arrangement[i]
  u.section=i
  u.ramps=structuredClone(part.automation||{})
  if (part.tempo) u.ramps.tempo=part.tempo.slice()
  drawRamps()
}

function drawRamps() {
  const part=p().arrangement[u.section]
  const labels={tempo:'Tempo · BPM',gain:'Master level',filter:'Filter',crossfade:'Crossfader'}
  dialog('Section '+(u.section+1)+' · Automation',`
    <p>${esc(p().scenes[part.scene].name)} · ${part.bars} bars. Set a start and end value for each active control. Other sections retain their own mix.</p>
    ${Object.entries(labels).map(([key,label])=>{
      const pair=u.ramps[key]
      return '<div class="envelope"><div class="row"><strong>'+label+'</strong><div class="spacer"></div>'+
        b('envelope:'+key,'Toggle '+label,pair?'On':'Off',pair?'lit':'solid')+'</div>'+
        (pair?control('from',key,pair[0],'horizontal','Start')+control('to',key,pair[1],'horizontal','End'):'')+'</div>'
    }).join('')}
    ${apply('saveEnvelopes','Save automation')}`)
}

function trackMenu() {
  dialog('Track settings',field('Name','name',channel().name)+
    choice('base','Default note',Array.from({length:128},(_,i)=>[i,pitchName(i)]),channel().note)+
    choice('bus','Crossfader',['THRU','A','B'],channel().bus)+apply('saveTrack'))
}

async function act(action,event={}) {
  const [key,arg,more]=action.split(':')
  const i=Number(arg),j=Number(more)
  switch(key) {
    case 'motifs': return develop()
    case 'motif': return variation(arg)
    case 'soloMotif': case 'mixMotif': {
      const {audition,clip}=u.motif
      return audition.toggle($('#modal [data-do='+key+']'),p(),u.scene,+read('motifTrack'),clip,key==='soloMotif')
    }
    case 'applyMotif': {
      const lane=+read('motifTrack')
      if (current()!==u.motif.source) throw new Error('The clip changed. Reopen Motif.')
      edit(project=>{
        scene().clips[lane]=u.motif.clip
        validate(project)
        pick(u.scene,lane)
      })
      break
    }
    case 'play': return (t.playing||t.starting)?t.stop():t.play()
    case 'rewind': return t.seek()
    case 'record': return record()
    case 'capture': return capture()
    case 'tap': return tap()
    case 'metronome': t.metronome=!t.metronome; return redraw()
    case 'loop': t.loop=!t.loop; return redraw()
    case 'view': return viewMode(arg)
    case 'midi': return connect()
    case 'help': return help()
    case 'projects': return projects()
    case 'agent': return agent()
    case 'copyPrompt':
      await navigator.clipboard.writeText($('#context').textContent)
      $('[data-do=copyPrompt]').textContent='Copied'
      return
    case 'undo': return library.travel()
    case 'redo': return library.travel(true)
    case 'save': await library.flush(); return notice('Saved · revision '+library.record.revision)
    case 'open': return library.open(arg)
    case 'new': case 'explore': return newProject()
    case 'auditionProject': return gallery.toggle(arg,t)
    case 'newProject':
      gallery.stop()
      await library.create(createProject(arg))
      return
    case 'partClip':
      pick(p().arrangement[i].scene,j)
      u.view='compose'
      if (!t.playing) return t.seek(i)
      return redraw()
    case 'playSong': {
      const at=t.visible.section
      const part=t.mode==='song' && p().arrangement[at]?.scene===u.scene
        ? at : p().arrangement.findIndex(a=>a.scene===u.scene)
      if (t.playing) t.stop(true)
      t.seek(Math.max(0,part))
      return t.play()
    }
    case 'compose':
      u.view='compose'
      return redraw()
    case 'zoom': u.zoom=clamp(u.zoom+i,1,4); return redraw()
    case 'panRoll': case 'fold': case 'snapDraw': u[key]=!u[key]; return redraw()
    case 'shape':
      edit(()=>scene().clips[u.lane]=transform(current(),p(),arg,u.index))
      return notice('Clip updated · Undo to compare')
    case 'listen': return sound([i])
    case 'focus':
      if (event.detail) return
      u.index=i
      u.tone=j
      redraw()
      return sound([j])
    case 'eraseTone': return eraseTone()
    case 'cuts': {
      const v=channel()
      const engine=await t.enable()
      const buffer=engine.sampleBuffer(u.lane)
      if (channel()!==v || !buffer || !v.sample) return notice('Choose a sample first.')
      u.slicer=new SliceEditor(buffer,v,blood,t.context)
      return u.slicer.open(dialog,p(),u.scene,u.lane,t,report)
    }
    case 'speechCuts': case 'detectCuts': case 'equalCuts': {
      const s=u.slicer
      s.stop()
      s.cuts=key==='equalCuts'?uniform():key==='speechCuts'?detectSpeech(blood,s.wave,s.duration):suggestCuts(s.wave,s.duration)
      return s.draw()
    }
    case 'writeWords': case 'wordAt': case 'clearWords': case 'skipWord': case 'soloWords': case 'mixWords':
      return u.slicer.words.act(key,i)
    case 'testCut': return u.slicer.words.enter(i)
    case 'fullCut': return u.slicer.listen(null)
    case 'saveCuts': {
      const s=u.slicer
      if (s.v!==channel()) throw new Error('The sample changed. Reopen the editor.')
      const phrase=s.words.enabled?s.words.print():null
      edit(project=>{
        channel().sample.cuts=s.cuts.slice()
        channel().voice='sample'
        if (phrase) {
          scene().clips[u.lane]=phrase
          focusClip()
        } else if ($('#printCuts').checked) {
          const printed=clip(16)
          printed.steps=printed.steps.map((_,i)=>step(channel().sample.root,{slice:i,gate:1}))
          scene().clips[u.lane]=printed
          focusClip()
        }
        validate(project)
        u.tab='slices'
      })
      break
    }
    case 'rename': return named('projectName','Rename project',p().name,64)
    case 'saveCopy': return named('copyProject','Save as',p().name.slice(0,55)+' copy',64)
    case 'projectName': edit(project=>project.name=validName()); break
    case 'copyProject': return library.create({...p(),name:validName()})
    case 'history': return revisions()
    case 'restore': return library.restore(i)
    case 'import': gallery.stop(); return $('#file').click()
    case 'export': return exportDialog()
    case 'download': return saveFile()
    case 'close': break
    case 'key': return keyMenu()
    case 'saveKey': edit(project=>{project.root=+read('root'); project.scale=read('scale')}); break
    case 'captureScene': return captureScene()
    case 'printScene': {
      const dest=Number(read('destination'))
      const name=validName()
      edit(project=>{
        project.scenes[dest]={name,clips:u.clips}
        pick(dest,u.lane)
      })
      notice('Scene saved · '+name)
      break
    }
    case 'sceneMenu': return sceneMenu(arg===undefined?u.scene:i)
    case 'renameScene': edit(()=>scene().name=validName()); break
    case 'copyScene': edit(project=>project.scenes[read('destination')].clips=structuredClone(scene().clips)); break
    case 'appendCurrent': partEdit(a=>a.push({scene:u.scene,bars:4})); notice('Added four bars to the song'); break
    case 'scene': return launch(i)
    case 'clip':
      if (event.shiftKey) { pick(i,j); return redraw() }
      return launch(i,j)
    case 'track': return selectTrack(i)
    case 'lane': return selectTrack((u.lane+i+8)%8)
    case 'trackMenu': return trackMenu()
    case 'saveTrack': edit(()=>{channel().name=validName(); channel().note=+read('base'); channel().bus=read('bus')}); break
    case 'mute': case 'solo': return edit(project=>project.tracks[i][key]=!project.tracks[i][key])
    case 'rack': u.rack=arg; return redraw()
    case 'audition': return sound([channel().note],.85,channel().voice==='sample'?64:3)
    case 'microphone': return micDialog()
    case 'startMic': return startMic()
    case 'finishMic': return finishMic()
    case 'loadSample': return $('#sample').click()
    case 'reverse': return edit(()=>channel().sample.reverse=!channel().sample.reverse)
    case 'chop':
      edit(()=>{channel().voice='sample'; u.tab='slices'},{samples:true})
      return
    case 'dropSample':
      u.tab='steps'
      return edit(()=>{delete channel().sample; channel().voice='keys'},{samples:true})
    case 'fit': return fitDialog()
    case 'fitApply': return applyFit()
    case 'match': edit(project=>project.bpm=clamp(i,60,200)); break
    case 'envelopes': return envelopes(i)
    case 'envelope':
      if (u.ramps[arg]) delete u.ramps[arg]
      else u.ramps[arg]=arg==='tempo'?[p().bpm,p().bpm]:[p().master[arg],p().master[arg]]
      return drawRamps()
    case 'saveEnvelopes':
      partEdit(items=>{
        const {tempo,...controls}=u.ramps
        if (tempo) items[u.section].tempo=tempo
        else delete items[u.section].tempo
        if (Object.keys(controls).length) items[u.section].automation=controls
        else delete items[u.section].automation
      })
      break
    case 'append':
      return dialog('Add section',choice('insert','Scene',p().scenes.map((s,n)=>[n,s.name]),u.scene)+
        field('Bars','newBars',4,32,1)+apply('insert','Append'))
    case 'insert': partEdit(a=>a.push({scene:+read('insert'),bars:integer('newBars')})); break
    case 'seek':
      pick(p().arrangement[i].scene,u.lane)
      if (t.playing) t.stop(true)
      t.seek(i)
      await t.play()
      return
    case 'move': return partEdit(a=>{[a[i],a[i+j]]=[a[i+j],a[i]]})
    case 'duplicate': return partEdit(a=>a.splice(i+1,0,structuredClone(a[i])))
    case 'remove': return partEdit(a=>a.splice(i,1))
    case 'fxReset': return edit(project=>Object.assign(project.master,{filter:0,drive:0,pump:0,crossfade:0,delay:.42,reverb:.46}))
    case 'hit': return live.start(null,i,p().tracks[i].note)
    case 'slice': return live.start(null,u.lane,channel().sample.root,.9,i)
    case 'keypad': return live.start(event.code||event.pointerId,u.lane,scaleNote(p(),i,u.octave))
    case 'tab': u.tab=arg; return redraw()
    case 'octave': u.octave=clamp(u.octave+i,0,7); return redraw()
    case 'page': u.page+=i; u.index=u.page*16; return redraw()
    case 'double': return resize(current().length*2,true)
    case 'step': return toggleStep(i)
    case 'piano': return toggleStep(i,j)
    case 'detail': return detail(i)
    case 'removeNote': u.draft.notes.splice(i,1); return showDetail()
    case 'previewStep': return sound(u.draft.notes,u.draft.velocity,u.draft.gate,u.draft.slice)
    case 'replaceNote': u.draft.notes=[+read('pitch')]; return showDetail()
    case 'addNote':
      if (u.draft.notes.length>=6) throw new Error('A chord can have six notes.')
      if (!u.draft.notes.includes(+read('pitch'))) u.draft.notes.push(+read('pitch'))
      return showDetail()
    case 'triad': {
      const target=+read('pitch')
      const base=Math.floor(target/12)-1
      let degree=-12
      while (degree<24 && scaleNote(p(),degree,base)<target) degree++
      u.draft.notes=[...new Set([0,2,4].map(v=>scaleNote(p(),degree+v,base)))]
      sound(u.draft.notes)
      return showDetail()
    }
    case 'lock':
      if (u.draft.cutoff!==undefined) delete u.draft.cutoff
      else u.draft.cutoff=channel().cutoff
      return showDetail()
    case 'saveStep': edit(()=>current().steps[u.index]=u.draft); break
    case 'erase': edit(()=>current().steps[u.index]=null); break
    case 'clipMenu': return clipMenu()
    case 'copy': u.clipboard=structuredClone(current()); notice('Clip copied'); break
    case 'paste': edit(()=>scene().clips[u.lane]=structuredClone(u.clipboard)); break
    case 'clear': edit(()=>current().steps.fill(null)); break
    case 'shift': edit(()=>scene().clips[u.lane]=transpose(current(),i)); break
    case 'rotate': edit(()=>{
      const a=current().steps
      if (i>0) a.unshift(a.pop())
      else a.push(a.shift())
    }); break
    case 'reverseClip': edit(()=>current().steps.reverse()); break
    case 'humanize': edit(()=>{
      for (const s of current().steps) if (s) {
        s.velocity=clamp(s.velocity+Math.random()*.12-.06,.01,1)
        s.shift=clamp(s.shift+Math.random()*.1-.05,-.45,.45)
      }
    }); break
    case 'writer':
      u.writer=new Writer(p(),u.lane,u.scene,t,modal)
      return u.writer.open(dialog)
    case 'previewPhrase': return u.writer.preview()
    case 'varyPhrase': return u.writer.vary()
    case 'acceptPhrase':
      for (const input of modal.querySelectorAll('[data-write]')) if (!input.checkValidity()) {
        throw new Error('Choose a value between '+input.min+' and '+input.max)
      }
      edit(()=>{
        scene().clips[u.lane]=u.writer.clip
        focusClip()
      })
      break
    case 'generate': return generator()
    case 'usePattern': return usePattern()
    default: return
  }
  modal.close()
}

function setValue(input,group=input) {
  const [section,key]=input.dataset.field.split('.')
  const value=Number(input.value)
  if (section==='draft') u.draft[key]=value
  else if (section==='from' || section==='to') u.ramps[key][section==='from'?0:1]=value
  else {
    const obj=section==='master'?p().master:section==='project'?p():section==='sample'?channel().sample:
      section.startsWith('step')?current().steps[+section.slice(4)]:p().tracks[section]
    if (!obj) return
    if (key==='start' && value>=obj.end || key==='end' && value<=obj.start) {
      input.value=obj[key]
      return
    }
    edit(()=>obj[key]=value,{group,draw:false})
    if (section==='sample' || ['attack','decay','tone','tune'].includes(key)) display.wave()
    if (section.startsWith('step')) {
      updatePad()
      if (u.view==='compose') {
        const n=+section.slice(4)
        for (const el of $$('[data-onset="'+n+'"]')) {
          if (key==='gate') el.style.width=100*Math.min(value,current().length-n)/current().length+'%'
          if (key==='velocity') el.style.setProperty('--dyn',value)
        }
      }
    }
    for (const other of $$('[data-field="'+input.dataset.field+'"]')) {
      if (other===input) continue
      other.value=value
      showControl(other)
    }
    if ($('.xy i')) {
      $('.xy i').style.left=(p().master.filter+1)*50+'%'
      $('.xy i').style.bottom=p().master.delay/.9*100+'%'
    }
  }
  showControl(input)
}

function updatePad() {
  const el=$('[data-pad="'+u.scene+'.'+u.lane+'"] svg')
  if (el) el.outerHTML=view.miniature(current(),Object.keys(defaults).indexOf(channel().voice)<7)
}

function handleInput(e) {
  const input=e.target
  if (u.writer && input.closest('dialog')) u.writer.change(input)
  if (input.dataset.field) setValue(input)
  if (input.id==='hits'||input.id==='rotation') showPattern()
}

function handleChange(e) {
  const input=e.target
  if (input.dataset.field) library.group=null
  if (!input.dataset.change) return
  if (['fitBars','fitMode'].includes(input.dataset.change)) return fitNote()
  if (['format','level','stem'].includes(input.dataset.change)) return updateExport()
  if (input.dataset.change==='sliceIndex') {
    if (input.value==='-1') delete u.draft.slice
    else u.draft.slice=+input.value
    return
  }
  onChange(input)
}

function drag(e) {
  if (scoreGesture(e,{p,u,clip:current,edit,redraw,sound,report})) return
  const input=e.target.closest('.knob input,.velocity input,.swing input')
  const xy=e.target.closest('.xy')
  const hit=e.target.closest('[data-do^="hold:"],[data-do^="keypad:"],[data-do^="hit:"],[data-do^="slice:"]')
  if (!input && !xy && !hit) return
  e.preventDefault()
  if (hit) {
    hit.classList.add('pressed')
    const [key,arg]=hit.dataset.do.split(':')
    if (key==='hold') t.hold(+arg)
    else act(hit.dataset.do,e).catch(report)
    const release=event=>{
      if (event.pointerId!==e.pointerId) return
      if (key==='hold') t.hold(0)
      if (key==='keypad') live.end(e.pointerId)
      hit.classList.remove('pressed')
      window.removeEventListener('pointerup',release)
      window.removeEventListener('pointercancel',release)
    }
    window.addEventListener('pointerup',release)
    window.addEventListener('pointercancel',release)
    return
  }
  const el=xy||input
  el.setPointerCapture(e.pointerId)
  const rect=el.getBoundingClientRect()
  const base=Number(input?.value)
  function move(ev) {
    if (ev.pointerId!==e.pointerId) return
    const x=ev.clientX-rect.left, y=ev.clientY-rect.top
    if (xy) {
      for (const [name,value] of [['filter',x/rect.width*2-1],['delay',.9*(1-y/rect.height)]]) {
        const field=$('[data-field="master.'+name+'"]')
        field.value=value
        setValue(field,xy)
      }
    } else {
      const delta=input.closest('.swing') ? ev.clientX-e.clientX : e.clientY-ev.clientY
      const span=input.max-input.min
      input.value=input.closest('.velocity')?1-y/rect.height:base+span*delta/(ev.shiftKey?900:155)
      setValue(input)
    }
  }
  function stop() {
    library.group=null
    el.removeEventListener('pointermove',move)
    el.removeEventListener('lostpointercapture',stop)
  }
  if (xy || input.closest('.velocity')) move(e)
  el.addEventListener('pointermove',move)
  el.addEventListener('lostpointercapture',stop)
}

function eraseTone(index=u.index,note=u.tone) {
  const s=current().steps[index]
  if (!s) return
  const target=s.notes.includes(note)?note:s.notes[0]
  edit(()=>{
    s.notes=s.notes.filter(n=>n!==target)
    if (!s.notes.length) current().steps[index]=null
    u.tone=s.notes[0]??null
  })
}

function keydown(e) {
  if (e.isComposing) return
  if (modal.open) {
    if (e.key==='Enter' && e.target.id==='name') modal.querySelector('.primary')?.click()
    return
  }
  if (e.target.matches('select,input:not([type=range]),textarea,[contenteditable]')) return
  const k=e.key.toLowerCase()
  const modifier=e.metaKey||e.ctrlKey
  let action
  if (u.view==='compose' && !modifier && !e.target.matches('input')) {
    if (['delete','backspace'].includes(k)) { e.preventDefault(); return eraseTone() }
    const s=current().steps[u.index]
    if (s && ['arrowup','arrowdown','arrowleft','arrowright'].includes(k)) {
      e.preventDefault()
      const n=s.notes.includes(u.tone)?u.tone:s.notes[0]
      const delta=k==='arrowright'?1:k==='arrowleft'?-1:0
      if (e.shiftKey && delta) return edit(()=>s.gate=clamp(s.gate+delta,.1,64))
      const pitch=clamp(n+(delta?0:(k==='arrowup'?1:-1)*(e.shiftKey?12:1)),0,127)
      const at=clamp(u.index+delta,0,current().length-1)
      edit(()=>{
        moveNote(current(),u.index,at,n,pitch,undefined,e.altKey)
        u.index=at
        u.tone=pitch
        u.page=Math.floor(at/16)
      })
      return sound([pitch])
    }
  }
  if (modifier) {
    if (k==='s') action='save'
    if (k==='z') action=e.shiftKey?'redo':'undo'
  } else if (k===' ') action='play'
  else if (k==='?') action='help'
  else if (k==='r') action='record'
  else if (k==='z'||k==='x') action='octave:'+(k==='x'?1:-1)
  else if (/^Digit[1-8]$/.test(e.code)) action=(e.shiftKey?'scene:':'hit:')+(Number(e.code.slice(-1))-1)
  else if (view.keymap.includes(k)) action='keypad:'+view.keymap.indexOf(k)
  if (!action) return
  e.preventDefault()
  if (!e.repeat) {
    const key=$('[data-do="'+action+'"]')
    if (key?.classList.contains('keypad')) {
      key.classList.add('pressed')
      setTimeout(()=>key.classList.remove('pressed'),170)
    }
    act(action,e).catch(report)
  }
}

function listen(name,fn) {
  document.addEventListener(name,event=>{
    try { fn(event) } catch (err) { report(err) }
  })
}
listen('click',event=>{
  const target=event.target.closest('[data-do]')
  if (!target||target.disabled) return
  if (/^(hold|hit|keypad|slice):/.test(target.dataset.do) && event.detail) return
  act(target.dataset.do,event).catch(report)
})
listen('input',handleInput)
listen('change',handleChange)
listen('pointerdown',drag)
listen('dblclick',event=>{
  const input=event.target.closest('[data-field]')
  if (input) {
    input.value=input.dataset.reset
    setValue(input)
    library.group=null
  }
})
listen('keydown',keydown)
listen('keyup',e=>live.end(e.code))
window.addEventListener('blur',()=>{ live.releaseAll(); t.hold(0) })
listen('contextmenu',event=>{
  const note=event.target.closest('[data-onset]')
  if (note) { event.preventDefault(); return eraseTone(+note.dataset.onset,+note.dataset.tone) }
  const cell=event.target.closest('[data-cell]')
  const pad=event.target.closest('[data-pad]')
  const row=event.target.closest('[data-scene]')
  if (cell||pad||row) event.preventDefault()
  if (cell && +cell.dataset.cell<current().length) detail(+cell.dataset.cell)
  if (row) sceneMenu(+row.dataset.scene)
  if (pad) {
    pick(...pad.dataset.pad.split('.').map(Number))
    redraw()
    clipMenu()
  }
})
listen('dragstart',event=>{
  const pad=event.target.closest('[data-pad]')
  if (pad) event.dataTransfer.setData('application/x-downbeat',pad.dataset.pad)
})
listen('dragover',event=>{
  event.preventDefault()
  event.target.closest('[data-pad]')?.classList.add('dragover')
})
listen('dragleave',event=>event.target.closest('[data-pad]')?.classList.remove('dragover'))
listen('drop',event=>{
  event.preventDefault()
  const pad=event.target.closest('[data-pad]')
  const [s,l]=pad?pad.dataset.pad.split('.').map(Number):[u.scene,u.lane]
  pad?.classList.remove('dragover')
  const file=event.dataTransfer.files[0]
  if (file) {
    const lane=event.target.closest('[data-do^="track:"]')?.dataset.do.split(':')[1]
    const importing=/\.(json|downbeat|mid|midi)$/i.test(file.name)?importFile(file):sampleFile(file,Number(lane??l))
    importing.catch(report)
    return
  }
  const source=event.dataTransfer.getData('application/x-downbeat')
  if (!pad || !/^[0-7]\.[0-7]$/.test(source)) return
  const [i,j]=source.split('.').map(Number)
  edit(()=>p().scenes[s].clips[l]=structuredClone(p().scenes[i].clips[j]))
})
for (const [id,load] of [['file',importFile],['sample',file=>sampleFile(file,u.lane)]]) {
  $('#'+id).addEventListener('change',event=>{
    const file=event.target.files[0]
    event.target.value=''
    if (file) load(file).catch(report)
  })
}
library.start().catch(error=>dialog('Could not open Downbeat','<p>'+esc(error.message)+'</p><p>Start the local studio with <code>node downbeat/server.mjs</code>, then reload this page.</p>'))
