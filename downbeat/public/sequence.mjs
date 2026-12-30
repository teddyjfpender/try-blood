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

// A project can be edited in place between scheduler callbacks. Cache only
// numeric boundaries and recheck tempo endpoints before reusing the clock.
// No giant per-sample tables, even for a 256-bar performance.
const clocks = new WeakMap()
export function songClock(project) {
  const {bpm, arrangement} = project
  const previous = clocks.get(project)
  if (previous && previous.bpm === bpm && previous.parts.length === arrangement.length &&
      arrangement.every(({bars, tempo}, i) => {
        const part = previous.parts[i]
        return part.span === 16 * bars && part.a === (tempo?.[0] ?? bpm) && part.b === (tempo?.[1] ?? bpm)
      })) return previous

  const step = duration(project)
  let ticks = 0, seconds = 0, slowest = bpm, variable = false
  const parts = arrangement.map(({bars, tempo}) => {
    const [a,b] = tempo ?? [bpm, bpm]
    const span = bars * 16
    const start = ticks, time = seconds
    slowest = Math.min(slowest, a, b)
    variable ||= a !== bpm || b !== bpm
    ticks += span
    seconds += blood.db_seconds(a, b, span, span)
    return {a, b, span, start, time, end: ticks, until: seconds}
  })
  if (!variable) seconds = ticks * step

  function find(value, key) {
    let lo = 0, hi = parts.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (value >= parts[mid][key]) lo = mid + 1
      else hi = mid
    }
    return parts[lo]
  }

  // Extrapolate at the ends to time pickups and releases crossing the
  // final bar. At a discontinuity the incoming section owns the beat.
  function time(tick) {
    if (!variable) return tick * step
    if (tick <= 0) return tick * (15 / parts[0].a)
    if (tick >= ticks) return seconds + (tick - ticks) * (15 / parts.at(-1).b)
    const part = find(tick, 'end')
    return part.time + blood.db_seconds(part.a, part.b, part.span, tick - part.start)
  }
  function grid(sec) {
    if (!variable) return sec / step
    if (sec <= 0) return sec * (parts[0].a / 15)
    if (sec >= seconds) return ticks + (sec - seconds) * (parts.at(-1).b / 15)
    const part = find(sec, 'until')
    return part.start + blood.db_grid(part.a, part.b, part.span, sec - part.time)
  }
  function tempo(tick) {
    if (!variable) return bpm
    const part = find(tick, 'end')
    return blood.db_bpm(part.a, part.b, part.span, tick - part.start)
  }
  // For a dotted eighth echo, read audio from exactly three sixteenths
  // before this tick. This keeps taps moving smoothly through a ramp.
  function sync(tick) {
    if (variable) return {bpm:tempo(tick), delay:time(tick)-time(tick-3)}
  }
  const clock = {bpm, ticks, parts, seconds, variable, slowest, time, grid, tempo, sync}
  clocks.set(project, clock)
  return clock
}

export const secondsAt = (p, tick) => songClock(p).time(tick)
export const tickAt = (p, seconds) => songClock(p).grid(seconds)
export const songSeconds = p => songClock(p).seconds
export const tempoAt = (p, tick) => songClock(p).tempo(tick)

// The callback receives offsets relative to the unswung grid tick. The
// score tick can differ from the source tick during a live beat repeat.
// A scene uses the project BPM. The arrangement follows the conductor.
export function eventsAt(p, tick, track, scene, local, emit, clock = null, scoreTick = tick) {
  const clip = p.scenes[scene].clips[track]
  const s = clip.steps[local % clip.length]
  if (!s || !blood.db_hit(p.seed, tick, track, scene, s.chance)) return
  const unit = duration(p)
  const feel = p.humanize ? blood.db_feel(p.seed, tick, track, p.humanize) : 0
  const velocity = p.humanize ? blood.db_touch(p.seed, tick, track, p.humanize, s.velocity) : s.velocity
  const gate = s.repeat === 1 ? s.gate : Math.min(1, s.gate) / s.repeat
  const start = clock?.variable ? clock.time(scoreTick) : tick * unit
  for (let i = 0; i < s.repeat; i++) {
    let time, length
    if (clock?.variable) {
      // At 15 BPM a sixteenth is one second, so db_clock yields the
      // fractional score position directly. Integrate both gate endpoints.
      const onset = scoreTick - tick + blood.db_clock(tick, 15, p.swing, s.shift, s.repeat, i)
      const absolute = clock.time(onset)
      time = absolute - start
      length = clock.time(onset + gate) - absolute
    } else {
      time = blood.db_clock(tick, p.bpm, p.swing, s.shift, s.repeat, i) - start
      length = unit * gate
    }
    emit({
      time: time + feel, track, notes: s.notes, duration: length,
      velocity: velocity * (1 - i * 0.34 / s.repeat),
      cutoff: s.cutoff, slice: s.slice,
    })
  }
}

export function render(project, scene = null) {
  const clock = scene === null ? songClock(project) : null
  const ticks = clock ? clock.ticks : sceneBars(project, scene) * 16
  const unit = duration(project)
  const seconds = clock ? clock.seconds : ticks * unit
  const events = []
  for (let tick = 0; tick < ticks; tick++) {
    const pos = clock ? position(project, tick) : {scene, local: tick}
    const start = clock ? clock.time(tick) : tick * unit
    for (let track = 0; track < 8; track++) {
      eventsAt(project, tick, track, pos.scene, pos.local, event => {
        event.time = Math.max(0, event.time + start)
        if (event.time < seconds) events.push(event)
      }, clock)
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
