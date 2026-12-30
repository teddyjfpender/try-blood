import {button as b, icon, tool, control, esc, select, colors, count, pad, cap, voiceNames, clamp} from './ui.mjs'
import {voices} from './model.mjs'
import {pitchName, pitchNames, scales, totalBars, scaleNote, songSeconds} from './sequence.mjs'

const color = i => `style="--c:${colors[i]}"`
export function top(p,t,lib,u) {
  const mapped=t.mode==='song' && p.arrangement.some(a=>a.tempo)
  return `<div class="brand"><img src="mark.svg" width="33" height="33" alt="">Downbeat</div>
    <div class="project">${b('projects','Open projects',`<span id="project-name">${esc(p.name)}</span>${icon('down',14)}`)}
      <div id="saving" class="caption"></div></div>
    ${b('explore','Explore projects',icon('disc',16)+'<span>Explore</span>','explore')}
    <div class="transport">
      ${u.take?b('capture','End live recording',icon('stop',11)+'<span class="elapsed">'+timecode(u.take.elapsed)+'</span>','armed red'):''}
      ${tool('rewind','Return to start' ,'back')}
      ${tool('play','Play or stop (Space)',t.playing?'stop':'play','primary play',19)}
      ${tool('record','Record pads, keys or MIDI into live clips (R)','rec','red '+(t.recording?'armed':''),20)}
      <div class="counter" title="Bar · beat · sixteenth">001<span>.</span>1<span>.</span>1</div>
      <label class="tempo" title="${mapped?'Project tempo. Section curves in Arrange override this value.':'Tempo, 60–200 beats per minute'}" ><input data-change="bpm" aria-label="Tempo" type="number" min="60" max="200" step="1" value="${p.bpm}"><small>${mapped?'BASE':'BPM'}</small></label>
      ${b('tap','Tap tempo','Tap','subtle tap')}
      ${tool('metronome','Metronome','metro',t.metronome?'lit':'',18)}
    </div>
    <div class="actions">
      ${tool('undo','Undo (⌘/Ctrl Z)','undo','',17,lib.undo.length?'':'disabled')}
      ${tool('redo','Redo (⌘/Ctrl Shift Z)','redo','',17,lib.redo.length?'':'disabled')}
      ${tool('save','Save (⌘/Ctrl S)','save','',17)}
      ${b('export','Export audio, MIDI or project',icon('download')+'Export','export')}
    </div>`
}

export function toolbar(p,t,u) {
  return `<nav>${[['session','Session'],['compose','Compose'],['song','Arrange'],['mixer','Mixer'],['fx','Perform']].map(([key,label]) =>
    b('view:'+key,label,icon(key,16)+label,u.view===key?'on':'')).join('')}</nav>
    <div class="settings">
      ${b('key','Key and scale',icon('notes',14)+pitchNames[p.root]+' '+cap(p.scale)+icon('down',12),'field key')}
      ${control('project','swing',p.swing,'swing')}
      <div class="launch-option">Launch ${select('quantum','Launch quantization',[[16,'1 bar'],[8,'½ bar'],[4,'1 beat'],[1,'1 step']],t.quantum)}</div>
      ${b('agent','Agent access through MCP',icon('plug')+'MCP','badge')}
      ${tool('help','Shortcuts and help (?)','help','',18)}
    </div>`
}

