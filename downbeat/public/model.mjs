import {loadBlood, scales, scaleNote, euclidean} from './sequence.mjs'

import {repertoire, populate} from './repertoire.mjs'

await loadBlood()

export const presets = ['empty','pulse','fracture','haze','echo',...Object.keys(repertoire)]
export const voices = ['kick','snare','clap','hat','open','perc','rim','bass','acid','sub','pluck','keys','pad','lead','bell','noise','grand','felt','cello','strings','rumble','stack','vowel','sample']
export const defaults = {
  kick: [36,.45], snare: [38,.25], clap: [39,.27], hat: [42,.09],
  open: [46,.36], perc: [45,.23], rim: [37,.15], bass: [36,.42],
  acid: [36,.38], sub: [36,.41], pluck: [60,.60], keys: [60,1.2],
  pad: [60,1.7], lead: [60,.44], bell: [72,.78], noise: [60,.65],
  grand:[60,2.45], felt:[60,1.95], cello:[48,1.35], strings:[60,1.8],
  rumble:[35,.56], stack:[60,.65], vowel:[60,.44], sample: [60,.60],
}
export const palette = {
  ...repertoire,
  empty: ['Untitled', 120, 0, 'minor', 0],
  pulse: ['Neon Hours', 126, 5, 'minor', .14],
  fracture: ['Cold Signal', 138, 2, 'dorian', .21],
  haze: ['Amber Coast', 118, 9, 'minor', .10],
  echo: ['Cut Glass', 132, 7, 'pentatonic', .37],
}

export function step(note, options = {}) {
  return {notes: Array.isArray(note) ? note : [note], velocity:.85, gate:1, chance:1, repeat:1, shift:0, ...options}
}

export function clip(length = 16) {
  return {length, steps: Array(length).fill(null)}
}

function track(name, voice, gain, pan, overrides = {}) {
  const [note, decay] = defaults[voice]
  return {
    name, voice, note, gain, pan, mute:false, solo:false, bus:'THRU',
    low:0, mid:0, high:0, cutoff:1, resonance:.08, attack:0, decay, tone:.53,
    drive:.08, delay:0, reverb:.05, tune:0, ...overrides,
  }
}

function lanes(preset) {
  const broken = preset === 'fracture'
  const soft = preset === 'haze'
  const slice = preset === 'echo'
  return [
    track('Kick', 'kick', .94, 0, {tone:.49, reverb:0, drive:.18}),
    track(broken ? 'Snare' : 'Clap', broken ? 'snare' : 'clap', .65, -.06, {reverb:.22}),
    track('Hi-hat', 'hat', .5, .21, {tone:.63}),
    track(broken ? 'Rim' : 'Perc', broken ? 'rim' : 'perc', .48, -.26, {delay:.18, reverb:.23}),
    track('Bass', broken ? 'acid' : slice ? 'sub' : 'bass', .8, 0, {cutoff:.49, resonance:broken?.64:.26, drive:.21, reverb:0, bus:'A'}),
    track('Chords', soft ? 'pad' : 'keys', .49, -.08, {cutoff:.76, attack:soft?.18:.008, delay:.15, reverb:.33, bus:'B'}),
    track(slice ? 'Chops' : 'Pluck', slice ? 'keys' : 'pluck', .54, .16, {cutoff:.73, delay:.29, reverb:.25, bus:'B'}),
    track(soft ? 'Bells' : 'Lead', soft ? 'bell' : 'lead', .4, -.13, {attack:.016, cutoff:.63, delay:.32, reverb:.3, bus:'B'}),
  ]
}

export function createProject(preset = 'pulse') {
  if (!presets.includes(preset)) throw new Error('Unknown project template')
  const [name,bpm,root,scale,swing] = palette[preset]
  const project = {
    version:1, name, bpm, swing, root, scale, seed:1377,
    master:{gain:.8, filter:0, delay:.42, reverb:.46, pump:.44, drive:.09, crossfade:0},
    tracks:lanes(preset),
    scenes:['Intro','Groove','Lift','Drop','Break','Build','Peak','Outro'].map(name => ({
      name, clips:Array.from({length:8}, () => clip()),
    })),
    arrangement:[4,8,4,8,4,4,8,4].map((bars,scene) => ({scene,bars})),
  }
  if (Object.hasOwn(repertoire, preset)) {
    populate(project, preset, {clip,step,track})
  } else if (preset === 'empty') {
    project.arrangement = [{scene:0, bars:4}]
    project.scenes.forEach((s,i) => s.name = 'Scene ' + (i + 1))
  } else {
    for (let i = 0; i < 8; i++) program(project, preset, i)
    project.arrangement[0].automation = {filter:[-.55,0]}
    project.arrangement[5].automation = {filter:[0,.44]}
    project.arrangement[7].automation = {gain:[.8,0]}
  }
  return project
}

