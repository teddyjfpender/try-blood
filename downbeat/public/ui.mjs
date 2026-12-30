// Single-stroke glyphs share a 24-unit grid. Text from a project is always
// escaped before interpolation, including labels in option and title fields.
export const esc = value => String(value).replace(/[&<>"']/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
})[c])
export const pad = v => String(v).padStart(2,'0')
export const colors = ['#ff796b','#ffa35f','#f2d467','#bded79','#50debb','#66c5fa','#a49bff','#ee8bce']
export const count = (n,fn) => Array.from({length:n},(_,i)=>fn(i)).join('')
export const clamp = (n,min,max) => Math.min(max,Math.max(min,n))
export const cap = s => s.charAt(0).toUpperCase()+s.slice(1)
export const voiceNames = {
  kick:'Deep Kick', snare:'Wire Snare', clap:'Layer Clap', hat:'Tight Hat', open:'Open Hat',
  perc:'Conga', rim:'Rim Click', bass:'Round Bass', acid:'Acid Bass', sub:'Sub Sine',
  pluck:'Glass Pluck', keys:'Electric Keys', pad:'Air Pad', lead:'Saw Lead', bell:'FM Bell',
  noise:'White Noise', grand:'Concert grand', felt:'Felt piano', cello:'Solo cello',
  strings:'Chamber strings', rumble:'Rumble kick', stack:'Unison lead', vowel:'Vowel choir', sample:'Sampler',
}
const paths = {
  compose:'M3 4h11v3H3zM10 10h11v3H10zM3 16h6v3H3zM12 16h5v3h-5z',
  play:'M6 4 20 12 6 20Z', stop:'M5 5h14v14H5Z', rec:'M5 12a7 7 0 1 1 14 0 7 7 0 1 1-14 0',
  back:'M4 5v14M19 5 8 12l11 7Z', prev:'m14 6-6 6 6 6',next:'m10 6 6 6-6 6',
  down:'m6 9 6 6 6-6',up:'m6 15 6-6 6 6',x:'M6 6l12 12M6 18 18 6',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',
  loop:'M4 10V8a3 3 0 0 1 3-3h13l-3-3m3 3-3 3M20 14v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3',
  check:'m4 12 5 5L20 6',metro:'M3 21 9 3h4l6 18H3Zm8-6 9-11m-4 2 2 2M6 15h11',
  save:'M4 3h13l4 4v14H3V3ZM7 21v-8h10v8M8 3v5h7V3',
  copy:'M8 8h13v13H8zM16 5V3H3v13h2',download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',more:'M5 12h.2m6.7 0h.2m6.7 0h.2',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 5v6m4-6v6',
  folder:'M2 19V5h7l3 3h10v11H2Zm0-8h20',undo:'M4 5v6h6m-6 0q4-7 10-5 7 2 6 10-.6 3-3 5',
  redo:'M20 5v6h-6m6 0q-4-7-10-5-7 2-6 10 .6 3 3 5',
  session:'M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',
  song:'M3 4h12v3H3Zm6 7h12v3H9ZM3 18h7v3H3Z',
  mixer:'M5 3v6m0 4v8M12 3v11m0 4v3M19 3v2m0 4v12M2 9h6v4H2Zm7 5h6v4H9Zm7-9h6v4h-6Z',
  steps:'M3 6h3v12H3zm7 0h3v12h-3zm7 0h3v12h-3z',
  keys:'M2 5h20v14H2zM7 5v9m-1-1h2M12 5v9m-1-1h2M17 5v9m-1-1h2',
  wave:'M2 11v3M6 7v11M10 2v20M14 6v11M18 9v7M22 11v2',
  plug:'M7 8V3m6 5V3M4 8h12v3a6 6 0 0 1-12 0Zm6 9v1q0 3 4 3h3q3 0 3-3v-4',
  command:'M8 8H5a3 3 0 1 1 3-3v14a3 3 0 1 1-3-3h14a3 3 0 1 1-3 3V5a3 3 0 1 1 3 3H8Z',
  clock:'M2 10a10 10 0 1 1 2 9m-2-14v6h6m4-4v6l4 2',
  pen:'m3 21 5-1L21 7l-4-4L4 16Zm11-15 4 4',fx:'M2 16Q6 0 12 12t10-4M2 20h20',
  spark:'M12 1c0 7 4 11 11 11-7 0-11 4-11 11 0-7-4-11-11-11C8 12 12 8 12 1Z',
  notes:'M9 17V5l12-2v12M9 17a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0m12-2a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0M9 9l12-2',
  drag:'M9 5h.1m-.1 7h.1m-.1 7h.1M15 5h.1m-.1 7h.1m-.1 7h.1',
  dial:'M5 19a10 10 0 1 1 14 0M12 13l4-6',
  random:'M3 6h3c5 0 7 12 12 12h3l-3 3m3-3-3-3M3 18h3q2 0 4-3m4-6q2-3 4-3h3l-3-3m3 3-3 3',
  help:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0m7-3a3 3 0 1 1 4 3q-1 0-1 2m0 3v.2',
  monitor:'M3 14v-2a9 9 0 0 1 18 0v2M3 14h4v6H3zm14 0h4v6h-4z',
  disc:'M2 12a10 10 0 1 1 20 0 10 10 0 1 1-20 0m7 0a3 3 0 1 1 6 0 3 3 0 1 1-6 0',
}
export function icon(name,size=16) {
  const fill = ['play','stop','rec'].includes(name)
  const w = ['more','drag'].includes(name)?3.4:1.75
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="${fill?'currentColor':'none'}" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}
export const button = (action,label,body,classes='',extra='') =>
  `<button type="button" data-do="${action}" title="${esc(label)}" aria-label="${esc(label)}" class="${classes}" ${extra}>${body}</button>`