// Timestamps and pitches are drawn directly from each clip, so even an
// unlaunched pad reveals its rhythm, chord voicing and approximate dynamics.
export function miniature(c, percussive, pattern=null) {
  const values = c.steps.flatMap(e => e?.notes || [])
  const min = Math.min(...values)
  const spread = Math.max(7,Math.max(...values)-min)
  let rows = ''
  const width = 100/c.length
  for (let i=0;i<c.length;i++) {
    const s=c.steps[i]
    if (!s) continue
    const start = Math.max(0,(i+s.shift)*width)
    for (let j=0;j<s.repeat;j++) {
      const x = start+j*width/s.repeat
      const vel = .45 + s.velocity*.55
      if (percussive) {
        const h = 22*s.velocity
        const w = Math.max(1.3, Math.min(4,width/s.repeat*.58))
        rows += `<rect x="${x}" y="${13-h/2}" width="${w}" height="${h}" rx=".9" opacity="${vel}"/>`
      } else {
        for (const n of s.notes) {
          const y = 19-(n-min)*16/spread
          const w = Math.max(2, Math.min(s.gate*width,100-x)/(s.repeat||1)-.8)
          rows += `<rect x="${x}" y="${y}" width="${w}" height="3.2" rx=".8" opacity="${vel}"/>`
        }
      }
    }
  }
  if (pattern) {
    // One reusable cell. The viewport truncates the final partial cycle.
    const {id,ticks}=pattern
    return `<svg viewBox="0 0 ${100*ticks/c.length} 26" preserveAspectRatio="none" fill="currentColor" aria-hidden="true">
      <defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="100" height="26">${rows}</pattern></defs>
      <rect width="${100*ticks/c.length}" height="26" fill="url(#${id})"/></svg>`
  }
  return `<svg viewBox="0 0 100 26" preserveAspectRatio="none" fill="currentColor" aria-hidden="true">${rows}</svg>`
}

function soloMute(t,i) {
  return `<div class="solo-mute">${b('mute:'+i,'Mute '+t.name,'M',t.mute?'muted':'')}${b('solo:'+i,'Solo '+t.name,'S',t.solo?'solo':'')}</div>`
}

function channel(t,i,u) {
  return b('track:'+i,'Edit '+t.name,`<span>${pad(i+1)}</span> ${esc(t.name)}`,'channel '+(i===u.lane?'chosen':''),color(i))
}

function padCell(p,t,u,s,l) {
  const c=p.scenes[s].clips[l]
  const track=p.tracks[l]
  const filled = c.steps.some(Boolean)
  const selected = u.scene===s && u.lane===l
  const chosen = t.visible.slots[l]===s
  const states = [filled?'written':'empty',selected?'selected':'',chosen?'active':'',track.mute?'muted':'']
  const label = `${track.name} · ${p.scenes[s].name} · ${filled?'Launch':'Edit empty clip'}`
  return b(`clip:${s}:${l}`, label,
    (filled ? miniature(c,voices.indexOf(track.voice)<7||track.voice==='rumble') : icon('plus'))+
    '<i class="progress"></i><i class="cue"></i>', 'pad '+states.join(' '),
    `${color(l)} draggable="true" data-pad="${s}.${l}"`)
}

export function matrix(p,t,u) {
  return `<div class="matrix">
    ${b('sceneMenu','Scene options','Scenes '+icon('more',13),'scene-title caption')}
    ${p.tracks.map((v,i)=>channel(v,i,u)).join('')}
    ${p.scenes.map((s,i)=>`<div class="scene-row" data-scene="${i}">
      ${b('scene:'+i,'Launch '+s.name,icon('play',13)+'<span>'+esc(s.name)+'</span>','scene')}
      ${tool('sceneMenu:'+i,'Edit '+s.name,'more','',14)}
    </div>${count(8,j=>padCell(p,t,u,i,j))}`).join('')}
    <div class="mix-label">${b('view:mixer','Open Mixer',icon('mixer',14)+'Mix')}</div>
    ${p.tracks.map((v,i)=>`<div class="lane-mix" ${color(i)}>${soloMute(v,i)}<div class="meter" data-meter="${i}"><i></i></div></div>`).join('')}
  </div>`
}

export function mixer(p,t,u) {
  return `<div class="mixer">
    ${p.tracks.map((v,i)=>`<div class="strip" ${color(i)}>
      ${channel(v,i,u)}
      ${select('bus:'+i,v.name+' crossfader side',['THRU','A','B'],v.bus)}
      ${['high','mid','low','pan'].map(k=>control(i,k,v[k],'small-knob knob')).join('')}
      <div class="fader">${control(i,'gain',v.gain,'vertical')}<div data-meter="${i}" class="meter up"><i></i></div></div>
      ${soloMute(v,i)}
    </div>`).join('')}
  </div>`
}

