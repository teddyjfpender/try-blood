# MIDI in Downbeat

Keep a Downbeat project for revisions, samples, sound design and unplayed variations. Use MIDI to move a performance into a DAW or to turn a recorded part into editable clips.

## Export

The Standard MIDI File uses format 1 at 960 pulses per quarter note. The conductor track carries tempo, 4/4, scene markers and a key signature for major or minor projects. Each playing instrument gets a named track. Mute and solo apply before export.

- The file contains the notes actually triggered by the score, including swing, per-step shifts, probability outcomes and ratchets. A repeated pitch ends the previous gate before retriggering.
- Melodic parts use their own channels, a General MIDI program and initial volume, pan and reverb controls. Pitch tuning rounds to the nearest semitone. Sample tracks export their triggers so you can route them to a sampler in your DAW.
- Kit pieces use General MIDI channel 10. Each drum voice maps to a fixed key. They share one MIDI channel, so the export omits channel-wide mix controls for drums.
- For the sound of the instruments, sample slices, effects and master processing, render audio.

## Import

Use a `.mid` or `.midi` file in format 0 or 1 with PPQ timing. Input limits are 16 MiB, 256 source tracks and 300,000 MIDI events. Files with SMPTE timing, format 2, malformed chunks or no notes cannot be loaded.

The importer uses the opening tempo, rounded to 60–200 BPM, and maps beats into 4/4. It reads program changes at the start, sustain, initial volume, pan, reverb, markers and major/minor key signatures. Tempo changes, pitch bends, pressure, subsequent instrument changes and continuous controller automation cannot be represented.

| Material | How it fits the editor |
| --- | --- |
| Instruments | Source track and channel identify a part. Channel 10 splits by drum family. If there are more than eight parts, the core beat and busiest parts take priority. |
| Timing | Each onset snaps to a sixteenth with a signed offset up to 0.45 steps. Gate length ranges from 0.1 to 64 steps. Fast repeated notes can become ratchets. A swung group keeps its start and uses equal subdivisions. |
| Chords | Up to six pitches share an onset, gate and velocity. |
| Phrases | Each clip can hold four bars. Repeating lanes collapse independently, so a short rhythm can accompany a longer phrase. |
| Arrangement | Eight distinct scenes can fill up to 64 sections and 256 bars. The importer tries several phrase lengths to fit exact repeats. |

Review the warnings after import. When exact repeats do not fit a marked song, adjacent four-bar phrases in the same section may be combined if at most 15% of hits differ, the same parts remain active and overlapping notes match. In that case you hear the first variation on each pass. Remaining material beyond the editor limits is omitted. Keep the source MIDI for any other takes.

## Live input

A supported browser on HTTPS or localhost can request Web MIDI access. Connect your controller and grant MIDI input permission. File import and export work independently of this permission. The live input listens for note-on, note-off and velocity, including newly connected devices. It does not request SysEx access.

## Integration and checks

The same module runs in Node and the browser. The shared score renderer supplies seconds and note events.

```js
import { exportMidi, importMidi } from './public/midi.mjs'
import { render } from './public/sequence.mjs'

const { events, seconds } = render(project)
const bytes = exportMidi(project, events, seconds)
const { project: edited, warnings } = importMidi(bytes, 'Take 2.mid')
```

Run `node --test tests/midi.test.mjs` from this directory. The tests use generated fixtures, including a simulated controller and device changes. Physical hardware is not required.

### Section envelopes

Downbeat writes an optional sequencer-specific metadata event alongside each automated section marker. Import restores the master gain, filter and crossfader curves where the section start and length still match. Other sequencers may discard these events and will generally play the notes without the master effects. Export WAV for the sound of the mix and a project file for the exact editable score.
