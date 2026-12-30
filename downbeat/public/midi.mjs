// Standard MIDI Files are a performance interchange format. The editable
// project (including samples, probabilities and sends) stays in JSON.
import { clip, createProject, defaults, step, validate } from './model.mjs'
import { songClock } from './sequence.mjs'

const PPQ = 960
const drumKeys = { kick: 36, snare: 38, clap: 39, hat: 42, open: 46, rim: 37, perc: 45, rumble: 35 }
const programs = { grand: 0, felt: 1, cello: 42, strings: 48, stack: 90, vowel: 53, keys: 4, bell: 10, pluck: 25, bass: 38, sub: 39, acid: 81, lead: 80, pad: 89, noise: 122 }
const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
const byte = n => clamp(Math.round(n), 0, 127)
const encoder = new TextEncoder()
const decoder = new TextDecoder()
// SMF sequencer-specific event (noncommercial ID 0x7d). Other players
// ignore it. Only restore bounded envelopes on unchanged section spans.
const signature = '\x7dDownbeat/1 '
function readEnvelope(song, tick, bytes) {
  if (bytes.length > 512 || song.envelopes.size >= 64) return
  const text = decoder.decode(bytes)
  if (!text.startsWith(signature)) return
  try {
    const {bars, automation, tempo, bpm, humanize, cycles} = JSON.parse(text.slice(signature.length))
    if (!Number.isInteger(bars) || bars < 1 || bars > 32) return
    const record = {bars}
    if (automation && Object.getPrototypeOf(automation) === Object.prototype) {
      const data = {}
      for (const [key, values] of Object.entries(automation)) {
        if (!['gain','filter','crossfade'].includes(key) || !Array.isArray(values) || values.length !== 2) return
        if (values.some(v => !Number.isFinite(v) || (key === 'gain' ? v < 0 || v > 1.5 : v < -1 || v > 1))) return
        data[key] = values
      }
      record.automation = data
    }
    if (Array.isArray(tempo) && tempo.length === 2 &&
        tempo.every(n => Number.isInteger(n) && n >= 40 && n <= 220))
      record.tempo = tempo
    if (tick === 0 && Number.isInteger(bpm) && bpm >= 60 && bpm <= 200) record.bpm = bpm
    if (tick === 0 && Number.isFinite(humanize) && humanize > 0 && humanize <= 1)
      record.humanize = humanize
    if (Array.isArray(cycles) && cycles.length <= 8 &&
        cycles.every(n => Number.isInteger(n) && n >= 1 && n <= 64))
      record.cycles = cycles
    if (record.automation || record.tempo || record.bpm || record.humanize || record.cycles) song.envelopes.set(tick,record)
  } catch {
    // Broken optional metadata does not invalidate an otherwise usable file.
  }
}

function drumVoice(note) {
  if (note === 35 || note === 36) return 'kick'
  if (note === 37) return 'rim'
  if (note === 38 || note === 40) return 'snare'
  if (note === 39) return 'clap'
  if (note === 42 || note === 44) return 'hat'
  if ([46, 49, 51, 52, 53, 55, 57, 59].includes(note)) return 'open'
  return 'perc'
}

function instrument(program, pitch) {
  if (program == null) return pitch < 47 ? 'bass' : 'keys'
  if (program === 0 || program === 2) return 'grand'
  if (program === 1) return 'felt'
  if (program === 42) return 'cello'
  if (program >= 40 && program <= 51) return 'strings'
  if (program === 52 || program === 53 || program === 54) return 'vowel'
  if (program === 90) return 'stack'
  if (program >= 8 && program <= 15) return 'bell'
  if (program >= 24 && program <= 31 || program >= 104 && program <= 111) return 'pluck'
  if (program >= 32 && program <= 39) return program === 39 ? 'sub' : 'bass'
  if (program >= 40 && program <= 55 || program >= 88 && program <= 103) return 'pad'
  if (program >= 56 && program <= 87) return program === 81 ? 'acid' : 'lead'
  if (program >= 120) return 'noise'
  return 'keys'
}

function variable(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0x0fffffff) throw new Error('Invalid MIDI time')
  const bytes = [n & 127]
  while (n >>= 7) bytes.unshift(n & 127 | 128)
  return bytes
}

function meta(type, bytes) {
  return [0xff, type, ...variable(bytes.length), ...bytes]
}