export const timecode = seconds => Math.floor(seconds/60)+':'+pad(Math.floor(seconds%60))
export function arrangement(p,t,u) {
  const bars=totalBars(p)
  let cursor=1
  return `<div class="arrange">
    <div class="row heading"><strong>Song</strong><span class="muted">${bars} bars · ${timecode(songSeconds(p))}</span>
      <div class="spacer"></div>
      ${p.arrangement.some(a=>a.tempo)?'<small id="live-bpm"></small>':''}
      ${control('project','humanize',p.humanize??0,'swing','Feel')}
      ${tool('loop','Loop song','loop',t.loop?'lit':'',17)}
      ${b('append','Add scene',icon('plus',15)+'Add scene','solid')}</div>
    <div class="score-map">
      <div class="timeline">${p.arrangement.map((a,i)=>b('seek:'+i,'Play from '+p.scenes[a.scene].name,
        '<span>'+esc(p.scenes[a.scene].name)+'</span>','block',`style="--c:${colors[a.scene]};flex:${a.bars}"`)).join('')}<i id="songhead"></i></div>
      <div class="orchestration">${p.tracks.map((track,j)=>`<div class="arr-lane" style="--c:${colors[j]}">
        ${b('track:'+j,'Select '+track.name,esc(track.name),'part-label'+(j===u.lane?' chosen':''))}
        ${p.arrangement.map((a,i)=>{
          const c=p.scenes[a.scene].clips[j]
          return b('partClip:'+i+':'+j,'Edit '+track.name+' · '+p.scenes[a.scene].name,
            c.steps.some(Boolean)?miniature(c,voices.indexOf(track.voice)<7||track.voice==='rumble',{id:'motif-'+i+'-'+j,ticks:a.bars*16}):'',
            'arr-clip','style="flex:'+a.bars+'"')
        }).join('')}
      </div>`).join('')}</div>
    </div>
    <div class="parts">${p.arrangement.map(({scene,bars,automation,tempo},i)=>{
      const at=cursor
      cursor+=bars
      return `<div class="part" data-section="${i}" ${color(scene)}>
        ${tool('seek:'+i,'Play from bar '+at,'play','',14)}
        <span class="caption">BAR ${pad(at)}</span>
        ${select('section:'+i,'Scene for section '+(i+1),p.scenes.map((s,j)=>[j,s.name]),scene)}
        <label class="field"><input type="number" aria-label="Section ${i+1} bars" min="1" max="32" value="${bars}" data-change="bars:${i}"> bars</label>
        <div class="part-map">${tempo?'<small>'+tempo[0]+' → '+tempo[1]+'</small>':p.scenes[scene].clips.map((c,j)=>`<i style="background:${c.steps.some(Boolean)?colors[j]:'var(--surface)'}"></i>`).join('')}</div>
        ${tool('envelopes:'+i,'Automate section '+(i+1),'fx',automation||tempo?'lit':'',15)}
        ${tool('move:'+i+':-1' ,'Move earlier','up','',14,i?'':'disabled')}
        ${tool('move:'+i+':1','Move later','down','',14,i===p.arrangement.length-1?'disabled':'')}
        ${tool('duplicate:'+i,'Repeat section','copy')}
        ${tool('remove:'+i,'Remove section','trash','',15,p.arrangement.length<=1?'disabled':'')}
      </div>`
    }).join('')}</div></div>`
}