// Original studies in density, voicing, swing and negative space. The same
// score format is used for factory starts and every subsequent manual edit.
function program(p, preset, scene) {
  const broken = preset === 'fracture'
  const haze = preset === 'haze'
  const cuts = preset === 'echo'
  const active = ['0245','0123456','0123567','01234567','2567','123456','01234567','0246'][scene]
  const busy = scene === 3 || scene === 6
  const lift = scene === 2 || scene === 5
  const note = (degree, octave) => scaleNote(p,degree,octave)
  const clips = p.scenes[scene].clips
  const set = (lane, i, notes, velocity, options) => {
    if (active.includes(String(lane))) clips[lane].steps[i] = step(notes,{velocity,...options})
  }
  const kick = broken ? [0,3,7,10,14] : cuts ? [0,6,8,11] : [0,4,8,12]
  for (const t of kick) set(0,t,36,t===0?.99:.90,{gate:2})
  if (busy) set(0,15,36,.48,{gate:.58})
  for (const t of [4,12]) set(1,t,p.tracks[1].note,.86,{shift:.025})
  if (lift || broken) set(1,15,p.tracks[1].note,.46,{repeat:lift?3:1,chance:.75})
  for (let i = 0; i < 16; i++) {
    if (i%4 === 2 || (i%2 && (busy || broken || cuts)) || (i%4 === 0 && scene===1)) {
      set(2,i,42,i%4===2?.83:.41,{chance:i%2?.78:1, repeat:i===15 && busy?2:1, shift:-.035})
    }
  }
  euclidean(16, broken?7:busy?5:3, scene+1).forEach((on,i) => {
    if (on) set(3,i,p.tracks[3].note + (i%3===0?5:0),i%2?.64:.45,{chance:.87})
  })
  // Two-bar bass answers the downbeat. Upper voices turn over every four bars.
  clips[4] = clip(32)
  clips[5] = clip(64)
  clips[6] = clip(haze?32:16)
  clips[7] = clip(64)
  const degrees = broken ? [0,-1,2,1] : haze ? [0,3,2,-2] : cuts ? [0,1,3,2] : [0,2,-2,3]
  const bass = broken ? [1,3,6,11,13] : cuts ? [0,3,7,10,14] : haze ? [2,6,10,14] : [2,5,7,10,14]
  for (let bar=0; bar<4; bar++) {
    const d = degrees[(bar + (scene===4?2:0))%4]
    const base = bar*16
    if (bar<2) for (const t of bass) {
      const rise = t===7 || (bar===1 && t===14)
      set(4,base+t,note(rise?4:0,rootOctave(p)),t===2?.94:.74,{
        gate:t===5?.82:1.51, cutoff:rise?.62:busy?.53:.37,
      })
    }
    const chord = [0,2,4].map(v => note(d+v,3))
    if (haze) chord.push(note(d+6,3))
    set(5,base+(broken?3:0),chord,.65,{gate:haze?15:cuts?1.25:6.45})
    if (!haze && bar%2===0) set(5,base+10,chord,.47,{gate:2.3})
    const motif = [2,4,3,0,5,4,2,1]
    if (base<clips[6].length) for (const t of cuts?[1,4,6,10,11,15]:[0,3,6,9,14]) {
      set(6,base+t,note(motif[(t+scene+bar)%8],4),t===0?.84:.6,{
        gate:cuts?.63:1.32, chance:t===9?.68:1, repeat:cuts && t===11?2:1,
      })
    }
    for (const t of (bar%2===0?[2,8,13]:[4,7,11])) {
      set(7,base+t,note(d+motif[(t+bar)%8],4),.73,{gate:t===4?2.4:1.62})
    }
  }
}

function rootOctave(p) { return p.root > 7 ? 1 : 2 }

export const serialize = project => JSON.stringify(project)