export const tool = (action,label,symbol,classes='',size=16,extra='') =>
  button(action,label,icon(symbol,size),'tool '+classes,extra)
export const options = (pairs,selected) => pairs.map(pair => {
  const [value,label] = Array.isArray(pair)?pair:[pair,cap(String(pair))]
  return `<option value="${esc(value)}" ${value==selected?'selected':''}>${esc(label)}</option>`
}).join('')
export const select = (name,label,pairs,selected,classes='') =>
  `<label class="select ${classes}"><select data-change="${name}" aria-label="${esc(label)}" title="${esc(label)}">${options(pairs,selected)}</select>${icon('down',13)}</label>`

export const params = {
  gain:['Level',0,1.5, .01,.8], pan:['Pan',-1,1,.01,0], low:['Low',-12,12,.1,0],
  mid:['Mid',-12,12,.1,0], high:['High',-12,12,.1,0], cutoff:['Cutoff',0,1,.01,1],
  resonance:['Resonance',0,1,.01,.08], tone:['Tone',0,1,.01,.5], attack:['Attack',0,1,.001,0],
  decay:['Decay',.02,3,.01,.5], drive:['Drive',0,1,.01,0], delay:['Delay',0,1,.01,0],
  reverb:['Reverb',0,1,.01,0], tune:['Tune',-24,24,.1,0], pump:['Sidechain',0,1,.01,0],
  filter:['Filter',-1,1,.01,0], crossfade:['Crossfade',-1,1,.01,0],
  velocity:['Velocity',.01,1,.01,.85], gate:['Length',.1,64,.1,1], chance:['Chance',0,1,.01,1],
  shift:['Nudge',-.45,.45,.01,0], repeat:['Repeat',1,8,1,1],
  start:['Start',0,.999,.001,0],end:['End',.001,1,.001,1],root:['Root',0,127,1,60],
  tempo:['Tempo',40,220,1,120],humanize:['Feel',0,1,.01,0],
  swing:['Swing',0,.75,.01,0],bpm:['Tempo',60,200,1,120],
}
export function format(key,value) {
  switch(key) {
    case 'low': case 'mid': case 'high': return value.toFixed(1)+' dB'
    case 'gain': return value===0?'−∞ dB':(20*Math.log10(value)).toFixed(1)+' dB'
    case 'pan': return value===0?'C':Math.round(Math.abs(value)*100)+(value<0?'L':'R')
    case 'tune': return value.toFixed(1)+' st'
    case 'attack': case 'decay':return value>=1 ? value.toFixed(2)+' s' : Math.round(value*1000)+' ms'
    case 'repeat': return value+'×'
    case 'gate': return value.toFixed(1)
    case 'tempo': return value+' BPM'
    case 'bpm': case 'root': return value
    case 'filter': return value===0?'Open':(value<0?'LP ':'HP ')+Math.abs(Math.round(value*100))
    case 'crossfade': return !value?'C':(value<0?'A ':'B ')+Math.abs(Math.round(value*100))
    case 'start': case 'end': return (value*100).toFixed(1)+'%'
    default: return Math.round(value*100)+'%'
  }
}
export function control(scope, key, value, type='knob', label=null) {
  const [title,min,top,step,reset] = params[key]
  const max = scope==='master' && key==='delay'?.9:top
  const name = label || title
  const percent = 100*(value-min)/(max-min)
  return `<label class="control ${type}" style="--p:${percent}%" title="${name} · ${format(key,value)} · Double click to reset">
    <span>${name}</span>
    <i><input type="range" aria-label="${name}" data-field="${scope}.${key}" min="${min}" max="${max}" step="${step}" data-reset="${reset}" value="${value}"></i>
    <output>${format(key,value)}</output>
  </label>`
}