function encodeTrack(name, length, write) {
  const out = [0, ...meta(3, encoder.encode(name))]
  let tick = 0
  function at(time, ...bytes) {
    out.push(...variable(time - tick), ...bytes)
    tick = time
  }
  write(at)
  at(Math.max(length, tick), 0xff, 0x2f, 0)
  const data = new Uint8Array(8 + out.length)
  data.set(encoder.encode('MTrk'))
  new DataView(data.buffer).setUint32(4, out.length)
  data.set(out, 8)
  return data
}

// Standard MIDI tempo events describe a staircase, in microseconds per
// quarter. Use the exact integrated duration of each 1/32 beat, feeding
// rounding error forward so even a long ramp stays locked to the bar line.
// Constant sections use a single steady tempo. Native ramp endpoints travel
// separately as optional metadata, alongside the mix automation.
function tempoMap(clock) {
  const points = new Map()
  let previous
  function put(tick, us) {
    if (us !== previous) points.set(tick, us)
    previous = us
  }
  let carry = 0
  for (const {a, b, start, span} of clock.parts) {
    if (a === b) {
      put(start * PPQ / 4, Math.round(60_000_000 / a))
      continue
    }
    let before = clock.time(start)
    for (let n = 0; n < span * 8; n++) {
      const after = clock.time(start + (n + 1) / 8)
      const exact = 32_000_000 * (after - before) + carry
      const us = Math.round(exact)
      carry = exact - us
      put(start * PPQ / 4 + n * (PPQ / 32), us)
      before = after
    }
  }
  // The last held note can ring beyond the conductor's final bar. Extend
  // the final instantaneous tempo there, just as the Blood clock does.
  if (clock.variable) put(clock.ticks * PPQ / 4, Math.round(60_000_000 / clock.tempo(clock.ticks)))
  return points
}

export function exportMidi(project, events, seconds) {
  validate(project)
  const clock = songClock(project)
  const ticks = time => Math.max(0, Math.round(clock.grid(time) * PPQ / 4))
  const length = ticks(seconds)
  const solo = project.tracks.some(track => track.solo)
  const played = new Set(events.map(e => e.track))
  const lanes = project.tracks.flatMap((track, i) =>
    played.has(i) && !track.mute && (!solo || track.solo) ? [i] : [])
  const chunks = [encodeTrack(project.name, length, at => {
    const changes = tempoMap(clock).entries()
    let change = changes.next()
    function through(until) {
      while (!change.done && change.value[0] <= until) {
        const [atTick, us] = change.value
        at(atTick, ...meta(0x51, [us >> 16, us >> 8 & 255, us & 255]))
        change = changes.next()
      }
    }
    through(0)
    at(0, ...meta(0x58, [4, 2, 24, 8]))
    if (['major', 'minor'].includes(project.scale)) {
      const minor = Number(project.scale === 'minor')
      const fifths = ((project.root + minor * 3) * 7 + 5) % 12 - 5
      at(0, ...meta(0x59, [fifths & 255, minor]))
    }
    let tick = 0
    for (const { scene, bars, automation, tempo } of project.arrangement) {
      if (tick >= length) break
      through(tick)
      at(tick, ...meta(6, encoder.encode(project.scenes[scene].name)))
      const humanize = tick === 0 ? project.humanize : undefined
      const lengths = lanes.map(i => project.scenes[scene].clips[i].length)
      const cycles = bars > 4 && lengths.some(n => 64 % n) ? lengths : undefined
      if (automation || tempo || humanize || cycles || clock.variable && tick === 0) {
        const bpm = clock.variable && tick === 0 ? project.bpm : undefined
        at(tick, ...meta(0x7f, encoder.encode(signature + JSON.stringify({bars, automation, tempo, bpm, humanize, cycles}))))
      }
      tick += bars * PPQ * 4
    }
    through(length)
  })]
  for (const index of lanes) {
    const track = project.tracks[index]
    const sequence = events.filter(e => e.track === index).sort((a, b) => a.time - b.time)
    if (!sequence.length) continue
    const drum = drumKeys[track.voice]
    const channel = drum ? 9 : index
    chunks.push(encodeTrack(track.name, length, at => {
      // All GM drums share one channel, so don't let one kit piece pan or
      // attenuate the rest. Each melodic channel has its own initial mix.
      if (!drum) {
        at(0, 0xc0 | channel, programs[track.voice] ?? 0)
        at(0, 0xb0 | channel, 7, byte(track.gain * 100))
        at(0, 0xb0 | channel, 10, byte((track.pan + 1) * 63.5))
        at(0, 0xb0 | channel, 91, byte(track.reverb * 127))
      }
      const active = new Map()
      function release(key, tick) {
        at(tick, 0x80 | channel, key, 0)
        active.delete(key)
      }
      function flush(until) {
        for (const [key, tick] of [...active].sort((a, b) => a[1] - b[1])) {
          if (tick > until) break
          release(key, tick)
        }
      }
      for (const { time, duration, notes, velocity } of sequence) {
        const start = ticks(time)
        flush(start)
        const keys = drum ? [drum] : new Set(notes.map(note => byte(note + track.tune)))
        for (const key of keys) {
          // End a long gate before retriggering the same channel and pitch.
          if (active.has(key)) release(key, start)
          at(start, 0x90 | channel, key, Math.max(1, byte(velocity * 127)))
          active.set(key, Math.max(start + 1, ticks(time + duration)))
        }
      }
      flush(Infinity)
    }))
  }
  const data = new Uint8Array(14 + chunks.reduce((n, chunk) => n + chunk.length, 0))
  data.set([77, 84, 104, 100, 0, 0, 0, 6, 0, 1, 0, chunks.length, PPQ >> 8, PPQ & 255])
  let offset = 14
  for (const chunk of chunks) {
    data.set(chunk, offset)
    offset += chunk.length
  }
  return data
}

