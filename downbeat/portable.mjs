// Build a complete portable instrument from the same studio and Blood module.
// The output is deliberately independent of Node, CDN assets and the HTTP API.
import {readFileSync, writeFileSync, readdirSync} from 'node:fs'
import {posix, resolve, extname} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const file = path => new URL(path, import.meta.url)
const source = path => readFileSync(file(path), 'utf8')
const uri = (type, bytes) => 'data:' + type + ';base64,' + Buffer.from(bytes).toString('base64')
const asset = (type, path) => uri(type, readFileSync(file('public/' + path)))
const script = text => uri('text/javascript', text)

// Fail the build if the studio's entry points change. Replacing the transport
// here keeps the HTTP client and server project library out of the artifact.
function replace(text, pattern, value) {
  const next = text.replace(pattern, () => value)
  if (next === text) throw new Error('Update portable build for changed source near ' + pattern)
  return next
}

function portableApp(app) {
  app = "import {persistent,exported} from '../portable/store.mjs'\n" + app
  app = replace(app, 'esc(state)', "esc(state==='Saved' ? (persistent?'In browser':'Tab only') : state)")
  app = replace(app, "state==='Unsaved'", "!persistent || state==='Unsaved'")
  app = replace(app, 'Saved on this computer', "${persistent?'Saved in this browser':'In this tab only'}")
  app = replace(app, 'Edits save automatically. Export a project file for a portable copy with samples.',
    "${persistent?'This browser saves edits locally. Export a backup before moving the HTML file or clearing browser data.':'Browser storage is blocked. Save each project as a file before closing this tab.'}")
  app = replace(app, /^function agent\(\) \{[\s\S]*?^\}/m, `function agent() {
  dialog('MCP setup', '<p>This portable edition works offline. An agent needs the full local studio and its MCP server. Agents cannot read projects stored in this browser.</p>' +
    '<p>Choose Export → Project with samples. From the repository root, start the studio and open the address it prints.</p>' +
    '<pre>node downbeat/server.mjs</pre>' +
    '<p>Import the project there. To register the MCP server with Codex, run this in another terminal at the repository root.</p>' +
    '<pre>codex mcp add downbeat -- node "$PWD/downbeat/mcp.mjs"</pre>' +
    b('export','Export project',icon('download')+'Export','solid'))
}`)
  app = replace(app, 'async function saveFile() {',
    "async function saveFile() {\n  if (!persistent && read('format')==='json') await library.flush()")
  app = replace(app, 'a.click()', "a.click()\n  if (blob.type==='application/json') exported(library.record.id)")
  app = replace(app, /^    case 'save':.*$/m, `    case 'save':
      if (!persistent || saveState==='Unsaved') {
        if (!persistent) await library.flush()
        const project=validate(p())
        return download(new Blob([serialize(project)],{type:'application/json'}),project.name+'.downbeat.json')
      }
      await library.flush()
      return notice('Saved in this browser · revision '+library.record.revision)`)
  app = replace(app, 'library.start().catch(', `library.start().then(() => {
  if (!persistent) notice('Tab only · Browser storage is blocked. Save downloads a project file.')
}).catch(`)
  return replace(app, 'Start the local studio with <code>node downbeat/server.mjs</code>, then reload this page.',
    'Open this HTML in a current browser with JavaScript and WebAssembly enabled.')
}

function files(id, mark) {
  const text = source(id)
  if (id === 'public/app.mjs') return portableApp(text)
  if (id === 'public/library.mjs') {
    const library = replace(text, /^async function request\([^\n]*[\s\S]*?^\}/m,
      "import {request,updates} from '../portable/store.mjs'")
    return replace(library, "new EventSource('/api/events')", 'updates')
  }
  if (id === 'public/views.mjs') return replace(text, 'src="mark.svg"', 'src="' + mark + '"')
  if (id === 'public/sequence.mjs') {
    const wasm = readFileSync(file('public/downbeat.wasm'))
    if (!WebAssembly.validate(wasm)) throw new Error('Rebuild the Blood module before packaging')
    return replace(text, /const url = new URL\('\.\/downbeat\.wasm'[\s\S]*?\.arrayBuffer\(\)/,
      "const bytes = Uint8Array.from(atob('" + wasm.toString('base64') + "'), c=>c.charCodeAt(0))")
  }
  if (id === 'public/audio/recorder.mjs') {
    // AudioWorkletGlobalScope has no document import map of its own.
    const pcm = script(source('public/audio/wav.mjs'))
    const capture = replace(source('public/audio/capture.mjs'), "'./wav.mjs'", JSON.stringify(pcm))
    return replace(text, "new URL('./capture.mjs', import.meta.url)", JSON.stringify(script(capture)))
  }
  return text
}

function modules(mark) {
  const imports = {}
  function include(id) {
    const name = 'downbeat/' + id
    if (Object.hasOwn(imports, name)) return name
    imports[name] = null
    const text = files(id, mark).replace(/(\bfrom\s+)(['"])(\.\.?\/[\w./-]+\.mjs)\2/g,
      (_, from, quote, path) => from + quote + include(posix.join(posix.dirname(id), path)) + quote)
    if (/\b(?:fetch|EventSource|WebSocket)\s*\(|\bimport\.meta\.url/.test(text)) {
      throw new Error('Unbundled browser dependency in ' + id)
    }
    imports[name] = script(text)
    return name
  }
  const main = include('public/app.mjs')
  return `<script type="importmap">${JSON.stringify({imports})}</script>
  <script type="module">import('${main}').catch(error => {
    document.querySelector('#notice').textContent = 'Could not open Downbeat. ' + error.message
    console.error(error)
  })</script>`
}

function licenses() {
  const fonts = readdirSync(file('public/fonts/')).filter(name => name.endsWith('-OFL.txt')).sort()
  const paths = ['BLOOD-LICENSE.txt', 'BLOODSHOT-LICENSE.txt', ...fonts.map(name => 'public/fonts/' + name)]
  return paths.map(path => `<script type="text/plain" data-license="${posix.basename(path)}">
${source(path)}
</script>`).join('\n')
}

export function buildPortable() {
  const mark = asset('image/svg+xml', 'mark.svg')
  const css = source('public/studio.css').replace(/url\((fonts\/[\w.-]+\.woff2)\)/g,
    (_, path) => 'url(' + asset('font/woff2', path) + ')')
  if (/url\((?!data:)|@import/.test(css)) throw new Error('Unbundled CSS dependency')
  const policy = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' data:; style-src 'unsafe-inline'; font-src data:; img-src data:; worker-src data:; base-uri 'none'; form-action 'none'"
  let html = replace(source('public/index.html'), '<meta charset="utf-8">',
    `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`)
  html = replace(html, 'href="mark.svg"', 'href="' + mark + '"')
  html = replace(html, '<link rel="stylesheet" href="studio.css">', '<style>\n' + css + '\n</style>')
  return replace(html, '<script type="module" src="app.mjs"></script>', licenses() + '\n  ' + modules(mark))
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = resolve(process.argv[2] || 'Downbeat.html')
  if (extname(path).toLowerCase() !== '.html' || path === fileURLToPath(file('public/index.html'))) {
    throw new Error('Choose an output HTML path separate from the source page')
  }
  const html = buildPortable()
  writeFileSync(path, html)
  console.log('Built ' + path + ' (' + Buffer.byteLength(html) + ' bytes)')
}
