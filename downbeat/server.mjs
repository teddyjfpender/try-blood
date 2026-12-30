// Local studio and project API. MCP uses stdio and the same Store independently.
import { readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ProjectError, Store } from './backend/store.mjs'

const webRoot = await realpath(fileURLToPath(new URL('./public/', import.meta.url)))
const contentTypes = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
}))

const store = new Store()
const clients = new Set()
const maxBody = 16 * 1024 * 1024 + 4096

function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value))
}

async function readInput(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ProjectError(415, 'Send application/json')
  }
  const chunks = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > maxBody) throw new ProjectError(413, 'Project too large')
    chunks.push(chunk)
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString())
    if (input && typeof input === 'object' && input.project) return input
  } catch {
    throw new ProjectError(400, 'Invalid JSON')
  }
  throw new ProjectError(400, 'Expected a project')
}

// Re-send current summaries on reconnect so an edit made during a network
// interruption can't disappear. Clients only fetch a project on newer revisions.
function update(client, projects) {
  for (const project of projects) {
    if (client.revisions.get(project.id) === project.revision) continue
    client.revisions.set(project.id, project.revision)
    client.res.write(`data: ${JSON.stringify(project)}\n\n`)
  }
}

let lastVersion
const poll = setInterval(() => {
  if (!clients.size) return
  try {
    const version = store.version()
    if (version === lastVersion) return
    const projects = store.list()
    let delivered = true
    for (const client of clients) {
      if (client.res.writableNeedDrain) delivered = false
      else update(client, projects)
    }
    if (delivered) lastVersion = version
  } catch (error) {
    console.error('Project refresh failed', error)
  }
}, 500)
const heartbeat = setInterval(() => {
  for (const { res } of clients) {
    if (!res.writableNeedDrain) res.write(': alive\n\n')
  }
}, 15000)

async function api(req, res, path) {
  if (path === '/api/events' && req.method === 'GET') {
    const projects = store.list()
    res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
    res.write(': ready\n\n')
    const client = { res, revisions: new Map() }
    clients.add(client)
    res.on('close', () => clients.delete(client))
    update(client, projects)
    return
  }

  if (path === '/api/projects') {
    if (req.method === 'GET') return send(res, 200, { projects: store.list() })
    if (req.method === 'POST') {
      const { project } = await readInput(req)
      return send(res, 201, store.save(project, 'browser'))
    }
  }
  const match = /^\/api\/projects\/([a-f0-9-]{36})(\/history(?:\/([1-9][0-9]{0,14}))?)?$/.exec(path)
  if (match) {
    const [, id, history, rev] = match
    if (req.method === 'GET') {
      if (rev) return send(res, 200, store.read(id, Number(rev)))
      if (history) return send(res, 200, { history: store.history(id) })
      return send(res, 200, store.read(id))
    }
    if (req.method === 'PUT' && !history) {
      const { project, revision, reuseSamples = false } = await readInput(req)
      const minimal = req.headers.prefer === 'return=minimal'
      if (typeof reuseSamples !== 'boolean' || (reuseSamples && !minimal)) {
        throw new ProjectError(400, 'Sample reuse requires a compact PUT')
      }
      const record = store.save(project, 'browser', id, revision, reuseSamples)
      // The browser already has the sample data it just saved. Avoid echoing
      // up to 16 MiB on every edit while retaining the normal API by default.
      if (minimal) {
        res.setHeader('Preference-Applied', 'return=minimal')
        delete record.project
      }
      return send(res, 200, record)
    }
  }
  throw new ProjectError(404, 'Unknown project endpoint')
}

async function serveAsset(req, res, path) {
  if (path === '/') path = '/index.html'
  const type = contentTypes.get(extname(path))
  const missing = new ProjectError(404, 'File not found')
  if (!['GET', 'HEAD'].includes(req.method) || !type || !/^\/(?:[\w-]+\/)*[\w-][\w.-]*$/.test(path)) {
    throw missing
  }
  try {
    const filename = await realpath(join(webRoot, path))
    if (!filename.startsWith(webRoot + sep)) throw missing
    const bytes = await readFile(filename)
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length })
    res.end(bytes)
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) throw missing
    throw error
  }
}

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval' blob:",
    "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
    "media-src 'self' blob: data:", "img-src 'self' blob: data:",
    "connect-src 'self' blob: data:", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'"
  ].join('; '))
  try {
    const { host, origin } = req.headers
    const port = req.socket.localPort
    const suffix = port === 80 ? '' : ':' + port
    if (!['127.0.0.1' + suffix, 'localhost' + suffix].includes(host) ||
        (origin !== undefined && origin !== 'http://' + host)) {
      throw new ProjectError(403, 'Use the local Downbeat origin')
    }
    const path = req.url.split('?')[0]
    if (path.startsWith('/api/')) await api(req, res, path)
    else await serveAsset(req, res, path)
  } catch (error) {
    if (error instanceof ProjectError) {
      if (error.status === 413) res.setHeader('Connection', 'close')
      send(res, error.status, { error: error.message, revision: error.revision })
    } else {
      console.error(error)
      send(res, 500, { error: 'Could not complete the request' })
    }
  }
})

server.listen(Number(process.env.PORT || 4173), '127.0.0.1', () => {
  console.log('Downbeat http://127.0.0.1:' + server.address().port)
})
server.on('close', () => {
  clearInterval(poll)
  clearInterval(heartbeat)
  store.close()
})
