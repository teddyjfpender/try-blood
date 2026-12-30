# Downbeat as a single HTML file

From the repository root, run the following command with Node.js.

```sh
node downbeat/portable.mjs /tmp/Downbeat.html
```

Open `Downbeat.html` in a current browser and press Play. The file contains the studio, Blood WebAssembly, the recording worklet, fonts, licenses and starter projects. It makes no network requests. Building uses Node's built-in modules and the checked-in WebAssembly. If you edit Blood source, rebuild the WebAssembly before packaging.

The output path is optional. Without it, the build writes `Downbeat.html` in the current directory. Rebuilding replaces the output file.

## Keep a production

Editing a project does not modify the HTML. Check the label below the title.

| Status | Where the work lives |
| --- | --- |
| In browser | IndexedDB in the current browser profile. Projects → History retains up to 128 revisions per project. |
| Tab only | This browser blocked storage. Save or Ctrl/Cmd+S downloads the current project. Save each edited project before closing the tab. |
| Unsaved | A write failed. Download the current project before reloading. |

Choose **Export → Project with samples** to take an editable copy with you. Use **Projects → Import** to reopen it in another browser or the local studio. Browser storage can be cleared, and access to local-file storage can change when you move the HTML or use another profile. Keep exported backups of important sessions.

The editor, sampler, clip launching, mixer, MIDI files, live capture and WAV export run in the browser. Microphone and hardware MIDI access depend on the browser and device permissions. Open the downloaded file directly in a browser if an attachment preview doesn't run scripts.

## Use an agent

The portable file stores its own projects. Agents use the full local studio and the [stdio MCP server](AGENTS-API.md). Export your project from the portable edition, run `node downbeat/server.mjs` from the repository root, open the address printed by the server, then import the project there. The MCP button in the portable edition explains this handoff.

## Verify the build

```sh
node --test downbeat/tests/portable.test.mjs
CHROMIUM=/path/to/chromium node downbeat/tests/portable.browser.mjs
CHROMIUM=/path/to/chromium node downbeat/tests/song.browser.mjs /tmp/Downbeat.html
```

The two browser checks need Playwright and Chromium. The first runs the generated file offline, records PCM through the bundled worklet, verifies edits after a reload, restores a previous revision, imports captured audio, checks the sample bytes after export and import, and exercises the tab-only fallback with IndexedDB blocked.

The song check compares the supplied HTML with a fresh build, opens it offline and renders the complete 44-bar **Neon Hours** arrangement through the Export dialog. It checks the WAV header, stereo 24-bit PCM, exact duration with two seconds of effects, peak level and audible signal in both channels of every bar. Omit the filename to test a temporary build.
