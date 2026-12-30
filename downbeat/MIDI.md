# MIDI in Downbeat

Keep a Downbeat project for revisions, samples, sound design and unplayed variations. Use MIDI to move a performance into a DAW or to turn a recorded part into editable clips.

## Export

The Standard MIDI File uses format 1 at 960 pulses per quarter note. The conductor track carries tempo, 4/4, scene markers and a key signature for major or minor projects. Each playing instrument gets a named track. Mute and solo apply before export.

- The file contains the notes actually triggered by the score, including swing, per-step shifts, humanized timing and attack velocities, probability outcomes and ratchets. A repeated pitch ends the previous gate before retriggering.
- Melodic parts use their own channels, a General MIDI program and initial volume, pan and reverb controls. Pitch tuning rounds to the nearest semitone. The General MIDI [instrument map](https://somascape.org/midi/basic/gmins.html) approximates the studio sounds. The grand, felt, cello and string ensemble use zero-based program numbers 0, 1, 42 and 48. Sample tracks export their triggers so you can route them to a sampler in your DAW.
- Kit pieces use General MIDI channel 10. Each drum voice maps to a fixed key. They share one MIDI channel, so the export omits channel-wide mix controls for drums.
- For the sound of the instruments, sample slices, effects and master processing, render audio.

## A conductor for the arrangement

Use **Arrange** for rubato. Each section can have two tempo endpoints, in whole BPM from 40 to 220. Give both endpoints the same value for a constant tempo. Omit the endpoints to use the session BPM. A scene launched separately always follows session tempo.

A practical first exercise is to use 80 → 88 over four bars, then 88 → 64 during a final two-bar phrase. The next section can resume at 80. Listen to the phrase boundary before adding smaller timing variations. In [Repp’s study of 19 performances](https://pubmed.ncbi.nlm.nih.gov/2212286/), phrasing and points of tension helped explain where performers took more time.

Blood interpolates BPM linearly in beat position. It integrates seconds per beat over the phrase, including the exact position of pickups, repeated subdivisions and releases crossing a tempo change. A one-bar acceleration from 60 to 120 BPM takes `4 × ln(2) ≈ 2.773` seconds. The final BPM is reached at the next section boundary. The step-based master envelopes reach their targets on the last sixteenth. Live playback, recordings, metronome, ducking, dotted-eighth taps, agent previews and offline render share the clock.

Humanize is separate from the conductor. At full strength the seeded timing shift is bounded by 15 ms, downbeats stay anchored, and the attack velocity varies by at most 10%. Each gesture shares timing across chord tones and repeated subdivisions. A shared beat offset and smaller per-track offsets preserve the relationship between parts. Keep it at zero for a tight grid. [Senn et al.](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2016.01487/full) found both quantized and original performances could rate highly for groove in their swing and funk study. The bounds in Downbeat are design choices.

Ordinary MIDI players receive [Set Tempo events](https://www.music.mcgill.ca/~ich/classes/mumt306/midiformat.pdf) for each 1/32 of a quarter note in a changing passage, at 30-pulse intervals. Each event uses the integrated length of that interval. Rounding is carried forward across the ramp to limit cumulative drift. Constant sections use a steady tempo. Use WAV to preserve exact sample timing.

## Import

Use a `.mid` or `.midi` file in format 0 or 1 with PPQ timing. Input limits are 16 MiB, 256 source tracks and 300,000 MIDI events. Files with SMPTE timing, format 2, malformed chunks or no notes cannot be loaded.

The importer maps beats into 4/4. The session tempo is rounded to 60–200 BPM. For files from other editors, whole-bar tempo changes can become new sections between 40 and 220 BPM. Changes within bars produce a warning. It reads program changes at the start, sustain, initial volume, pan, reverb, markers and major/minor key signatures. Pitch bends, pressure, subsequent instrument changes and continuous controller automation cannot be represented.

| Material | How it fits the editor |
| --- | --- |
| Instruments | Source track and channel identify a part. Channel 10 splits by drum family. If there are more than eight parts, the core beat and busiest parts take priority. |
| Timing | Each onset snaps to a sixteenth with a signed offset up to 0.45 steps. Gate length ranges from 0.1 to 64 steps. Fast repeated notes can become ratchets. A swung group keeps its start and uses equal subdivisions. |
| Chords | Up to six pitches share an onset, gate and velocity. |
| Phrases | Each clip can hold four bars. Repeating lanes collapse independently, so a short rhythm can accompany a longer phrase. |
| Arrangement | Eight distinct scenes can fill up to 64 sections and 256 bars. The importer tries several phrase lengths to fit exact repeats. |

Review the warnings after import. When exact repeats do not fit a marked song, adjacent four-bar phrases in the same section may be combined if at most 15% of hits differ, the same parts remain active and overlapping notes match. The comparison allows for small differences in offset, velocity and gate when Downbeat humanization was used. In that case you hear the first variation on each pass.

For loops such as a seven-step melody against a fifteen-step rim, the file also includes clip length hints. If the song would otherwise exceed eight scenes, the importer checks these hints against performed notes across the section. It can reuse the first played hit at each position when pitches and repeats match and at most 15% of triggers were skipped. The editor reports this as a folded variation. Remaining material beyond editor limits is omitted. Keep the source MIDI for other takes.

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

Run `node --test tests/midi.test.mjs tests/expression.test.mjs tests/agent-tempo.test.mjs` from this directory. The tests use generated fixtures, including a simulated controller and device changes. Physical hardware is not required.

### Section envelopes

Downbeat writes optional sequencer-specific metadata alongside automated section markers. Editable tempo endpoints are restored only when the markers and standard tempo events still agree with the original map. An external conductor edit takes precedence. Humanize is baked into note offsets and velocities, so it stays off after import. Import restores the master gain, filter and crossfader curves where the section start and length still match. Other sequencers may discard these events and will generally play the notes without the master effects. Export WAV for the sound of the mix and a project file for the exact editable score.
