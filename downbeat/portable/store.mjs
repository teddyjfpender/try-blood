// The browser-only equivalent of the studio's project requests. IndexedDB
// serializes read/write transactions across tabs, including the revision check.
import {validate} from '../public/model.mjs'

const namespace = 'downbeat.portable.v1'
const tables = ['projects', 'data']
const limit = 128
// Validated audio data URLs contain only ASCII. This value is used only in
// the validator, never in the stored score or any user-facing project.
const retained = 'data:audio/wav;base64,AA=='

const complete = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})

function transact(db, write, run) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(tables, write ? 'readwrite' : 'readonly')
    let result, failure
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(failure || tx.error || new Error('Storage interrupted'))
    // Only IndexedDB requests may be awaited inside an active transaction.
    run({
      all: () => complete(tx.objectStore('projects').getAll()),
      get: (table, key) => complete(tx.objectStore(table).get(key)),
      put: (table, key, value) => tx.objectStore(table).put(value, key),
      remove: key => tx.objectStore('data').delete(key),
    }).then(value => { result = value }, error => {
      failure = error
      try { tx.abort() } catch { reject(error) }
    })
  })
}

async function open() {
  let db
  try {
    const req = indexedDB.open(namespace, 1)
    req.onupgradeneeded = () => {
      for (const name of tables) req.result.createObjectStore(name)
    }
    db = await complete(req)
    db.onversionchange = () => db.close()
    // Some file viewers expose indexedDB but refuse writes. Probe once and
    // avoid switching storage silently if a real project save later fails.
    await transact(db, true, async tx => {
      tx.put('data', 'probe', true)
      tx.remove('probe')
    })
    return db
  } catch {
    db?.close()
    return null
  }
}

// Tab-only mode uses the same history and sample handling. Stage writes until
// validation succeeds, and never share live project objects with the UI.
let memory = {projects:new Map(), data:new Map()}
let queue = Promise.resolve()
function inTab(write, run) {
  const task = queue.then(async () => {
    const staged = write
      ? {projects:new Map(memory.projects), data:new Map(memory.data)}
      : memory
    const result = await run({
      all: () => structuredClone([...staged.projects.values()]),
      get: (table, key) => structuredClone(staged[table].get(key)),
      put: (table, key, value) => staged[table].set(key, structuredClone(value)),
      remove: key => staged.data.delete(key),
    })
    if (write) memory = staged
    return result
  })
  queue = task.catch(() => {})
  return task
}

const db = await open()
export const persistent = Boolean(db)

// Once a tab-only edit has reached the revision list, the regular Library no
// longer considers it dirty. Still warn on close until that mix is exported.
const unexported = new Set()
export function exported(id) { unexported.delete(id) }
if (!persistent && typeof window !== 'undefined') {
  window.addEventListener('beforeunload', event => {
    if (!unexported.size) return
    event.preventDefault()
    event.returnValue = true
  })
}

function channel() {
  if (persistent) {
    try { return new BroadcastChannel(namespace) } catch { /* Single window. */ }
  }
  return new EventTarget()
}
export const updates = channel()
const metadata = ({id, revision, updatedAt, name, source}) => ({id, revision, updatedAt, name, source})
const dataKey = ({id, revision}) => id + '/' + revision

async function read(tx, version) {
  if (!version) throw new Error('This revision is no longer available.')
  const project = await tx.get('data', dataKey(version))
  for (const [i, file] of version.files.entries()) {
    if (file) project.tracks[i].sample.data = await tx.get('data', file.key)
  }
  return {...metadata(version), project:validate(project)}
}

function save(tx, id, records, {project, revision = 0, reuseSamples}) {
  if (revision !== (records[0]?.revision ?? 0)) {
    throw Object.assign(new Error('A different tab saved first.'), {status:409})
  }
  const version = {
    id, revision:revision + 1, updatedAt:new Date().toISOString(),
    name:project.name, source:'studio', files:[],
  }
  // A compact edit reuses only audio that belongs to its exact base revision.
  // Validate the full serialized size without reloading megabytes from disk
  // whenever a knob moves. Only read() reattaches the bytes to the score.
  let extra = 0
  for (const [i, track] of project.tracks.entries()) {
    if (!track.sample) continue
    if (reuseSamples && track.sample.data === null) {
      const file = records[0]?.files[i]
      if (!file) throw new Error('The previous sample is missing.')
      version.files[i] = file
      track.sample.data = retained
      extra += file.size - retained.length
    }
  }
  validate(project)
  if (extra > 0 && new TextEncoder().encode(JSON.stringify(project)).length + extra > 16 * 1024 * 1024)
    throw new Error('Project exceeds 16 MiB')
  const tracks = project.tracks.map((track, i) => {
    if (!track.sample) return track
    if (!version.files[i]) {
      const key = dataKey(version) + '/' + i
      tx.put('data', key, track.sample.data)
      version.files[i] = {key, size:track.sample.data.length}
    }
    return {...track, sample:{...track.sample, data:null}}
  })
  tx.put('data', dataKey(version), {...project, tracks})
  records.unshift(version)
  if (records.length > limit) {
    const expired = records.pop()
    tx.remove(dataKey(expired))
    for (const [i, file] of expired.files.entries()) {
      if (file && !records.some(r => r.files[i]?.key === file.key)) tx.remove(file.key)
    }
  }
  tx.put('projects', id, records)
  return revision ? metadata(version) : {...metadata(version), project}
}

export async function request(path, body, method = 'GET') {
  // Freeze the same edit that the Library marked as in flight, before any await.
  const snapshot = body && structuredClone(body)
  const [, id, sub, number] = path.split('/')
  const write = method !== 'GET'
  const run = async tx => {
    if (method === 'POST') {
      const key = [...crypto.getRandomValues(new Uint8Array(16))]
        .map(n => n.toString(16).padStart(2, '0')).join('')
      return save(tx, key, [], snapshot)
    }
    if (!id) {
      const projects = (await tx.all()).map(versions => metadata(versions[0]))
      projects.sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
      return {projects}
    }
    const records = await tx.get('projects', id)
    if (!records) throw new Error('Project unavailable in this browser.')
    if (method === 'PUT') return save(tx, id, records, snapshot)
    if (sub !== 'history') return read(tx, records[0])
    if (!number) return {history:records.map(metadata)}
    return read(tx, records.find(r => r.revision === Number(number)))
  }
  try {
    const result = await (db ? transact(db, write, run) : inTab(write, run))
    if (!persistent && method === 'PUT') unexported.add(id)
    if (write) updates.postMessage?.(JSON.stringify(metadata(result)))
    return result
  } catch (error) {
    if (error instanceof DOMException) {
      throw new Error('Browser storage unavailable. Export a project file to keep edits.', {cause:error})
    }
    throw error
  }
}