// Every read is bounded by its enclosing chunk, even for unknown metadata.
class Reader {
  constructor(bytes) {
    this.bytes = bytes
    this.pos = 0
  }
  get remaining() { return this.bytes.length - this.pos }
  take(n) {
    if (n > this.remaining) throw new Error('Truncated MIDI chunk')
    this.pos += n
    return this.bytes.subarray(this.pos - n, this.pos)
  }
  read() {
    if (!this.remaining) throw new Error('Truncated MIDI event')
    return this.bytes[this.pos++]
  }
  data() {
    const n = this.read()
    if (n >= 128) throw new Error('Invalid MIDI data byte')
    return n
  }
  number(size) {
    return this.take(size).reduce((n, b) => n * 256 + b, 0)
  }
  variable() {
    let n = 0
    for (let i = 0; i < 4; i++) {
      const b = this.read()
      n = n * 128 + (b & 127)
      if (b < 128) return n
    }
    throw new Error('MIDI variable integer longer than four bytes')
  }
}

function label(text, max) {
  return text.replace(/[\x00-\x1f\x7f]/gu, ' ').trim().slice(0, max).trim()
}

function readMeta(song, track, tick, type, bytes) {
  if (type === 0x7f) return readEnvelope(song, tick, bytes)
  if (type === 3 || type === 6) {
    const name = label(decoder.decode(bytes.subarray(0, 256)), 24)
    if (type === 3) track.name = name
    else if (name) song.markers.set(tick, name)
  } else if (type === 0x51) {
    if (bytes.length !== 3) throw new Error('Invalid MIDI tempo')
    const us = new Reader(bytes).number(3)
    if (!us) throw new Error('Invalid MIDI tempo')
    song.tempos.set(tick, us)
    if (tick === 0) song.tempo = us
  } else if (type === 0x58 && (bytes[0] !== 4 || bytes[1] !== 2)) {
    song.warnings.add('Meter was mapped to 4/4 without stretching the beats.')
  } else if (type === 0x59 && tick === 0 && bytes.length === 2) {
    const fifths = bytes[0] > 127 ? bytes[0] - 256 : bytes[0]
    if (Math.abs(fifths) <= 7 && bytes[1] <= 1) {
      song.key = { root: (fifths * 7 + 60 - 3 * bytes[1]) % 12, scale: bytes[1] ? 'minor' : 'major' }
    }
  }
}

