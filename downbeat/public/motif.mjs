// Transform written sixteenths before the performance clock applies swing,
// tempo and Feel. The caller can keep the source as one complete undo step.
import {loadBlood, pitchName, scaleNote, scales} from './sequence.mjs'

await loadBlood()

export const ops = [
  ['degreeUp', 'Scale step ↑'], ['degreeDown', 'Scale step ↓'],
  ['mirror', 'Mirror in scale'], ['retrograde', 'Retrograde'],
  ['augment', 'Twice as long'], ['diminish', 'Half as long'],
  ['answer', 'Offbeat answer'], ['breathe', 'Rest before beat'],
]

function guard(ok, message) {
  if (!ok) throw new RangeError(message)
}
const midi = n => Number.isInteger(n) && n >= 0 && n <= 127
const wrap = (i,n) => ((i % n) + n) % n
const clean = x => Math.round(x * 1e12) / 1e12 || 0

function copy(clip) {
  const n = clip?.length
  guard(Number.isInteger(n) && n >= 1 && n <= 64 &&
    Array.isArray(clip.steps) && clip.steps.length === n, 'Choose a clip with 1–64 steps.')
  const steps = Array.from(clip.steps, s => {
    if (s === null) return null
    guard(Array.isArray(s?.notes) && s.notes.length >= 1 && s.notes.length <= 6 &&
      Array.from(s.notes).every(midi) && new Set(s.notes).size === s.notes.length,
      'Each onset needs one to six distinct MIDI pitches.')
    guard(Number.isFinite(s.gate) && s.gate >= .1 && s.gate <= 64 &&
      Number.isFinite(s.shift) && Math.abs(s.shift) <= .45 &&
      Number.isInteger(s.repeat) && s.repeat >= 1 && s.repeat <= 8 &&
      Number.isFinite(s.velocity) && s.velocity >= .01 && s.velocity <= 1,
      'Check the selected clip’s note lengths, timing and touch.')
    return {...s, notes:s.notes.slice()}
  })
  guard(steps.some(Boolean), 'Draw a note first.')
  return {length:n, steps}
}

// Build an ordered MIDI ladder from one safe, unclipped octave in Blood.
// Working on indices preserves diatonic intervals through octave changes.
function ladder(project) {
  guard(midi(project?.root) && project.root <= 11 && scales.includes(project.scale),
    'Choose a key and scale first.')
  const classes = new Set(Array.from({length:12}, (_,i) => scaleNote(project, i, 3) % 12))
  const pitches = Array.from({length:128}, (_,n) => n).filter(n => classes.has(n % 12))
  const degree = note => {
    const i = pitches.indexOf(note)
    guard(i >= 0, pitchName(note) + ' is outside the key. Try Fit scale first.')
    return i
  }
  const pitch = i => {
    guard(i >= 0 && i < pitches.length, 'That would exceed the MIDI range. Move the clip an octave first.')
    return pitches[i]
  }
  return {degree, pitch, fifth:classes.size === 5 ? 3 : classes.size === 12 ? 7 : 4}
}

// A ratchet is one onset whose repeated attacks share a fixed subdivision.
// The last attack's release determines its retrograde start.
const span = s => s.repeat === 1 ? s.gate : (s.repeat - 1 + Math.min(1,s.gate)) / s.repeat

function retime(source, op) {
  const factor = op === 'augment' ? 2 : op === 'diminish' ? .5 : 1
  const length = source.length * factor
  guard(length <= 64, 'Choose a clip of 32 steps or fewer to double its length.')
  guard(Number.isInteger(length), 'An even number of steps is required to halve the clip.')
  const steps = Array(length).fill(null)
  for (const [i,s] of source.steps.entries()) {
    if (!s) continue
    const at = i + s.shift
    const target = factor === 1 ? length - at - span(s) : at * factor
    const nearest = Math.round(target)
    const slot = wrap(nearest, length)
    guard(!steps[slot], 'Two attacks would meet at step ' + (slot + 1) + '. Move one first.')
    guard(factor === 1 || s.repeat === 1, 'Remove repeats before scaling time.')
    s.shift = clean(target - nearest)
    s.gate *= factor
    guard(Math.abs(s.shift) <= .45, 'Step ' + (i + 1) + ' would fall between steps. Adjust its nudge or gate first.')
    guard(s.gate >= .1 && s.gate <= 64, 'The new gate would fall outside 0.1–64 steps.')
    steps[slot] = s
  }
  return {length, steps}
}

// Copy the chosen pulse every quarter, answering one eighth later. Fill
// rests only. The source list is fixed before any answer is written.
function answer(out, project, index) {
  const {degree, pitch, fifth} = ladder(project)
  let added = 0
  for (let i = index % 4; i + 2 < out.length; i += 4) {
    const s = out.steps[i]
    if (!s || out.steps[i+2]) continue
    out.steps[i+2] = {
      ...s, notes:s.notes.map(n => pitch(degree(n) + fifth)),
      velocity:Math.max(.01, s.velocity * .62), gate:Math.min(s.gate, 1.5),
    }
    added++
  }
  guard(added, 'Select a pulse with an empty step one eighth later.')
}

// Make a one-sixteenth breath before the chosen pulse each bar, including
// the wrap. Shorten sustained notes and keep early attacks out of the gap.
function breathe(out, index) {
  const {length,steps} = out
  const rests = new Set()
  for (let i = index % 16; i < length; i += 16) rests.add(wrap(i - 1, length))
  let changed = false
  for (const i of rests) {
    if (steps[i]) changed = true
    steps[i] = null
  }
  guard(steps.some(Boolean), 'That rest would silence the entire clip.')
  for (const [i,s] of steps.entries()) {
    if (!s) continue
    if (rests.has(wrap(i - 1, length)) && s.shift < 0) {
      s.shift = 0
      changed = true
    }
    let gap = 1
    while (!rests.has((i + gap) % length)) gap++
    const room = gap - s.shift
    if (span(s) <= room) continue
    s.gate = clean(room * s.repeat - (s.repeat - 1))
    guard(s.gate >= .1, 'A repeated attack crosses the rest. Reduce its repeats or nudge first.')
    changed = true
  }
  guard(changed, 'There is already a rest before this beat.')
}

export function transformMotif(clip, project, op, index=0, selectedNote=null) {
  guard(ops.some(([key]) => key === op), 'Choose a motif transformation.')
  const out = copy(clip)
  guard(Number.isInteger(index) && index >= 0 && index < out.length, 'Select a step inside this clip.')
  if (['retrograde','augment','diminish'].includes(op)) return retime(out, op)
  if (op === 'answer') answer(out, project, index)
  else if (op === 'breathe') breathe(out, index)
  else {
    const {degree, pitch} = ladder(project)
    let pivot
    if (op === 'mirror') {
      const notes = out.steps[index]?.notes
      guard(notes, 'Select the note to mirror around.')
      pivot = degree(notes.includes(selectedNote) ? selectedNote : notes[0])
    }
    for (const s of out.steps) if (s) {
      s.notes = s.notes.map(n => {
        const d = degree(n)
        return pitch(op === 'mirror' ? 2 * pivot - d : d + (op === 'degreeUp' ? 1 : -1))
      })
    }
  }
  return out
}
