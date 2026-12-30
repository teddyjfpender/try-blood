# Downbeat • Blood live coding, synchronized patterns and event-level MCP editing

## Make the studio programmable while it plays

Build an original musical language in Blood for Downbeat (#1). Use [Strudel's composable patterns](https://strudel.cc/learn/mini-notation/) and [Sonic Pi's synchronized live loops](https://sonic-pi.net/tutorial-09.html) as interaction references. Share one Blood parser, scheduler and typed editing protocol between the browser and MCP. Keep handwritten clips editable alongside programmed clips.

### Player workflow

A player writes a pattern, hears it against the rest of the project, changes one operation and queues the change for the next beat or bar. A second player or agent can change just one voice, two beats, an automation segment or one sample slice. Reopening a saved project reproduces the performance without the agent.

- [ ] Add a code view beside the piano roll with a cycle cursor, source highlighting, completion, inline errors, audition, mute, stop all and undo. Keep playing the previous revision if a replacement fails.
- [ ] In Blood, parse rests, subdivisions, simultaneous events, repetition, alternation, Euclidean pulses, indexed slices, scale degrees, chords and parameter lanes. Add transformation composition, rotation, reverse, speed, probability, conditional variation, named loops and synchronized cues.
- [ ] Represent events with rational musical time, stable IDs, deterministic seeds, bounded evaluation and explicit look-ahead. Query windows without replaying from zero. Map through Downbeat's tempo and expressive timing once. Keep the audio thread free of parsing and allocations.
- [ ] Use one intermediate representation for native checks, WebAssembly playback, offline bounce, MIDI and timeline preview. Store source, parameters, compiler version, seed, freeze point and note overrides. Allow freezing to normal clips and warn before lossy conversions.
- [ ] Add MCP tools to inspect syntax and events, validate an edit, diff audible changes, patch nodes or event IDs, queue or cancel a revision at a named boundary, capture a performance and restore a previous revision. Target project, track, pattern, cycle and musical range. Include revisions and idempotency keys. Return affected event IDs and scheduled beat. Support disjoint edits, conflict reporting and dry runs.
- [ ] Restrict evaluation to musical operations, project-local samples and bounded memory. Exclude arbitrary host code, shell, file and network access. Require explicit opt-in for agent control of live transport.

### Acceptance tests

1. Drive a complete performance over stdio with a kick loop, independent 15-step rim, four-bar piano phrase, staggered cello reply and vocal chops. Change the bass for the next eight bars, preserve every other note, cancel a pending edit, then restore the prior revision.
2. Compare canonical events across native Blood, Wasm and MCP, including randomly partitioned time windows, late joins, nested cycles, tempo ramps, rests crossing a boundary, simultaneous edits and reopening a saved project. Every event starts exactly once.
3. Malformed source and runaway patterns report a source span and leave the previous performance running. Test stop-all during compile, playback and lost MCP connections.
4. Run a 30-minute, eight-track stress performance with continuous live changes. Publish the device, sample rate, p50/p95/p99 compile and schedule time, missed deadlines, late events, audio dropouts and memory growth. Include a reproducible benchmark, guide and example client.
5. Document syntax, supported interchange, limitations and license audit. Exported projects must play without a second language runtime.
