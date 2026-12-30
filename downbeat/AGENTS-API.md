# Producing with a Downbeat agent

An agent can work on the same saved project as the studio, including its clips, mixer and song arrangement. It can also work while the browser is closed. The MCP server speaks [stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). The studio serves the browser on loopback. Both use the same SQLite file.

## Connect a client

Use Node 22.13 or newer with built-in SQLite support. No npm install, API key or running HTTP server is required for MCP. From the repository root, register the server in the [Codex CLI](https://developers.openai.com/codex/mcp/).

```sh
codex mcp add downbeat -- node "$PWD/downbeat/mcp.mjs"
codex mcp list
node downbeat/server.mjs
```

Open [the studio](http://127.0.0.1:4173) and start a fresh Codex session in a second terminal. Ask it to list Downbeat projects. For a client that uses JSON, replace the script path with the absolute path on the machine running the MCP host.

```json
{
  "mcpServers": {
    "downbeat": {
      "command": "node",
      "args": ["/absolute/path/to/try-blood/downbeat/mcp.mjs"]
    }
  }
}
```

The default library is `~/.downbeat/downbeat.sqlite`. Use the same OS account for both processes, or set the **same absolute** `DOWNBEAT_HOME` directory in each environment. To isolate a rehearsal from your working library, register a separate server.

```sh
codex mcp add rehearsal --env DOWNBEAT_HOME="$HOME/downbeat-rehearsal" -- node "$PWD/downbeat/mcp.mjs"
DOWNBEAT_HOME="$HOME/downbeat-rehearsal" PORT=4174 node downbeat/server.mjs
```

Only connect a trusted local client. It can read and edit every project in the selected library. Keep the browser server on loopback. Processes with local access can reach it without logging in. Tools can adjust existing samples and inspect their names. They return no raw sample data and accept no input file paths.

## Try a session

- **Start a piece** — “Use Downbeat to create an empty project called Transit at 123 BPM in D Dorian. Put a sparse kick in scene 0, a five-hit rotating percussion pattern on track 2 and sustained triads on track 5. Use scale degrees. Make scene 1 a variation with a rising cutoff. Give me eight bars of each. Dry-run first, then save and check the timeline.”
- **Arrange a build** — “Inspect Transit, fork it as Transit B and leave the original alone. Extend the fork to 48 bars. Give the bass room by dropping the kick for four bars before the peak. Keep my sample trims and show me the changes from revision 1.”
- **Review a mix** — “Analyze Transit B. Report tracks blocked by solo, mute or the crossfader, bars without new triggers, and notes outside the scale. Check the clips before proposing changes. Wait for me to approve the edit.”
- **Hand off** — “Export the current revision of Transit B as MIDI and tell me the duration and output path. Keep the project for its samples, effect settings and probability controls.”

The open project receives revision updates automatically. Open a new project or fork from Projects. If both sides edited the same revision, the studio saves the local changes as a separate mix. An agent receives a conflict with the current revision and should inspect the changes before trying again.

## Run a complete agent session

The [Night Ferry example](examples/night-ferry.mjs) is a small stdio client. Run it from the repository root with Node 22.13 or newer.

```sh
node downbeat/examples/night-ferry.mjs Night-Ferry.downbeat.json
```

It starts a temporary library and uses the MCP tools to create an empty project, preview and commit 44 clips in one batch, then check for silent bars. The example reads the saved project locally for export and removes the temporary library. Choose a fresh filename each time. It leaves your studio library and existing files untouched.

Open **Projects → Import** in either edition, select the generated file and play **Arrange** to hear the full 44 bars. The rim part loops after 15 steps against a 16-step kick. Listen for the accent shifting each bar. Change its length to 16 to hear the difference. Edit the four degrees in the example to reharmonize the bass, pad, arpeggio and bell together.

## Tool reference

All indices start at **zero**. Each bar has 16 sixteenth-note steps. Each project has eight tracks, eight scenes and one independent clip per track per scene. A clip can loop after any length from 1 to 64 steps.

| Tool | Use |
| --- | --- |
| `list_projects` | Find IDs, names, latest revisions and update times. |
| `create_project` | Supply a name and optional preset from `empty` (default), `pulse`, `fracture`, `haze`, `echo`, `summit`, `pocket`, `letters`, `fracture2`, `concerto` or `duet`. |
| `fork_project` | Give an ID and a new name to copy the latest or a specified revision. |
| `inspect_project` | Get the arrangement, scale, mixer, instrument parameters and clip lengths and hit counts per scene. |
| `read_clip` | Get occupied steps for an ID, scene and track. Unlisted steps are rests. |
| `write_phrase` | Preview or replace one clip with four bars of chords, arpeggio, bass or drums. Returns each occupied step. |
| `edit_project` | Submit an atomic batch with the ID and current revision. Add `dryRun: true` to validate and preview it first. |
| `preview_timeline` | Run the Blood sequencer for the arrangement or a scene. Page through timed events with `offset` and `limit`. Includes muted tracks. Set `automationTicks` for exact master settings at selected sixteenths of a song. |
| `analyze_arrangement` | Check routing blocks, nominal pitch classes before tuning, and trigger counts by section after automation, mute and solo. Sustained notes and effects may continue in bars without new triggers. |
| `project_history` | Inspect the last 16 revisions by default. Up to 128 are retained per project, including the head. |
| `compare_revisions` | Give `from` and optionally `to` to locate changed fields and steps. The default destination is the latest revision. |
| `restore_project` | Supply the current `revision` and historical `target`. Restoration appends a new revision. |
| `export_midi` | Export the arrangement or one scene to a fresh file under `DOWNBEAT_HOME/exports`. Honors mute and solo. The browser can render the actual audio with the mix and effects. |

The timeline and arrangement report are score analyses. Audition the mix in the studio before making decisions about loudness or timbre. Export the project from the studio for a long-term backup with embedded audio.

## A first edit

Call `create_project` with `{"name":"Practice","preset":"empty","root":2,"scale":"dorian"}`. Use the returned ID and revision in these arguments to `edit_project`.

```json
{
  "id": "<returned ID>",
  "revision": 1,
  "dryRun": true,
  "clips": [
    {
      "scene": 0,
      "track": 2,
      "euclidean": { "hits": 5, "rotation": 1 },
      "velocityRamp": { "from": 0.45, "to": 0.8 }
    },
    {
      "scene": 0,
      "track": 5,
      "events": [
        { "at": 0, "degrees": [0, 2, 4], "octave": 3, "gate": 8 }
      ]
    }
  ],
  "arrangement": [{ "scene": 0, "bars": 2 }]
}
```

The preview should report five occupied steps on track 2 and one on track 5. Set `dryRun` to false and submit the same batch. Read track 5 in scene 0 to check the MIDI pitches 50, 53 and 57. `preview_timeline` should report 12 triggers over two bars. A chord is one trigger.

### Write a four-bar phrase

Use `write_phrase` to generate one 64-step clip with the studio’s Blood engine. Choose a track with the instrument you want. The tool keeps the current sound and mix. It replaces all steps in the selected clip when you save.

```json
{
  "id": "<project ID>",
  "revision": 2,
  "scene": 1,
  "track": 6,
  "style": "arp",
  "hits": 5,
  "rotation": 1,
  "variation": 2,
  "dryRun": true
}
```

Inspect the returned events and repeat the request with `dryRun` set to false to save one new revision. You can try multiple previews against the same revision. The project seed and phrase controls determine the result.

- `style` is required. Choose `chords`, `arp`, `bass` or `drums`.
- `degrees` takes four zero-based scale degrees from −7 to 7, one per bar. The default is `[0, 3, 1, 4]`. Use the same degrees across pitched tracks to keep their harmony together.
- `octave` ranges from 1 to 5 and defaults to 3. `size` ranges from 2 to 5 voices and defaults to 3. `inversion` ranges from 0 to 4 and defaults to 0. Set `spread` to true for an open voicing.
- `hits` ranges from 1 to 16 per bar and defaults to 4. `rotation` shifts the rhythm by −15 to 15 steps and defaults to 0. `variation` ranges from 0 to 99. Zero keeps the base rhythm. Other settings can add a final fill.

For a single revision across multiple tracks, pass the phrase options inside each `edit_project` clip edit. For example, these entries use the same harmonic defaults and give the bass a different rhythm.

```json
{
  "id": "<project ID>",
  "revision": 2,
  "dryRun": true,
  "clips": [
    { "scene": 1, "track": 5, "phrase": { "style": "chords", "hits": 1 } },
    { "scene": 1, "track": 4, "phrase": { "style": "bass", "octave": 2, "rotation": 2 } }
  ]
}
```

A phrase can be resized and edited further in the same operation. Use a separate clip edit for `copyFrom`, `clear` or `euclidean`, since each replaces the starting material.

### Editing rules

1. The batch applies project, master and track settings first. Changing the key affects new degree-based input. Existing notes keep their MIDI pitches. Use clip transposition to move them.
2. Scene edits can copy all clips from another scene. Clip edits run in array order and can refer to earlier results using `copyFrom` with a scene and track.
3. Each clip starts from its existing or copied material. Resizing crops or pads with rests. `clear` starts over. An `euclidean` fill replaces the pattern at the new length.
4. `remove` erases listed steps. Each entry in `events` replaces that whole step. Use either `notes` for MIDI pitches or `degrees` for scale-relative voicings. An omitted pitch uses the track note. Gate and timing shift use sixteenths. `repeat` subdivides a step. `slice` selects one of 16 regions of a trimmed sample.
5. Reverse, rotation, pitch shifts and velocity or cutoff ramps operate on the resulting clip. Positive rotation moves events later. Ramps span the whole clip and affect occupied steps only.
6. An optional arrangement replaces the running order and its automation with up to 64 sections of 1–32 bars each, at most 256 bars in total. One validation failure rejects the whole batch.

### Automate a transition

Use `concerto` for Tidal Windows, `duet` for Salt in the Bow, `summit` for Black Meridian, `pocket` for After the Call, `letters` for Postmark or `fracture2` for Relay Static. The added synth IDs are `grand`, `felt`, `cello`, `strings`, `rumble`, `stack` and `vowel`.

The slice editor writes a vocal phrase as a normal clip. Read it on track 7 in either vocal project. A pad numbered 1–16 in the browser has a zero-based `slice` value of 0–15. Pitch is the track sample's root plus the desired semitone offset. Changing the boundaries will change all sliced clips sharing that track.

For expressive timing, supply `humanize` in `create_project` or `project.humanize` in `edit_project`, from 0 to 1. The seed controls performance details. A section can include `"tempo": [76, 92]`. These are integer start and end BPM in 40–220. Without the pair, that section uses the project BPM. The clock integrates BPM over musical position. Inspect the full arrangement before replacing it. Keep other sections and their envelopes, dry-run the change, then send the same edit at the expected revision. `preview_timeline` uses the resulting clock and `export_midi` writes the tempo map. Scene-only playback uses the base tempo.

To change the cuts of an existing voice sample without replacing its audio, include a track patch such as the following in `edit_project`.

```json
{
  "tracks": [
    {
      "track": 7,
      "sample": {
        "cuts": [0.05,0.12,0.16,0.21,0.25,0.29,0.34,0.41,0.53,0.63,0.68,0.72,0.8,0.85,0.91]
      }
    }
  ]
}
```

The 15 interior positions are fractions of the trimmed source. Keep them ascending with at least 0.0001 between adjacent points, including the endpoints 0 and 1. Omitted cuts on a new sample default to equal widths. Patching cuts affects every clip using that track.

Give a section an `automation` object to move a master control between two values. For example, this entry opens a low-pass filter and brings deck B into the mix while deck A keeps playing.

```json
{
  "scene": 0,
  "bars": 2,
  "automation": { "filter": [-0.75, 0], "crossfade": [-1, 0], "gain": [0.6, 0.8] }
}
```

The first value applies on the first sixteenth and the second on the last. Gain ranges from 0 to 1.5. Filter and crossfade range from −1 to 1. Each omitted control uses the project’s master value. Copy existing entries from `inspect_project` when replacing only one section.

To verify this example as the opening section, pass `"automationTicks": [0, 15, 31]` to `preview_timeline` alongside the project ID. By default, the tool shows the master settings at the scheduled trigger ticks in the current page of an automated song. A scene-only preview skips song automation. MIDI export keeps note timing, while the studio’s audio export includes the actual mix.

## Check the integration

Run `node --test downbeat/tests/mcp.test.mjs` from the repository root. The test launches real stdio and HTTP subprocesses against temporary libraries. It exercises discovery, validation, dry runs, sequencing, MIDI export, browser updates, concurrent writes and history recovery.

With Playwright and Chromium installed, run `node downbeat/tests/mcp.browser.mjs` to exercise the studio itself. Set `CHROMIUM` to the executable path if it differs from `/usr/bin/chromium`. The test drives a tempo edit while an agent is writing, checks that both mixes survive, and verifies sample replacement and undo. It also checks that ordinary edits reuse audio already saved on that track. Full reads and exported project files still contain the original audio.

## Future work

[Live pattern editing in Blood](LIVE-CODING.md) describes a proposed code view and event-level MCP operations. The current API changes saved project data. It cannot execute live code or start a transport.