function readTrack(reader, song) {
  const track = { name: '', channels: new Map() }
  const before = song.lanes.length
  let tick = 0
  let running = 0
  let ended = false
  while (reader.remaining) {
    if (++song.messages > 300_000) throw new Error('Too many MIDI events')
    tick += reader.variable()
    let status = reader.read()
    if (status < 128) {
      if (!running) throw new Error('Missing MIDI running status')
      reader.pos--
      status = running
    }
    running = status < 0xf0 ? status : 0
    if (status === 0xff) {
      const type = reader.data()
      const bytes = reader.take(reader.variable())
      if (type === 0x2f) {
        if (bytes.length) throw new Error('Invalid MIDI end-of-track event')
        ended = true
        break
      }
      readMeta(song, track, tick, type, bytes)
      continue
    }
    if (status === 0xf0 || status === 0xf7) {
      reader.take(reader.variable())
      continue
    }
    if (status >= 0xf0) throw new Error('Unexpected MIDI system event')
    const channel = status & 15
    const kind = status >> 4
    const a = reader.data()
    const b = kind === 12 || kind === 13 ? 0 : reader.data()
    if (!track.channels.has(channel)) {
      track.channels.set(channel, { held: new Map(), pedal: false, mix: {}, lanes: new Map() })
    }
    const state = track.channels.get(channel)
    if (kind === 12) {
      if (state.lanes.size) song.warnings.add('Instrument changes inside a track were ignored.')
      else state.program = a
    } else if (kind === 11 && [64, 120, 123].includes(a)) {
      // All Notes Off (123) honours sustain. All Sound Off (120) cuts
      // immediately. Releasing the pedal only ends notes whose keys are up.
      if (a === 64) state.pedal = b >= 64
      for (const [key, note] of state.held) {
        if (a === 64 && (state.pedal || !note.sustained)) continue
        if (a === 123 && state.pedal) note.sustained = true
        else {
          note.end = tick
          state.held.delete(key)
        }
      }
    } else if (kind === 11 && tick === 0 && [7, 10, 91].includes(a)) {
      if (a === 7) state.mix.gain = b / 100
      if (a === 10) state.mix.pan = (b - 64) / (b < 64 ? 64 : 63)
      if (a === 91) state.mix.reverb = b / 127
    } else if (kind === 8 || kind === 9) {
      const prev = state.held.get(a)
      const on = kind === 9 && b > 0
      if (prev) {
        if (!on && state.pedal) prev.sustained = true
        else {
          prev.end = tick
          state.held.delete(a)
        }
      }
      if (!on) continue
      const drum = channel === 9 ? drumVoice(a) : null
      if (!state.lanes.has(drum)) {
        const lane = { track, drum, mix: state.mix, program: state.program, notes: [] }
        state.lanes.set(drum, lane)
        song.lanes.push(lane)
      }
      const note = { pitch: a, velocity: b, start: tick }
      state.lanes.get(drum).notes.push(note)
      state.held.set(a, note)
    } else {
      song.warnings.add('Pitch bends, pressure and controller automation were skipped.')
    }
  }
  if (!ended) song.warnings.add('A track had no end marker. Its final event was used.')
  for (const state of track.channels.values()) {
    for (const note of state.held.values()) {
      if (!note.sustained) song.warnings.add('Unclosed notes were ended at the track boundary.')
      note.end = Math.max(tick, note.start + song.ppq / 4)
      song.end = Math.max(song.end, note.end)
    }
  }
  track.single = song.lanes.length === before + 1
  if (before === 0 && !song.lanes.length) song.conductor = tick
  song.end = Math.max(song.end, tick)
}

function readSong(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 16 * 1024 * 1024)
    throw new Error('Expected a MIDI file up to 16 MiB')
  const reader = new Reader(bytes)
  if (reader.number(4) !== 0x4d546864) throw new Error('Missing MIDI header')
  const header = new Reader(reader.take(reader.number(4)))
  const format = header.number(2)
  const count = header.number(2)
  const ppq = header.number(2)
  if (format > 1 || !count || count > 256 || format === 0 && count !== 1)
    throw new Error('Expected MIDI format 0 or 1 with up to 256 tracks')
  if (!ppq || ppq >= 0x8000) throw new Error('MIDI import needs pulses per quarter note (PPQ) timing')
  const song = { warnings: new Set(), lanes: [], markers: new Map(), envelopes: new Map(), tempos: new Map(), ppq, messages: 0, end: 0 }
  let tracks = 0
  while (tracks < count) {
    const type = reader.number(4)
    const chunk = reader.take(reader.number(4))
    if (type !== 0x4d54726b) continue
    readTrack(new Reader(chunk), song)
    tracks++
  }
  if (!song.lanes.length) throw new Error('The MIDI file contains no notes')
  // A final held note may end after the conductor track's last full bar.
  // Keep the gate without introducing an extra bar of silence at loop time.
  if (song.conductor && song.conductor < song.end && song.conductor % (ppq * 4) === 0 &&
      song.lanes.every(lane => lane.notes.at(-1).start < song.conductor) &&
      song.lanes.some(lane => lane.notes.some(n => n.end === song.end))) {
    song.end = song.conductor
  }
  return song
}

