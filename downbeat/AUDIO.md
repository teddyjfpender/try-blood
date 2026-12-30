# Sound and recording in Downbeat

For a first mix, launch a scene in **Session**, open **Mixer** and assign one instrument to A and another to B. Leave the drums on THRU. Move the crossfader in **Perform** to switch between parts without dropping the beat. At centre, both sides play at full level. Moving left fades B and moving right fades A.

## Choose what to keep

| Control | Result |
| --- | --- |
| **Record** in the transport, or R | Overdub note events into playing clips. Edit pitches, timing and velocity afterwards. |
| **Sample → Mic** | Capture a short take from the selected microphone. Choose Use recording to put it on the lane, or Discard to leave the lane unchanged. |
| **Perform → Live WAV** | Record the stereo master, including clip launches, rolls, live playing and effects. Stop the take to download it. |
| **Export → Stereo WAV** | Render the arranged song or a scene offline. Select the whole mix or a single processed stem. |
| **Export → Project with samples** | Keep a portable, editable copy of the score, mixer, automation and embedded audio. |
| **Export → MIDI file** | Move note performances to another sequencer. See [MIDI.md](MIDI.md). |

**Live WAV** captures the master at the audio device's context rate in 16-bit PCM. It excludes the metronome and never opens the microphone. Transport stop clears voices and effect tails while capture keeps running. End the take before closing the tab. It finishes automatically at ten minutes or 32 million sample frames, whichever comes first. The recorder needs AudioWorklet support on localhost or another secure context.

For offline WAVs, choose 44.1 or 48 kHz, 16 or 24 bits and a tail of zero, two or five seconds. Use zero for exact musical length. A hard cut can still truncate a ringing note or echo. Each export uses a snapshot, so editing a clip during a render leaves the exported take unchanged. A stem isolates its track even if muted or excluded by solo. It keeps channel processing, bus assignment, ducking from audible kicks and master effects. Because the master uses nonlinear saturation and peak control, summed stems can sound different from the full mix.

## Work with a sample

**Mic** asks for browser permission when you start recording. Use headphones to prevent speaker bleed. Input monitoring stays off. Each take stops at the displayed limit of up to 20 seconds, adjusted for the capture sample rate and import size limit. Closing the dialog releases the input. Saving a microphone sample embeds it in the project, including in exported project files.

1. Drop audio on the intended lane or open **Sample → Load sample**. Mono and stereo PCM WAV are the safest choices. Other codecs depend on the browser's decoder. Use audio no longer than two minutes and below 4.49 MiB per import. The saved project, including base64 audio, must fit in 16 MiB.
2. Trim with **Start** and **End**. The root is the MIDI pitch at which playback runs at the original speed when Tune is zero. A note one octave higher doubles the rate and halves the duration.
3. Choose **16 slices** to trigger regions within the trim range. Equal spacing is the default. A transient map uses a Bloodshot-derived envelope follower in [studio.blood](dsp/studio.blood) to find attacks. Projects with uneven slices store the fifteen interior boundaries as ordered fractions of the trimmed region in `sample.cuts`. Reverse plays each selected region backwards while keeping slice numbers fixed. A short gate can cut a slice before it finishes. Attack, decay and tone also affect sampled notes.
4. **Fit loop** lets you set the project tempo from the estimate, including half-time or double-time alternatives within range. To keep the current project tempo, choose one, two or four bars and a fit mode. Fitting replaces the selected clip with a sustained note at the sample root.
   - **Keep pitch** writes the trimmed region to a fresh 16-bit WAV on this track, using Blood waveform-similarity overlap-add with a shared stereo alignment. It supports half to double the duration. Sharp attacks may soften or double at extreme settings. Undo or restore the previous revision to recover the source.
   - **Varispeed** retains the original audio bytes and changes pitch and speed together within two octaves. The dialog shows the shift in semitones. Both modes affect every clip on the track.

The Blood tempo estimator examines up to 24 seconds from the selection start. It measures changes in bass-weighted energy and compares the spacing of transients over several beats. It searches 60–200 BPM. Confidence reflects rhythmic agreement, without a statistical guarantee. Syncopation, silence and ambiguous subdivisions can produce a half-time or double-time estimate, or no estimate. Check by ear before changing the project tempo.

