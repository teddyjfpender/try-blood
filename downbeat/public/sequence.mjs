// One deterministic score for realtime playback, the agent and file export.
// No clock, browser or audio state lives in the Blood module.
let loading
let blood
export function loadBlood() {
  return loading ??= (async () => {
    const url = new URL('./downbeat.wasm', import.meta.url)
    const bytes = url.protocol === 'file:' && typeof process !== 'undefined'
      ? await (await import('node:fs/promises')).readFile(url)
      : await (await fetch(url)).arrayBuffer()
    const { instance } = await WebAssembly.instantiate(bytes)
    blood = instance.exports
    blood.__wasm_call_ctors?.()
    return blood
  })()
}

export const scales = ['minor', 'major', 'dorian', 'pentatonic', 'chromatic']
export const pitchNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const pitchName = n => pitchNames[n % 12] + (Math.floor(n / 12) - 1)
export const scaleNote = (project, degree, octave = 3) =>
  blood.db_note(project.root, scales.indexOf(project.scale), degree, octave)
export const euclidean = (length, hits, rotation = 0) =>
  Array.from({length}, (_, i) => Boolean(blood.db_pulse(length, hits, rotation, i)))
export function transpose(clip, semitones) {
  const result = structuredClone(clip)
  for (const s of result.steps) {
    if (s) s.notes = [...new Set(s.notes.map(n => blood.db_pitch(n, semitones)))]
  }
  return result
}

// Cached shared scratch space is held only for the lifetime of the module.
// The audio engine can grow memory, so views must never outlive a call.
let address
export function position(project, tick) {
  address ??= blood.blood_alloc(64, 16) >>> 0
  if (!address) throw new Error('Blood could not allocate the arrangement buffer')
  const bars = new Uint8Array(blood.memory.buffer, address, 64)
  const entries = project.arrangement
  for (let i = 0; i < entries.length; i++) bars[i] = entries[i].bars
  const encoded = blood.db_position(address, entries.length, tick)
  if (encoded < 0) return null
  const section = encoded >> 10
  return {section, scene: entries[section].scene, local: encoded & 1023}
}

export const duration = p => 15 / p.bpm
export const totalBars = p => p.arrangement.reduce((v, part) => v + part.bars, 0)
export const sceneBars = (p, i) => Math.ceil(Math.max(...p.scenes[i].clips.map(c => c.length)) / 16)

// The callback receives offsets relative to the unswung grid tick. Keep this
// stateless so the scheduler and export don't diverge when clips are queued.
export function eventsAt(p, tick, track, scene, local, emit) {
  const clip = p.scenes[scene].clips[track]
  const s = clip.steps[local % clip.length]
  if (!s || !blood.db_hit(p.seed, tick, track, scene, s.chance)) return
  const unit = duration(p)
  for (let i = 0; i < s.repeat; i++) {
    const time = blood.db_clock(tick, p.bpm, p.swing, s.shift, s.repeat, i) - tick * unit
    const gate = s.repeat === 1 ? s.gate : Math.min(1, s.gate) / s.repeat
    emit({
      time, track, notes: s.notes, duration: unit * gate,
      velocity: s.velocity * (1 - i * 0.34 / s.repeat),
      cutoff: s.cutoff, slice: s.slice,
    })
  }
}

export function render(project, scene = null) {
  const ticks = (scene === null ? totalBars(project) : sceneBars(project, scene)) * 16
  const unit = duration(project)
  const seconds = ticks * unit
  const events = []
  for (let tick = 0; tick < ticks; tick++) {
    const pos = scene === null ? position(project, tick) : {scene, local: tick}
    for (let track = 0; track < 8; track++) {
      eventsAt(project, tick, track, pos.scene, pos.local, event => {
        event.time = Math.max(0, event.time + tick * unit)
        if (event.time < seconds) events.push(event)
      })
    }
  }
  events.sort((a,b) => a.time - b.time || a.track - b.track)
  return {events, seconds}
}

export const automatedKeys = ['gain', 'filter', 'crossfade']

export function automationAt(project, tick) {
  const pos = position(project,tick)
  const item = pos && project.arrangement[pos.section]
  const values = {}
  for (const key of automatedKeys) {
    const range = item?.automation?.[key]
    values[key] = range
      ? blood.db_ramp(range[0], range[1], pos.local, 16*item.bars)
      : project.master[key]
  }
  return values
}