function selectLanes(song) {
  const lanes = song.lanes.filter(l => l.notes[0].start < 256 * 4 * song.ppq)
  if (!lanes.length) throw new Error('No MIDI notes in the first 256 bars')
  if (lanes.length <= 8) return lanes
  // Retain the core beat and leave room for harmony before ranking by density.
  const ranked = [...lanes].sort((a, b) => b.notes.length - a.notes.length)
  const selected = new Set(ranked.filter(l => !l.drum).slice(0, 3))
  for (const voice of ['kick', 'snare', 'hat']) {
    const lane = ranked.find(l => l.drum === voice)
    if (lane) selected.add(lane)
  }
  for (const lane of ranked) {
    if (selected.size === 8) break
    selected.add(lane)
  }
  song.warnings.add(`Kept 8 of ${lanes.length} instrument lanes, prioritizing the beat and busiest parts.`)
  return lanes.filter(lane => selected.has(lane))
}

// Recover evenly spaced subdivisions before rounding onsets to sixteenths.
// Stay conservative around chords and tuplets that span multiple steps.
function ratchet(song, notes, first, index) {
  const head = notes[first]
  const next = notes[first + 1]
  if (!next || next.pitch !== head.pitch) return 1
  const width = song.ppq / 4
  const spacing = next.start - head.start
  // Swing can lengthen even steps or shorten odd ones by up to 37.5%.
  // Accept a swung group only when its spacing AND velocity envelope match.
  for (let count = 2; count <= 8 && first + count <= notes.length; count++) {
    if (Math.abs(spacing - width / count) > 1 + 0.375 * width / count) continue
    const tail = notes[first + count - 1]
    const interval = (tail.start - head.start) / (count - 1)
    let aligned = true, decay = true, straight = true
    for (let i = 1; i < count; i++) {
      const hit = notes[first + i]
      const delta = hit.start - head.start
      if (hit.pitch !== head.pitch || Math.abs(delta - interval * i) > 1) aligned = false
      if (Math.abs(delta - width * i / count) > 1) straight = false
      if (Math.abs(hit.velocity - head.velocity * (1 - 0.34 * i / count)) > 1) decay = false
    }
    if (!aligned || interval <= 0) continue
    if (!straight) {
      if (!decay || head.velocity < 20 || (interval < width / count) !== (index % 2 === 1)) continue
      song.warnings.add('Swing on ratchets was approximated by shifting the group.')
    }
    if (!decay) song.warnings.add('Fast repeated notes use the sequencer’s ratchet envelope.')
    return count
  }
  return 1
}

function writeLane(song, lane, track, bars) {
  const mid = lane.notes.map(n => n.pitch).sort((a, b) => a - b)[Math.floor(lane.notes.length / 2)]
  track.voice = lane.drum ?? instrument(lane.program, mid)
  const [baseNote, decay] = defaults[track.voice]
  track.note = lane.drum ? baseNote : mid
  const voiceName = track.voice[0].toUpperCase() + track.voice.slice(1)
  track.name = lane.track.name && (!lane.drum || lane.track.single) ? lane.track.name : voiceName
  // The empty template contains a drum kit, filters and stereo placement.
  // Do not inherit those settings just because a channel fell into that slot.
  Object.assign(track, {
    decay, pan:0, gain:lane.drum ? 0.75 : 0.6, bus:'THRU', attack:0, drive:0.08,
    delay:0, reverb:0.05, cutoff:1, resonance:0.08, tone:0.53,
  }, lane.mix)
  const steps = Array(bars * 16).fill(null)
  for (let i = 0; i < lane.notes.length; i++) {
    const { start, pitch, velocity } = lane.notes[i]
    const position = start * 4 / song.ppq
    if (position >= steps.length) break
    const index = Math.min(steps.length - 1, Math.round(position))
    // Subtract in integer ticks before division. Identical offsets must be
    // bit-identical even hundreds of bars apart for loop detection to work.
    const offset = (start * 4 - index * song.ppq) / song.ppq
    const shift = clamp(offset, -0.45, 0.45)
    const repeat = steps[index] ? 1 : ratchet(song, lane.notes, i, index)
    i += repeat - 1
    // Retriggering the pitch may have cut the earlier gates short.
    const tail = lane.notes[i]
    const duration = (tail.end - tail.start) * 4 * repeat / song.ppq
    const gate = clamp(duration, 0.1, repeat === 1 ? 64 : 1)
    if (shift !== offset || gate !== duration)
      song.warnings.add('Some note offsets or gates were clipped to the step limits.')
    const note = lane.drum ? track.note : pitch
    const level = Math.max(0.01, velocity / 127)
    const hit = steps[index]
    if (!hit) {
      steps[index] = step(note, { velocity: level, gate, shift, repeat })
    } else if (!hit.notes.includes(note) && hit.notes.length < 6) {
      // One step shares timing and dynamics across its chord.
      if (hit.shift !== shift || hit.gate !== gate || hit.velocity !== level || hit.repeat !== 1)
        song.warnings.add('Notes sharing a step use one onset, velocity and gate.')
      hit.notes.push(note)
      hit.gate = Math.max(hit.gate, gate)
      hit.velocity = Math.max(hit.velocity, level)
    } else {
      song.warnings.add('Repeated pitches and chords over six notes were simplified.')
    }
  }
  return steps
}