export function performance(p,t,u) {
  return `<div class="performance">
    <div class="xy" tabindex="0" role="group" aria-label="Drag left or right for filter, up for delay">
      <span>LOW PASS</span><span>HIGH PASS</span><span>DELAY ↑</span>
      <i style="left:${50+p.master.filter*50}%;bottom:${p.master.delay/.9*100}%"></i>
    </div>
    <div class="performance-side">
      <div class="row heading"><strong>Master FX</strong>${b('capture','Record live WAV',icon(u.take?'stop':'rec',14)+'<span id="take-time">'+(u.take?'Stop':'Live WAV')+'</span>',u.take?'armed solid':'solid')}<div class="spacer"></div>${b('fxReset','Reset effects','Reset','solid')}</div>
      <div class="dials">${['filter','delay','reverb','drive','pump','gain'].map(k=>control('master',k,p.master[k])).join('')}</div>
      <div class="caption">Beat repeat · hold</div>
      <div class="rolls">${[8,4,2,1].map(v=>b('hold:'+v,'Hold to repeat','1/'+(16/v))).join('')}</div>
    </div>
    <div class="cross"><b>A</b>${control('master','crossfade',p.master.crossfade,'horizontal')}<b>B</b></div>
    <div class="triggers">${p.tracks.map((v,i)=>b('hit:'+i,'Play '+v.name,`<span>${i+1}</span> ${esc(v.name)}`,'',color(i))).join('')}</div>
  </div>`
}

export function inspector(p,u) {
  const {lane:i,rack} = u
  const v=p.tracks[i]
  const sample=v.sample
  let fields = ['tone','attack','decay','cutoff','resonance','tune','drive','delay','reverb']
  if (rack==='mix') fields = ['low','mid','high','pan','drive','cutoff','delay','reverb','resonance']
  return `<div class="sound panel" ${color(i)}>
      <div class="row instrument">
        ${b('trackMenu','Edit track name and note','<span>'+pad(i+1)+'</span> '+esc(v.name)+icon('pen',13))}
        <div class="spacer"></div>${tool('lane:-1','Previous track','prev')}${tool('lane:1','Next track','next')}
      </div>
      <div class="patch">
        ${select('voice','Instrument',voices.map(k=>[k,voiceNames[k]]),v.voice)}
        ${tool('audition','Audition sound','play','',14)}
      </div>
      <button type="button" class="scope" data-do="audition" title="Play ${esc(v.name)}">
        <canvas id="wave" width="640" height="140"></canvas>
        <span>${v.voice==='sample'?esc(sample?.name||'Load a sample'):'BLOOD / '+pitchName(v.note)}</span>
      </button>
      <div class="tabs">${['sound','mix','sample'].map(k=>b('rack:'+k,cap(k),cap(k),rack===k?'on':'')).join('')}</div>
      ${rack==='sample'? `<div class="sample">
        <div class="row">${b('loadSample','Import audio',icon('upload')+(sample?'Replace':'Load sample'),'solid')}${b('microphone','Record a microphone sample',icon('rec',13)+'Mic','solid mic')}</div>
        ${sample? `${b('cuts','Edit sample cuts',icon('wave',16)+'Slice editor','solid slice-open')}<div class="dials">${['start','end','root'].map(k=>control('sample',k,sample[k])).join('')}</div>
          <div class="row">${b('fit','Fit loop to tempo','Fit loop','solid')}${b('reverse','Reverse region' ,'Reverse',sample.reverse?'lit':'solid')}${b('chop','Play slices','16 slices','solid')}${tool('dropSample','Remove sample','trash')}</div>`:
          '<p>Drop an audio file onto a track. Trim it here, reverse it or play it in 16 slices.</p>'}
      </div>`:`<div class="dials">${fields.map(k=>control(i,k,v[k])).join('')}</div>`}
      <div class="row volume">${icon('wave',15)}${control(i,'gain',v.gain,'horizontal')}${soloMute(v,i)}</div>
    </div>
    <div class="master panel">
      <div class="row"><strong>Master</strong>
        <canvas id="spectrum" width="310" height="57" title="Blood spectrum · 40 Hz to 16 kHz"></canvas>${b('view:fx','Performance controls',icon('fx',15)+'FX','solid')}</div>
      <div class="meter big" data-meter="master"><i></i></div>
      ${control('master','gain',p.master.gain,'horizontal','Master level')}
    </div>`
}

export const keymap='awsedftgyhujkolp'
export function keys(p,u) {
  return count(16,i=>{
    const note=scaleNote(p,i,u.octave)
    return b('keypad:'+i,'Play '+pitchName(note),`<small>${keymap[i].toUpperCase()}</small>${pitchName(note)}`,'keypad '+(i%7===0?'tonic':''))
  })
}

