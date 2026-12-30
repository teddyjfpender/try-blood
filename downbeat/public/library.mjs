import {createProject, validate} from './model.mjs'

async function request(path, body, method) {
  const res = await fetch('/api/projects'+path, body ? {
    method, headers:{'Content-Type':'application/json', ...(method==='PUT'?{Prefer:'return=minimal'}:{})}, body:JSON.stringify(body)
  } : {})
  const result = await res.json()
  if (!res.ok) throw Object.assign(new Error(result.error || 'Could not save this session'),{status:res.status})
  return result
}

// Snapshot immutable sample strings at the revision we actually saved.
// Null in a compact PUT means "keep this track's audio at that revision".
// Imported projects, backups and normal reads always include every byte.
const audioOf = project => project.tracks.map(track => track.sample?.data)

function upload(project, revision, savedAudio) {
  let reuseSamples = false
  const tracks = project.tracks.map((track,i) => {
    if (!track.sample) return track
    if (!track.sample.data) throw new Error('Missing sample audio')
    if (track.sample.data !== savedAudio[i]) return track
    reuseSamples = true
    return {...track,sample:{...track.sample,data:null}}
  })
  return {project:{...project,tracks},revision,reuseSamples}
}

// All edits go through the same optimistic revision fence as the MCP tools.
// The generation changes as soon as the first change in a gesture is applied.
// A write completing while a knob is moving must not clear subsequent edits.
export class Library {
  constructor({onOpen, onStatus, onError, onNotice}) {
    Object.assign(this, {onOpen, onStatus, onError, onNotice})
    this.undo = []
    this.redo = []
    this.generation = this.saved = 0
    this.record = null
  }

  get dirty() { return this.generation !== this.saved }
  get project() { return this.record.project }

  async start() {
    const list = await this.list()
    const hash = location.hash.slice(1)
    const existing = list.find(p => p.id===hash) || list[0]
    if (existing) this.install(await request('/'+existing.id))
    else this.install(await request('',{project:createProject('summit')},'POST'))
    this.stream = new EventSource('/api/events')
    this.stream.onmessage = event => {
      const item = JSON.parse(event.data)
      if (item.id!==this.record.id || item.revision<=this.record.revision) return
      this.remote = item
      this.receive().catch(this.onError)
    }
    addEventListener('beforeunload', event => {
      if (this.dirty) { event.preventDefault(); event.returnValue = true }
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.flush().catch(this.onError)
    })
  }

  async receive() {
    if (!this.remote || this.saving || this.dirty || this.switching) return
    const update = this.remote
    this.remote = null
    if (update.id!==this.record.id || update.revision<=this.record.revision) return
    const record = await request('/'+update.id)
    if (this.dirty || this.switching || record.id!==this.record.id ||
        record.revision<=this.record.revision) return
    this.install(record, true)
    this.onNotice((record.source==='agent'?'Agent':'Another window')+' saved revision '+record.revision)
  }

  async list() { return (await request('')).projects }
  async history() { return (await request('/'+this.record.id+'/history')).history }

  install(record, live=false) {
    validate(record.project)
    this.record = record
    this.savedAudio = audioOf(record.project)
    this.undo.length = this.redo.length = 0
    this.saved = this.generation
    this.group = null
    history.replaceState(null,'','#'+record.id)
    this.onOpen(live)
    this.onStatus('Saved')
  }

  async switchTo(fetchRecord) {
    if (this.switching) throw new Error('Please wait for the project to open')
    this.switching = true
    try {
      await this.flush()
      const record = await fetchRecord()
      if (this.dirty) throw new Error('The current project changed. Saved your edits, please reopen.')
      this.install(record)
    } finally {
      this.switching = false
      this.receive().catch(this.onError)
    }
  }

  open(id) { return this.switchTo(() => request('/'+id)) }
  create(project) { return this.switchTo(() => request('',{project:validate(project)},'POST')) }

  async restore(revision) {
    const {id,revision:head} = this.record
    const stamp = this.generation
    const prior = await request('/'+id+'/history/'+revision)
    if (id!==this.record.id) return
    if (head!==this.record.revision || stamp!==this.generation) {
      throw new Error('The project changed while opening history. Review the latest revision and try again.')
    }
    this.edit(() => { this.record.project = validate(prior.project) })
    this.onOpen(true)
    await this.flush()
  }

  // Keep sample strings shared across the in-memory undo stack.
  snapshot() {
    const p = this.project
    const tracks = p.tracks.map(t => t.sample ? {...t, sample:{...t.sample,data:''}} : t)
    const copy = structuredClone({...p,tracks})
    for (const [i,t] of copy.tracks.entries()) if (t.sample) t.sample.data = p.tracks[i].sample.data
    return copy
  }

  edit(change, group = null) {
    const begin = !group || group!==this.group
    if (begin) this.undo.push(this.snapshot())
    try { change(this.project) } catch (error) {
      this.record.project = this.undo.pop()
      this.group = null
      throw error
    }
    if (this.undo.length>80) this.undo.shift()
    this.group = group
    this.redo.length = 0
    this.changed()
  }

  travel(redo=false) {
    const [from,to] = redo ? [this.redo,this.undo] : [this.undo,this.redo]
    if (!from.length) return
    this.group = null
    to.push(this.project)
    this.record.project = from.pop()
    this.changed()
    this.onOpen(true)
  }

  changed() {
    this.generation++
    this.onStatus('Editing')
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush().catch(this.onError), 700)
  }

  async flush() {
    clearTimeout(this.timer)
    while (this.dirty) {
      if (!this.saving) {
        this.saving = this.write().finally(() => { this.saving = null })
      }
      await this.saving
    }
    this.receive().catch(this.onError)
  }

  async write() {
    this.onStatus('Saving')
    const {id,revision} = this.record
    let stamp = this.generation
    let audio = audioOf(this.project)
    let forked = false
    try {
      let result
      try {
        // The server validates the compact score and checks the full size
        // under the same revision lock used to attach the original samples.
        const body = upload(this.project, revision, this.savedAudio)
        result = await request('/'+id,body,'PUT')
      } catch (error) {
        if (error.status!==409) throw error
        // A fork must include its own audio, even if the agent changed samples.
        const original = this.project.name
        const name = original.slice(0,52)+' (local mix)'
        const local = {...this.project,name}
        stamp = this.generation
        result = await request('',{project:validate(local)},'POST')
        audio = audioOf(result.project)
        this.record.id = result.id
        if (this.project.name===original) this.project.name = name
        history.replaceState(null,'','#'+result.id)
        forked = true
      }
      this.record.revision = result.revision
      this.record.updatedAt = result.updatedAt
      this.record.name = result.name
      this.record.source = result.source
      this.savedAudio = audio
      this.saved = stamp
      if (forked) {
        this.onNotice('Another edit arrived. Your mix is saved separately. Both versions are in Projects.')
      }
      this.onStatus(this.dirty?'Editing':'Saved')
    } catch (error) {
      this.onStatus('Unsaved')
      throw error
    }
  }
}