// A page may contain up to four bars. Compact repeating lanes independently,
// so that a four-bar melody can play over a one-bar drum loop.
function pageClips(lanes, start, count) {
  return Array.from({ length: 8 }, (_, i) => {
    if (!lanes[i]) return clip()
    const steps = lanes[i].slice(start * 16, (start + count) * 16)
    for (let length = 16; length < steps.length; length += 16) {
      if (steps.length % length) continue
      if (steps.every((s, j) => JSON.stringify(s) === JSON.stringify(steps[j % length])))
        return { length, steps: steps.slice(0, length) }
    }
    return { length: steps.length, steps }
  })
}

// A performed loop can vary slightly on each pass due to chance hits.
// Only merge adjacent unmarked repeats as a last resort. Never merge a
// changed pitch, a part entering/leaving, or more than 15% changed hits.
// For humanized exports, first ignore bounded differences between two
// performances of the same gesture (up to 30 ms at 220 BPM plus one PPQ
// pulse of rounding). This is a packing hint, not a second humanize pass.
function variation(a, b, amount = 0) {
  let total = 0, changed = 0
  for (let i = 0; i < 8; i++) {
    const x = a[i].steps, y = b[i].steps
    if (x.some(Boolean) !== y.some(Boolean)) return false
    for (let j = 0; j < 64; j++) {
      const u = x[j % x.length], v = y[j % y.length]
      if (!u && !v) continue
      if (u && v && u.notes.join() !== v.notes.join()) return false
      const sameGesture = amount && u && v && u.repeat === v.repeat &&
        Math.abs(u.shift-v.shift) <= .44 * amount + .005 &&
        Math.abs(u.velocity-v.velocity) <= .12 * amount + 1/127 &&
        Math.abs(u.gate-v.gate) <= .25 * amount + .01
      if (!sameGesture && JSON.stringify(u) !== JSON.stringify(v)) changed++
      total++
    }
  }
  return total >= 16 && changed <= 0.15 * total
}

// A seven-step line has a different phase on every four-bar page. Only
// use the length hint after checking the performed pitches across the
// marked section. No notes come from metadata. Keep the first played
// occurrence in each slot, allowing sparse omissions from probability.
function cyclePages(song, lanes, bars) {
  const pages = new Map()
  for (const [tick, {bars:count, cycles}] of song.envelopes) {
    const start = tick / (4 * song.ppq)
    if (!cycles || cycles.length !== lanes.length || !Number.isInteger(start) ||
        count <= 4 || count % 4 || start + count > bars || !song.markers.has(tick)) continue
    if (Array.from({length:count-1}, (_,i)=>tick+(i+1)*4*song.ppq).some(t=>song.markers.has(t))) continue
    for (const [i,length] of cycles.entries()) {
      if (64 % length === 0) continue
      const played = lanes[i].slice(start*16, (start+count)*16)
      const pattern = clip(length)
      let total = 0, missing = 0, valid = true
      for (const [j,hit] of played.entries()) {
        if (!hit) continue
        const source = pattern.steps[j % length] ??= hit
        if (hit.notes.join() !== source.notes.join() || hit.repeat !== source.repeat ||
            Math.abs(hit.velocity-source.velocity) > .22 || Math.abs(hit.gate-source.gate) > .5) {
          valid = false
          break
        }
      }
      if (!valid) continue
      for (const [j,hit] of played.entries()) {
        if (!pattern.steps[j % length]) continue
        total++
        if (!hit) missing++
      }
      if (!total || missing > .15 * total) continue
      for (let page = start; page < start + count; page += 4) {
        if (!pages.has(page)) pages.set(page, new Map())
        pages.get(page).set(i, pattern)
      }
    }
  }
  return pages
}