## Shape the sound

### Instruments

Blood generates 23 instruments. These include acoustic models, filtered noise, metallic percussion, drum bodies, bass, sub, acid, electric keys, pluck, bell, pad, lead and a formant voice. The sampler uses imported audio. Tracks can play chords of up to six notes per step. Up to 32 notes can overlap per lane before the oldest fades out.

### Channels

Notes pass through a resonant low-pass filter, three bands of EQ, drive, a fader, the A/B or THRU route, pan and ducking. Step cutoff locks last until the next hit. Stereo chord spacing happens before track pan. Mute and solo also affect the sends.

### Returns

Delay alternates sides every dotted eighth. Master Delay controls feedback. Reverb uses a seeded stereo impulse with a short pre-delay. Master Reverb controls its return. Pump ducks other voices when a kick plays.

### Master

Sweep Filter below centre to remove high frequencies and above centre to remove bass. Master drive precedes output gain and a soft ceiling. The spectrum displays 48 logarithmic bands between 40 Hz and 16 kHz on standard devices. Blood applies a Hann window and FFT to the post-master waveform. The display shows smoothed peaks in a range of −72 to 0 dBFS.

### Arrangement

Section envelopes set start and end values for gain, filter and crossfade. Blood interpolates each control at sixteenth-note boundaries. The browser schedules ramps between them on the audio clock. Song playback and song WAVs use these envelopes. Launching a scene from Session uses manual mixer settings and base BPM. Explore previews a loop of the featured arrangement section, including its tempo and automation.

The tempo map is evaluated in Blood. The clock integrates the reciprocal of tempo over each section. Both endpoints of a note are mapped into seconds, so a release that crosses a ritardando follows it. Scene cues and new overdubs use the inverse time map. The shared part of Feel varies once per beat. A smaller offset varies per player. Timing and velocity variation are reproducible from the project seed.

## Instrument design

The built-in patches are synthesized in Blood. They use compact acoustic models.

