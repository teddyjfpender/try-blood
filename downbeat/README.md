# Downbeat

An eight-track instrument for writing electronic music, playing live and working with an agent. Open a session, launch a scene and swap individual clips without losing the clock. Build a song from those scenes or record a live mix.

![Session view with eight tracks, scene pads and the Bass clip editor](../docs/downbeat.png)

## Play it

From the repository root, use Node.js 22.13 or newer. Node 24 is recommended.

```sh
node downbeat/server.mjs
```

Open [the local studio](http://127.0.0.1:4173) and press **Space**. No install, build, account or API key is required. The studio listens on the loopback interface only. Set `PORT` to change the port. A recent Chromium browser supports all the tested audio and file workflows.

To take the instrument offline, run `node downbeat/portable.mjs Downbeat.html` and open that file. The [portable build](PORTABLE.md) includes the instrument, fonts, audio code and WebAssembly. It uses a separate browser library. Exchange **Project with samples** files to move between editions. MCP works with the local server edition.

## From a loop to a production

1. Start with **Neon Hours** or open the project name and choose **New project**. **Cold Signal** explores irregular drums, **Cut Glass** uses syncopation and **Amber Coast** layers softer chords. These are original, editable studies built from synthesized sounds.
2. In **Session**, launch a whole row with its name. Click a pad to swap a single track on the next chosen launch boundary. Shift-click to edit silently. Drag to copy. An empty pad opens a blank clip. The bright pads show which clips are active. Choose **Scenes → Capture active clips** to save a combination to a row.
3. Select the bass and try **Write**. Pick four scale degrees and audition a bass phrase. Reuse those degrees for chords or arpeggios on other tracks. Change the voicing, rotation, density and variation. Accepting a phrase replaces that clip and leaves ordinary editable steps.
4. Use **Steps** to add or remove hits and drag the bars underneath for dynamics. Click a step number or right-click a hit to program up to six pitches, length, timing offset, probability, repeated hits and a cutoff override. **Piano roll** edits individual pitches. Clip lengths of 1–64 steps let different tracks cycle at different rates.
5. Use **Sample** to record a short microphone take or drop in your own audio. Trim and reverse it, map it over 16 slices or estimate tempo and fit a loop using pitch-preserving stretch or varispeed. **Record** in the top bar overdubs pads, keys and MIDI onto the currently playing clips.
6. In **Arrange**, reorder sections and set their lengths. Open the curve button on a section to automate master level, filter or crossfader between two values. Section changes restart each clip from its beginning. **Mixer** and **Perform** preserve the current playback mode.
7. Assign tracks to A, B or THRU in **Mixer**. Try a filter sweep, delay and a held beat repeat in **Perform**. **Live WAV** captures what you perform. The transport stop button silences playback. End the recording separately to download it.
8. **Export** bounces the arranged song, the selected scene or the active clips. Choose stereo WAV, an isolated processed stem, Standard MIDI or a project with every embedded sample. For stems, repeat the export for each source. The song export follows Arrange. Active clips renders your current combination from the start of the patterns. Use Live WAV to capture the timing of every launch and gesture.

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

> Inspect Neon Hours and fork a mix. Propose a four-bar chord and bass change for the break, keeping both voices on matching degrees. Dry-run the edits together, then save the variation to the fork. Check the build for silent tracks, preview the section automation and summarize what changed.

To try the complete workflow without configuring a client, run `node downbeat/examples/night-ferry.mjs` from the repository root. Import `Night-Ferry.downbeat.json` and press Play in **Arrange**. The [example](examples/night-ferry.mjs) uses MCP to write an original 44-bar project in a temporary library.

The [MCP guide](AGENTS-API.md) covers setup for other clients, the tool reference, expected revisions, atomic editing and worked examples. An agent can preview note timing and routed activity and export MIDI. Audio rendering and hardware access stay with the browser.

## Build and check

Blood owns synthesis, the room impulse, the clock, chance rolls, scale and chord voicing, arrangement lookup, automation, tempo estimation, the master spectrum and pitch-preserving fit. The browser hosts the audio graph, input, rendering and file exchange. The Node service and MCP process share validation, project revisions and the same compiled timing and phrase code.

The checked-in WebAssembly was built from the independent [Blood package](dsp/package.blood). Use Blood 0.0.23 (`304e45c1`), Clang and wasm-ld. Set `BLOOD`, `BLOOD_CC` or `BLOOD_WASM_LD` when those executables are outside PATH.

```sh
./downbeat/build.sh
node --test --test-concurrency=1 downbeat/tests/*.test.mjs
```

For optional browser tests, install Playwright separately and set `CHROMIUM` to the executable if it is outside /usr/bin/chromium. These suites run against temporary libraries.

```sh
node downbeat/tests/audio.browser.mjs
node downbeat/tests/studio.browser.mjs
node downbeat/tests/mcp.browser.mjs
node downbeat/tests/portable.browser.mjs
node downbeat/tests/song.browser.mjs
```

The compiler and runtime carry the [Blood MIT notice](BLOOD-LICENSE.txt). The bundled Latin subsets of Inter, Space Grotesk and DM Mono ship with their OFL notices in [public/fonts](public/fonts).