function arrange(song, lanes, bars, size, useMarkers, fold = false) {
  const scenes = []
  const ids = new Map()
  const arrangement = []
  const marker = bar => song.markers.get(bar * 4 * song.ppq)
  const cycles = fold ? cyclePages(song, lanes, bars) : null
  let start = 0
  let folded = false
  while (start < bars) {
    let count = 1
    while (count < size && start + count < bars && !(useMarkers && marker(start + count))) count++
    const clips = pageClips(lanes, start, count)
    if (cycles?.has(start)) {
      for (const [lane, pattern] of cycles.get(start)) clips[lane] = pattern
      folded = true
    }
    const key = JSON.stringify(clips)
    const prev = arrangement.at(-1)
    let scene = ids.get(key)
    if (scene == null && fold && !marker(start) && count === 4 && prev?.bars % 4 === 0 &&
        variation(scenes[prev.scene].clips, clips, song.envelopes.get(0)?.humanize)) {
      scene = prev.scene
      folded = true
    }
    if (scene == null) {
      if (scenes.length === 8) break
      scene = scenes.length
      ids.set(key, scene)
      scenes.push({ name: marker(start) ?? `Bar ${start + 1}`, clips })
    }
    if (prev?.scene === scene && prev.bars + count <= 32 && !(useMarkers && marker(start))) prev.bars += count
    else if (arrangement.length < 64) arrangement.push({ scene, bars: count })
    else break
    start += count
  }
  return { scenes, arrangement, covered: start, folded }
}

// Restore the editable conductor only if its standard tempo events still
// agree. A DAW may edit them while leaving old Downbeat metadata intact.
function restoreConductor(song, project) {
  const entries = [...song.envelopes]
  if (!entries.some(([, m]) => m.tempo)) return false
  const bpm = song.envelopes.get(0)?.bpm ?? project.bpm
  // Markers identify starts of sections without per-section metadata.
  if (song.ppq !== PPQ || !song.markers.has(0)) return false
  const ranges = []
  const starts = [...song.markers.keys()].filter(t => t < song.end).sort((a,b) => a-b)
  if (starts.length > 64) return false
  for (const [i, start] of starts.entries()) {
    const bars = ((starts[i + 1] ?? song.end) - start) / (4 * PPQ)
    const record = song.envelopes.get(start)
    if (!Number.isInteger(bars) || bars < 1 || bars > 32 || record && record.bars !== bars) return false
    ranges.push({bars, tempo:record?.tempo})
  }
  if (entries.some(([tick]) => !song.markers.has(tick))) return false
  const expected = tempoMap(songClock({bpm, arrangement:ranges}))
  if (expected.size !== song.tempos.size) return false
  for (const [t, us] of expected) if (song.tempos.get(t) !== us) return false
  project.bpm = bpm
  return true
}