- **Concert grand and felt piano** use up to 22 dispersive partials plus as many as five slower companion modes. For partial number `k`, the ratio to the played frequency is `k × sqrt((1 + B k²) / (1 + B))`. Stiffness `B` follows register. A longer contact time rolls off high modes on quiet and felt strikes. Fast upper losses, slight mistuning, hammer noise and a separate key-release contact keep the sound moving after the strike. See [Weinreich on coupled piano strings](https://www.speech.kth.se/music/5_lectures/weinreic/strings.html) and [physics-informed piano modelling](https://www.frontiersin.org/journals/signal-processing/articles/10.3389/frsip.2023.1276748/full).
- **Solo cello and chamber strings** drive eleven and seven fixed resonances respectively from band-limited bridge-force ramps and filtered friction noise. The solo model adds a short irregular bow catch, a moving secondary slip, pressure variation and filtered rosin noise. The finger settles into pitch, then introduces delayed vibrato whose depth depends on pressure. Three independently drifting players form the section. See [Woodhouse on bowed-string motion](https://euphonics.org/wp-content/uploads/2022/03/ContempPhys.pdf) and [measured vibrato rates](https://journals.sagepub.com/doi/10.2307/3345438). Try a long cello note against a moving second part. Leave cutoff near the top to hear the bow.
- **Rumble kick** separates the click, pitch dive, pitched body and low resonant tail. A MIDI 35 hit settles near 49 Hz. Both kick patches trigger the mixer’s ducking envelope. Reduce decay if the echo obscures the next downbeat. [Ableton’s kick design discussion](https://www.ableton.com/en/blog/drop-it-kick-electronic-music/) covers the role of each stage.
- **Unison lead** layers seven band-limited ramps around a stable centre oscillator and closes a velocity-sensitive filter over the initial hit. **Vowel** synthesizes a glottal source through three moving resonances. Turn Tone to shift the vowel colour independently of pitch.
- The seven new voices use sixteen cached timbre layers per setting. Note velocity stays continuous at the gain stage. The original `db_voice` call remains available for waveform previews.

## Measuring an export

Downbeat adapts the K-weighting filters and four-times polyphase FIR peak estimator used by Bloodshot, from [Blood's audio package](https://github.com/anomalyco/blood/blob/f3fc22cb0beab5bef698feaf274a7d472deb61af/pkg/audio/dsp/dynamics.blood) at [Bloodshot's pinned revision](https://github.com/anomalyco/bloodshot/blob/main/scripts/BLOOD_SHA). The [MIT license](BLOOD-LICENSE.txt) accompanies the source and portable build.

The meter follows the [BS.1770-4 stereo measurement method](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-4-201510-S%21%21PDF-E.pdf). It processes planar PCM in 65,536-frame chunks. Filter and delay history survive chunk boundaries, including the final FIR tail. The meter sums K-weighted channel energies, forms overlapping 400 ms blocks every 100 ms, and gates below −70 LUFS and 10 LU below the first gated mean. A silent or sub-400 ms export has no integrated measurement. Sample peak and estimated true peak remain available for short sounds.

Preserving the mix applies unity gain. A requested target between −30 and −6 LUFS applies one constant gain to both channels during WAV encoding. The engine keeps a −1 dBTP estimated ceiling and caps boosts at 24 dB. These limits can leave the song quieter than the target. The meter reapplies the gates using the selected gain and reports the result before PCM rounding. Preserve the mix when exporting stems to retain their relative levels.

The calibration fixtures in `tests/master.test.mjs` were checked against FFmpeg’s `ebur128=peak=true` filter on 24-bit WAV. At 44.1 and 48 kHz, integrated readings for the 997 Hz tone and stepped 71 and 3100 Hz tones agreed with the displayed reference to within 0.08 LUFS. The peak estimate depends on the interpolation filter. A discontinuous 12 kHz fixture differed by about 0.5 dB from FFmpeg. Leave additional margin when delivering a very bright mix for lossy encoding.

## Implementation and tests

The Blood sources are in [dsp](dsp). The checked-in WebAssembly module runs without a compiler at playback time. [engine.mjs](public/audio/engine.mjs) connects the synthesis buffers and sample player to the same Web Audio graph for live playback and offline export. [capture.mjs](public/audio/capture.mjs) transfers PCM blocks from the audio thread during a live take. WAV export accepts up to 80,000 note starts per bounce and 50 million stereo frames. The browser also needs memory for decoded audio, scheduled notes and the output buffer. Render by scene or stem if memory is tight.

From the repository root, run the following checks. Rebuilding requires a Blood toolchain. The Node tests run directly against the shipped module. The optional browser test needs Playwright and Chromium. Set CHROMIUM to your executable path if necessary.

```sh
sh downbeat/build.sh
node --test downbeat/tests/audio.test.mjs downbeat/tests/instruments.test.mjs downbeat/tests/master.test.mjs
node downbeat/tests/audio.browser.mjs
```

The browser suite starts a temporary local studio and exercises rendered audio, sample timing, automation, mixer isolation and actual AudioWorklet capture. Host scheduling, audio devices, resampling and codec implementations can vary across browsers. Compare timing, level and content instead of expecting byte-identical recordings across machines.

## Speech and pitched pads

**Full phrase** plays the entire trim dry. **Find pauses** runs `db_speech` on the same stereo contour used for transient finding. The Blood pass favours a renewed onset after roughly 55 ms of quiet with around 13 ms of pre-roll. It fills the remaining boundaries at quieter points so the pads still cover the entire sample. This is acoustic segmentation. It does not infer text or word identity. Noise, continuous singing and overlapping speakers all need manual judgement.

**Write phrase** assigns a pad and a signed semitone offset to each attack. A step of *s* semitones plays at rate 2^(*s*/12), so pitching up shortens the sample. Each gate extends to the next attack or the clip end. Solo and scene auditions use a separate temporary transport. The project receives the cuts and ordinary notes only when you apply them. Both spoken studies use the same original AI-generated line. No voice recording leaves the local studio to find boundaries.