export function editor(p,u,t) {
  const {lane,scene,page,tab,index} = u
  const c = p.scenes[scene].clips[lane]
  const v = p.tracks[lane]
  const pages=Math.ceil(c.length/16)
  const slots = count(16,i=>{
    const n=i+page*16
    const s=c.steps[n]
    const ghost=n>=c.length
    const note=s ? s.slice!==undefined?'S'+pad(s.slice+1):pitchName(s.notes[0])+(s.notes.length>1?'+'+(s.notes.length-1):'') : ''
    return `<div class="cell ${ghost?'ghost':''} ${s?'hit':''} ${index===n?'chosen':''}" data-cell="${n}">
      ${b('detail:'+n,'Edit step '+(n+1),pad(n+1),'step-num',ghost?'disabled':'')}
      ${b('step:'+n,(s?'Remove':'Add')+' step '+(n+1),note+(s?.repeat>1?'<small>×'+s.repeat+'</small>':''),'step',ghost?'disabled':'')}
      ${s?control('step'+n,'velocity',s.velocity,'velocity'):'<div class="vacant"></div>'}
    </div>`
  })
  let content=`<div class="cells">${slots}</div>`
  if (tab==='keys') content=`<div class="keys">${keys(p,u)}</div>`
  if (tab==='roll') content=piano(c,u,p)
  if (tab==='slices') content=`<div class="keys slices">${count(16,i=>b('slice:'+i,'Sample slice '+(i+1),pad(i+1),'keypad'))}</div>`
  return `<div class="clip-editor" ${color(lane)}>
    <div class="row edit-top">
      <strong>${esc(v.name)} <span>/</span> ${esc(p.scenes[scene].name)}</strong>
      <div class="switch">${[['steps','Steps'],['roll','Piano roll'],['keys','Keys'],...(v.sample?[['slices','Slices']]:[])].map(([k,title])=>b('tab:'+k,title,title,tab===k?'on':'')).join('')}</div>
      <div class="spacer"></div>
      ${b('compose','Open full note editor',icon('compose',14)+'Edit notes','solid expand-notes')}
      ${b('writer','Write four bars',icon('spark',14)+'Write','solid write')}
      ${tool('generate','Generate Euclidean rhythm','random')}
      ${tool('clipMenu','Clip tools','more','solid',17)}
    </div>
    <div class="editor-body">${content}</div>
    <div class="row edit-foot">
      ${tab==='keys'||tab==='roll'?`<div class="row group">${tool('octave:-1','Lower octave','minus', '',13)}Oct ${u.octave}${tool('octave:1','Raise octave','plus','',13)}</div>`:''}
      ${tab==='steps'||tab==='roll'?`<div class="row group">${tool('page:-1','Previous page','prev','',14,page<=0?'disabled':'')}<span>${page+1} / ${pages}</span>${tool('page:1','Next page','next','',14,page+1>=pages?'disabled':'')}</div>
        <label class="field">Length <input type="number" min="1" max="64" value="${c.length}" aria-label="Clip length" data-change="length"></label>
        ${b('double','Double clip length','×2','solid',c.length>32?'disabled':'')}
        <div class="spacer"></div>${b('detail:'+index,'Edit step parameters',icon('dial',15)+'Step '+pad(index+1),'solid')}`:
        '<span class="hint">'+(t.recording?'Recording to playing clips':'Arm record to overdub the active clips')+'</span>'}
    </div>
  </div>`
}

function piano(c,u,p) {
  const base = 12*(u.octave+1)
  const scale = new Set(Array.from({length:36},(_,i)=>scaleNote(p,i-12,u.octave)))
  return `<div class="piano">${count(25,r=>{
    const note=base+24-r
    return `<div class="pitch ${scale.has(note)?'in-key':''}"><span>${pitchName(note)}</span>${count(16,i=>{
      const n=u.page*16+i
      const hit=c.steps[n]?.notes.includes(note)
      return b('piano:'+n+':'+note,`${pitchName(note)}, step ${n+1}`, '',hit?'filled':'',n>=c.length?'disabled':'')
    })}</div>`
  })}</div>`
}
