# Downbeat

An eight-track Blood studio for electronic sets, chamber music, piano scores and live recording. Open a session, launch a scene and swap individual clips without losing the clock. Build a song from those scenes or record a live mix.

![Session view with eight tracks, scene pads and the clip editor](../docs/downbeat.png)

## Play it

From the repository root, use Node.js 22.13 or newer. Node 24 is recommended.

```sh
node downbeat/server.mjs
```

Open [the local studio](http://127.0.0.1:4173) and press **Space**. No install, build, account or API key is required. The studio listens on the loopback interface only. Set `PORT` to change the port. A recent Chromium browser supports all the tested audio and file workflows.

To take the instrument offline, run `node downbeat/portable.mjs Downbeat.html` and open that file. The [portable build](PORTABLE.md) includes the instrument, fonts, audio code and WebAssembly. It uses a separate browser library. Exchange **Project with samples** files to move between editions. MCP works with the local server edition.

## Listen first

A new library opens on **Black Meridian**. Choose **Explore** for six new scores and the four earlier sessions. Each cover loops two connected sections. The line below the artwork shows how far through the transition you are. **Open project** creates a new, editable copy. The songs use the same synthesis and arrangement engine as your own work. The only bundled sample is a four-second original AI-generated spoken line.

![Audition six projects before opening editable copies](../docs/explore.png)

| Choose | Try this |
| --- | --- |
| Black Meridian | In Arrange, play Lift through Impact. Compare the kick and bass alone, then unmute the seven-oscillator lead. |
| Tidal Windows | Follow the violin theme into the right hand. Click a part in the arrangement to edit it. Listen to the orchestra fall away for the cadenza. |
| Salt in the Bow | Solo each cello, then bring the two voices together. Use one as a guide while moving the other. |
| After the Call | Select Message → Sample → Slice editor. Tap the pads and move the boundaries around individual syllables. |
| Postmark | Play Hush through Reprise in Arrange. The speaker finishes a thought before the felt pianos and pitched fragments answer. |
| Relay Static | Listen to the shifting relationship between seven, fifteen and sixteen steps. Adjust a clip length to change the repeat period. |

Read the [listening guide and research](RESEARCH.md) for the musical decisions, the maths behind the controls and ways to experiment. The orchestral pieces are short synth reductions. The instrument has eight tracks, eight reusable scenes, a 4/4 grid and up to 256 arranged bars. It has no engraved score, continuous bow control or orchestral sample library.

## Write a part

![The piano roll for the soloist in Tidal Windows](../docs/compose.png)

In **Compose**, select a scene, a track and an optional guide part. Drag on the grid to draw notes. Drag an existing note to move it or its right edge to change the length. Hold Alt and drag to copy. Right-click to erase or select a note and use Delete. Arrow keys move a selected note by one step or semitone. Shift changes length or octave. Alt copies. On small screens, toggle Draw to Scroll to pan. **Fold** hides unused pitches outside the scale. **Scale** snaps new notes to the key.

The lower strip edits velocity. Click **Step** for timing, repeats, probability and filter. Notes starting together share articulation and gate. For independent note lengths on the same beat, put the parts on separate tracks. The transforms affect the whole clip. **Invert** reflects around the selected onset's first note, **Swell** shapes a phrase and **Voice lead** chooses registers for chords with four distinct pitch classes. Use **Write** with four voices to try it. Undo to compare.

**Scene** loops the clip group at the project tempo. **Song** starts from the cued occurrence. If the selection changed, it starts at the first matching section or the beginning of the song. Select a specific occurrence in Arrange to cue it for Space. In **Arrange**, the curve button on each row sets a start and end tempo between 40 and 220 BPM. A section without an override uses the base tempo. **Feel** introduces repeatable timing and velocity variation. Use zero for a strict pulse.

Select **Motif** to develop a variation. Move the whole line by a scale degree, reflect it around a note, reverse the rhythm and pitches together or halve or double the phrase length. **Offbeat answer** adds a quieter response to a recurring pulse. **Rest before beat** makes room before the chosen step in each bar. Listen with **Solo** or **With scene**. Choose a second track to keep the first part. **Replace clip** commits one undoable change. Choose an empty destination to avoid replacing an existing part.

## Turn a voice note into a rhythm

![Writing a pitched phrase in the slice editor](../docs/voice.png)

1. Open **After the Call → Message → Sample → Slice editor**. Choose **Full phrase** to hear the uncut thought. Try **Find pauses** for speech or **Find attacks** for percussion. Drag the boundaries to keep the consonants you want.
2. Choose **Write phrase**. Tap a slice to put it in the next slot. Change the pitch before tapping the next pad. **Rest** lets the preceding sound continue. Select any slot to overwrite it. Changing the spacing fits the sixteen slots into one, two or four bars.
3. Compare **Solo** and **With scene**. **Replace clip** writes the current phrase and the track's boundaries as a single edit. The boundaries affect every clip using slices on that track. Close without applying to discard the draft.

## From a loop to a production

1. Choose **Explore → Neon Hours** for a driving house session or start with **Blank project**. **Cold Signal** explores irregular drums, **Cut Glass** uses syncopation and **Amber Coast** layers softer chords. These are original, editable studies built from synthesized sounds.
2. In **Session**, launch a whole row with its name. Click a pad to swap a single track on the next chosen launch boundary. Shift-click to edit silently. Drag to copy. An empty pad opens a blank clip. The bright pads show which clips are active. Choose **Scenes → Capture active clips** to save a combination to a row.
3. Select the bass and try **Write**. Pick four scale degrees and audition a bass phrase. Reuse those degrees for chords or arpeggios on other tracks. Change the voicing, rotation, density and variation. Accepting a phrase replaces that clip and leaves ordinary editable steps.
4. Use **Steps** to add or remove hits and drag the bars underneath for dynamics. Click a step number or right-click a hit to program up to six pitches, length, timing offset, probability, repeated hits and a cutoff override. **Piano roll** edits individual pitches. Clip lengths of 1–64 steps let different tracks cycle at different rates.
5. Use **Sample** to record a short microphone take or drop in your own audio. Trim and reverse it, map it over 16 slices with **Find attacks**, or estimate tempo and fit a loop using pitch-preserving stretch or varispeed. **Record** in the top bar overdubs pads, keys and MIDI onto the currently playing clips.
6. In **Arrange**, reorder sections and set their lengths. Open the curve button on a section to automate master level, filter or crossfader between two values. Section changes restart each clip from its beginning. **Mixer** and **Perform** preserve the current playback mode.
7. Assign tracks to A, B or THRU in **Mixer**. Try a filter sweep, delay and a held beat repeat in **Perform**. **Live WAV** captures what you perform. The transport stop button silences playback. End the recording separately to download it.
8. **Export** bounces the arranged song, the selected scene or the active clips. Choose stereo WAV, an isolated processed stem, Standard MIDI or a project with every embedded sample. For stems, repeat the export for each source. The song export follows Arrange. Active clips renders your current combination from the start of the patterns. Use Live WAV to capture the timing of every launch and gesture. For a stereo WAV, choose Preserve mix or a loudness target. The report shows measured LUFS and estimated true peak. Gain can be capped to preserve headroom.

See the [audio guide](AUDIO.md) for routing, precision, sample and capture limits, and the [MIDI guide](MIDI.md) for controller and interchange details.

## Keyboard and control surface

| Input | Action |
| --- | --- |
| Space | Play or stop |
| 1–8 | Trigger the eight tracks |
| Shift + 1–8 | Launch a scene |
| A W S E D F T G Y H U J K O L P | Play consecutive scale degrees on the selected instrument |
| Z / X | Shift playing octave |
| R | Arm or disarm note overdub |
| Ctrl or Command + Z / Shift + Z | Undo / redo |
| Ctrl or Command + S | Save now |
| ? | Open the guide |

Drag knobs vertically. Hold Shift for fine control. Double-click to reset. Click the instrument name to rename the track, set its default MIDI note or assign a crossfader side. Use the track's play button to audition it. The instrument scope displays the Blood voice or sample region. The master display measures the live output.

## Save and collaborate

The local server and MCP process use the same SQLite library under `~/.downbeat`. Set the same absolute `DOWNBEAT_HOME` in both processes to use another directory. Projects autosave with version checks. Each retains the most recent 128 revisions. Open the project menu for **History**, **Rename** and **Save as**. Agent edits update an idle editor automatically. A conflicting browser save forks a separate local mix so neither side overwrites the other. Shared audio is stored once and unchanged sample bytes stay out of subsequent save requests.

The library is local to the machine. Back it up with a project export. Browser-only revisions have their own storage limits. Project files contain your samples. Only connect agents you trust to read and modify the library.

Register the stdio server from the repository root with Codex.

```sh
codex mcp add downbeat -- node "$PWD/downbeat/mcp.mjs"
```

Try this request in a session with the Downbeat tools enabled.

> Inspect Black Meridian and fork a mix. Propose a four-bar chord and bass change for Vacuum, keeping both voices on matching degrees. Dry-run the edits together, then save the variation to the fork. Check the build for silent tracks, preview the section automation and summarize what changed.

To try the complete workflow without configuring a client, run `node downbeat/examples/night-ferry.mjs` from the repository root. Import `Night-Ferry.downbeat.json` and press Play in **Arrange**. The [example](examples/night-ferry.mjs) uses MCP to write an original 44-bar project in a temporary library.

The [MCP guide](AGENTS-API.md) covers setup for other clients, the tool reference, expected revisions, atomic editing and worked examples. An agent can preview note timing and routed activity and export MIDI. Audio rendering and hardware access stay with the browser.

## Build and check

Blood owns all 23 synthesized instruments, the room impulse, score clock and tempo maps, chance rolls, scale and chord voicing, arrangement lookup, automation, tempo estimation, spectrum, transient detection, loudness, peak estimation and pitch-preserving fit. Bloodshot provided the reference for the attack detector and the underlying audio library used for mastering. The browser hosts the audio graph, input, rendering and file exchange. The Node service and MCP process share validation, project revisions and the same compiled timing and phrase code.

The checked-in WebAssembly was built from the independent [Blood package](dsp/package.blood). Use Blood 0.0.23 (`304e45c1`), Clang and wasm-ld. Set `BLOOD`, `BLOOD_CC` or `BLOOD_WASM_LD` when those executables are outside PATH.

```sh
./downbeat/build.sh
node --test --test-concurrency=1 downbeat/tests/*.test.mjs
```

For optional browser tests, install Playwright separately and set `CHROMIUM` to the executable if it is outside /usr/bin/chromium. These suites run against temporary libraries.

```sh
node downbeat/tests/audio.browser.mjs
node downbeat/tests/studio.browser.mjs
node downbeat/tests/compose.browser.mjs
node downbeat/tests/mcp.browser.mjs
node downbeat/tests/portable.browser.mjs
node downbeat/tests/song.browser.mjs
```

The compiler and runtime carry the [Blood MIT notice](BLOOD-LICENSE.txt). The envelope follower retains the [Bloodshot MIT notice](BLOODSHOT-LICENSE.txt). The bundled Latin subsets of Inter, Space Grotesk and DM Mono ship with their OFL notices in [public/fonts](public/fonts).