const num = (lo, hi, integer = false) => (v, path) => {
  if (!Number.isFinite(v) || v < lo || v > hi || (integer && !Number.isInteger(v)))
    throw new Error(`${path} must be ${integer ? 'an integer ' : ''}between ${lo} and ${hi}`)
}
const int = (lo,hi) => num(lo,hi,true)
const unit = num(0,1)
const signed = num(-1,1)
const db = num(-12,12)
const midi = int(0,127)
const oneOf = values => (v,path) => {
  if (!values.includes(v)) throw new Error(`Invalid ${path}, expected ${values.join(', ')}`)
}
const text = max => (s,path) => {
  if (typeof s !== 'string' || !s.trim() || s.length>max || /[\x00-\x1f\x7f]/.test(s))
    throw new Error(`${path} requires 1 to ${max} printable characters`)
}
const array = (lo,hi,item) => (xs,path) => {
  if (!Array.isArray(xs) || xs.length<lo || xs.length>hi)
    throw new Error(`${path} must have ${lo===hi?lo:lo+'–'+hi} items`)
  for (let i=0;i<xs.length;i++) item(xs[i],path+'['+i+']')
}
const object = (fields,optional={}) => (obj,path) => {
  if (!obj || Object.getPrototypeOf(obj)!==Object.prototype) throw new Error(`Invalid ${path}`)
  for (const k of Object.keys(obj)) {
    if (!Object.hasOwn(fields,k) && !Object.hasOwn(optional,k)) throw new Error(`Unknown field ${path}.${k}`)
  }
  for (const k in fields) fields[k](obj[k],path+'.'+k)
  for (const k in optional) if (Object.hasOwn(obj,k)) optional[k](obj[k],path+'.'+k)
}
const event = object({
  notes:array(1,6,midi), velocity:num(.01,1), gate:num(.1,64), chance:unit,
  repeat:int(1,8), shift:num(-.45,.45),
},{cutoff:unit,slice:int(0,15)})
function validateStep(s,path) {
  if (s === null) return
  event(s,path)
  if (new Set(s.notes).size !== s.notes.length) throw new Error('Duplicate pitch in '+path)
}
const sample = object({
  name:text(100), start:unit, end:unit, reverse:oneOf([true,false]), root:midi,
  data:(data,path) => {
    if (typeof data!=='string' || data.length>6*1024*1024 ||
        !/^data:audio\/[a-zA-Z0-9.+-]+;base64,[a-zA-Z0-9+/]+=\=?$|^data:audio\/[a-zA-Z0-9.+-]+;base64,[a-zA-Z0-9+/]+$/.test(data))
      throw new Error('Invalid sample or larger than 6 MiB encoded at '+path)
  },
},{cuts:array(15,15,unit)})
const validateTrack = object({
  name:text(24),voice:oneOf(voices),note:midi,gain:num(0,1.5),pan:signed,
  mute:oneOf([true,false]),solo:oneOf([true,false]),bus:oneOf(['A','B','THRU']),
  low:db,mid:db,high:db,cutoff:unit,resonance:unit,attack:unit,decay:num(.02,3),
  tone:unit,drive:unit,delay:unit,reverb:unit,tune:num(-24,24),
},{sample:(s,path) => {
  sample(s,path)
  if (s.cuts) {
    const bounds = [0,...s.cuts,1]
    if (bounds.slice(1).some((end,i) => end - bounds[i] < .0001))
      throw new Error('Keep sample cuts in ascending order with space between them.')
  }
  if (s.start>=s.end) throw new Error('Sample end must follow start')
}})
const clipFields = object({length:int(1,64),steps:array(1,64,validateStep)})
const validateProject = object({
  version:oneOf([1]),name:text(64),bpm:int(60,200),swing:num(0,.75),root:int(0,11),
  scale:oneOf(scales),seed:int(1,2147483646),
  master:object({gain:num(0,1.5),filter:signed,delay:num(0,.9),reverb:unit,pump:unit,drive:unit,crossfade:signed}),
  tracks:array(8,8,validateTrack),
  scenes:array(8,8,object({name:text(24),clips:array(8,8,(c,path) => {
    clipFields(c,path)
    if (c.length!==c.steps.length) throw new Error('Step count mismatch in '+path)
  })})),
  arrangement:array(1,64,object({scene:int(0,7),bars:int(1,32)},{
    tempo:array(2,2,int(40,220)),
    automation:object({}, {
      gain:array(2,2,num(0,1.5)), filter:array(2,2,signed), crossfade:array(2,2,signed),
    })
  })),
},{humanize:unit})

export function validate(project) {
  validateProject(project,'project')
  if (project.arrangement.reduce((n,part) => n+part.bars,0)>256) throw new Error('Limit the song to 256 bars')
  if (new TextEncoder().encode(serialize(project)).length > 16*1024*1024) throw new Error('Project exceeds 16 MiB')
  return project
}