export function importMidi(bytes, name = 'MIDI') {
  const song = readSong(bytes)
  const project = createProject('empty')
  project.name = label(name.replace(/\.mid(i)?$/i, ''), 64) || 'MIDI'
  const tempo = 60_000_000 / (song.tempo ?? 500_000)
  project.bpm = clamp(Math.round(tempo), 60, 200)
  const native = restoreConductor(song, project)
  if (!native && Math.abs(project.bpm - tempo) > 0.001) song.warnings.add(`Opening tempo adjusted to ${project.bpm} BPM.`)
  project.swing = 0 // Performance timing is already in the note offsets.
  Object.assign(project, song.key)
  const bars = clamp(Math.ceil(song.end / (song.ppq * 4)), 1, 256)
  if (song.end > song.ppq * 4 * 256) song.warnings.add('Only the first 256 bars were considered.')
  // Preserve external bar-aligned tempo changes whenever the arrangement
  // has room. Unaligned changes cannot be represented by section endpoints.
  const barTempo = new Map()
  if (!native) {
    for (const [tick, us] of song.tempos) {
      if (!tick) continue
      const bar = tick / (4 * song.ppq)
      const rate = 60_000_000 / us
      const rounded = clamp(Math.round(rate), 40, 220)
      if (!Number.isInteger(bar)) {
        song.warnings.add('Tempo changes inside a bar were skipped.')
        continue
      }
      if (tick >= song.end) continue
      if (Math.abs(rounded - rate) > 0.001) song.warnings.add('Some tempo changes were rounded or limited to 40–220 BPM.')
      barTempo.set(bar, rounded)
      if (!song.markers.has(tick)) song.markers.set(tick, 'Bar ' + (bar + 1))
    }
  }
  const lanes = selectLanes(song).map((lane, i) => writeLane(song, lane, project.tracks[i], bars))
  let result = arrange(song, lanes, bars, 4, true)
  // A different phrase size can encode repeated material without any loss.
  for (const size of [4, 2, 3, 1]) {
    if (result.covered === bars) break
    if (size === 4 && !song.markers.size) continue
    const packed = arrange(song, lanes, bars, size, false)
    if (packed.covered > result.covered) result = packed
  }
  if (result.covered < bars && song.markers.size) {
    const packed = arrange(song, lanes, bars, 4, true, true)
    if (packed.covered > result.covered) result = packed
  }
  if (result.folded) song.warnings.add('Minor variations in repeated four-bar phrases were folded to retain more bars.')
  if (result.covered < bars) song.warnings.add(`Imported the first ${result.covered} bars that fit in eight scenes.`)
  Object.assign(project.scenes, result.scenes)
  let start = 0
  let restored = 0
  let external
  let restoredTempo = 0
  for (const part of result.arrangement) {
    const envelope = song.envelopes.get(start * 4 * song.ppq)
    if (envelope && envelope.bars === part.bars) {
      if (envelope.automation) part.automation = envelope.automation
      if (native && envelope.tempo) part.tempo = envelope.tempo
      restored++
    }
    if (barTempo.has(start)) {
      external = barTempo.get(start)
      restoredTempo++
    }
    if (external && external !== project.bpm) part.tempo = [external, external]
    start += part.bars
  }
  if (restoredTempo !== barTempo.size) song.warnings.add('Some tempo changes could not be matched to the new sections.')
  if (restored < song.envelopes.size) song.warnings.add('Some automation could not be matched to the new sections.')
  project.arrangement = result.arrangement
  return { project: validate(project), warnings: [...song.warnings] }
}

// Call only in response to a user gesture. Listeners are private to this
// connection, including when a second app uses the same input.
export async function connectMidi(onNote, onStatus = () => {}) {
  if (!globalThis.navigator?.requestMIDIAccess)
    throw new Error('Web MIDI needs a supported browser on HTTPS or localhost.')
  const access = await navigator.requestMIDIAccess({ sysex: false })
  const connected = new Map()
  function detach(port) {
    port.removeEventListener('midimessage', message)
    const openedHere = connected.get(port)
    connected.delete(port)
    // Registering a message listener implicitly opens a Web MIDI input.
    // An unplugged device may already be gone before close() resolves.
    if (openedHere) port.close().catch(() => {})
  }
  function message({ data }) {
    if (data.length !== 3) return
    const [status, note, value] = data
    const kind = status & 0xf0
    if (kind !== 0x80 && kind !== 0x90) return
    const off = kind === 0x80 || value === 0
    onNote({ note, velocity: off ? 0 : value / 127, channel: status & 15, off })
  }
  function sync() {
    const inputs = new Set([...access.inputs.values()].filter(p => p.state === 'connected'))
    for (const port of connected.keys()) if (!inputs.has(port)) detach(port)
    for (const port of inputs) {
      if (connected.has(port)) continue
      connected.set(port, port.connection === 'closed')
      port.addEventListener('midimessage', message)
    }
    onStatus({ inputs: [...connected.keys()].map(port => port.name || 'MIDI input') })
  }
  function disconnect() {
    access.removeEventListener('statechange', sync)
    for (const port of connected.keys()) detach(port)
  }
  access.addEventListener('statechange', sync)
  try {
    sync()
    return disconnect
  } catch (error) {
    disconnect()
    throw error
  }
}
