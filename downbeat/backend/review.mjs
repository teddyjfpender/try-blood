import { isDeepStrictEqual as equal } from 'node:util'
import { busGain } from '../public/audio/rack.mjs'
import { automationAt, tickAt, pitchNames, render, scaleNote, totalBars } from '../public/sequence.mjs'

export function scaleMidi(project) {
  const degrees = { pentatonic: 5, chromatic: 12 }[project.scale] ?? 7
  return Array.from({ length: degrees }, (_, i) => scaleNote(project, i, 3))
}

function blocked(track, master, solo) {
  if (!master.gain) return 'master gain'
  if (track.mute) return 'mute'
  if (solo && !track.solo) return 'another track soloed'
  if (!track.gain) return 'track gain'
  if (!busGain(track.bus, master.crossfade)) return 'crossfader'
  if (track.voice === 'sample' && !track.sample) return 'missing sample'
}

// Song automation is sampled on the sixteenth grid. Microtiming can place a
// note just before a section boundary, under the preceding section's controls.
export function triggerTick(project, time, ticks) {
  return Math.min(ticks - 1, Math.floor(tickAt(project, time) + 1e-10))
}

// Count actual trigger times, including swing, microtiming and seeded chance.
// A held pad or a delay tail can span a whole bar without a new trigger.
export function analyze(project) {
  const { events, seconds } = render(project)
  const solo = project.tracks.some(t => t.solo)
  const scale = new Set(scaleMidi(project).map(n => n % 12))
  const pitched = new Set(['bass', 'acid', 'sub', 'pluck', 'keys', 'pad', 'lead', 'bell', 'grand', 'felt', 'cello', 'strings', 'vowel', 'stack'])
  const tracks = project.tracks.map((track, i) => ({
    track: i, triggers: 0, routed: 0, suppressed: {}, outsideScale: new Set()
  }))
  const bars = Array.from({ length: totalBars(project) }, () => Array(8).fill(0))
  const controls = new Array(bars.length * 16)
  for (const { time, track, notes } of events) {
    const lane = tracks[track]
    lane.triggers++
    if (pitched.has(project.tracks[track].voice)) {
      for (const note of notes) if (!scale.has(note % 12)) lane.outsideScale.add(pitchNames[note % 12])
    }
    const tick = triggerTick(project, time, controls.length)
    const master = controls[tick] ??= automationAt(project, tick)
    const reason = blocked(project.tracks[track], master, solo)
    if (reason) lane.suppressed[reason] = (lane.suppressed[reason] ?? 0) + 1
    else {
      lane.routed++
      bars[Math.floor(tick / 16)][track]++
    }
  }
  let cursor = 0
  const sections = project.arrangement.map(({ scene, bars: count }) => {
    const startBar = cursor
    cursor += count
    const slice = bars.slice(startBar, cursor)
    const byTrack = tracks.map(({ track }) => slice.reduce((sum, row) => sum + row[track], 0))
    const triggers = byTrack.reduce((sum, n) => sum + n, 0)
    return {
      scene, startBar, bars: count, byTrack, triggers,
      triggersPerBar: triggers / count,
      barsWithoutTriggers: slice.flatMap((row, i) => row.some(Boolean) ? [] : [startBar + i])
    }
  })
  for (const track of tracks) {
    track.outsideScale = Array.from(track.outsideScale)
    if (!track.routed && track.triggers) track.blockedBy = Object.keys(track.suppressed).join(', ')
  }
  return { seconds, tracks, sections }
}

function changedFields(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => !equal(before[key], after[key]))
}

// Compact locations let an agent rebase only its own edits. No audio bytes
// or absolute filesystem paths are included in a comparison.
export function compare(before, after) {
  const settings = changedFields(before, after).filter(k => !['tracks', 'scenes', 'master'].includes(k))
  const master = changedFields(before.master, after.master)
  const tracks = after.tracks.flatMap((value, track) => {
    const fields = changedFields(before.tracks[track], value)
    return fields.length ? [{ track, fields }] : []
  })
  const scenes = after.scenes.flatMap(({ name, clips }, scene) => {
    const previous = before.scenes[scene]
    const edits = clips.flatMap((clip, track) => {
      const old = previous.clips[track]
      if (equal(clip, old)) return []
      const steps = []
      for (let at = 0; at < Math.max(old.length, clip.length); at++) {
        if (!equal(old.steps[at] ?? null, clip.steps[at] ?? null)) steps.push(at)
      }
      return [{ track, beforeLength: old.length, length: clip.length, steps }]
    })
    const renamed = name !== previous.name
    return renamed || edits.length ? [{ scene, renamed, clips: edits }] : []
  })
  const sections = []
  for (let i = 0; i < Math.max(before.arrangement.length, after.arrangement.length); i++) {
    if (!equal(before.arrangement[i], after.arrangement[i])) sections.push(i)
  }
  return { settings, master, tracks, scenes, sections }
}
