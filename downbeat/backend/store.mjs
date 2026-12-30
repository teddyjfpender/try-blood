// The browser and stdio server run in separate processes, sharing one SQLite file.
// Each write compares revisions under the same lock used to save the whole edit.
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { validate } from '../public/model.mjs'

export const historyLimit = 128

export class ProjectError extends Error {
  constructor(status, message, revision) {
    super(message)
    this.status = status
    this.revision = revision
  }
}

export function checkProject(project) {
  try {
    return validate(project)
  } catch (error) {
    throw new ProjectError(400, error.message)
  }
}

const summary = 'id, revision, name, updatedAt, source'

export class Store {
  constructor(home = process.env.DOWNBEAT_HOME || join(homedir(), '.downbeat')) {
    mkdirSync(home, { recursive: true, mode: 0o700 })
    this.exports = resolve(home, 'exports')
    this.db = new DatabaseSync(join(home, 'downbeat.sqlite'))
    this.db.exec(`
      PRAGMA busy_timeout = 4000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS revisions (
        id TEXT NOT NULL, revision INTEGER NOT NULL, name TEXT NOT NULL,
        updatedAt TEXT NOT NULL, source TEXT NOT NULL, body BLOB NOT NULL,
        PRIMARY KEY(id, revision)
      );
      CREATE TABLE IF NOT EXISTS samples (hash TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT NOT NULL, revision INTEGER NOT NULL, track INTEGER NOT NULL,
        hash TEXT NOT NULL REFERENCES samples(hash),
        PRIMARY KEY(id, revision, track),
        FOREIGN KEY(id, revision) REFERENCES revisions(id, revision) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS by_sample ON attachments(hash);
    `)
  }

  writeMidi(bytes) {
    mkdirSync(this.exports, { recursive: true, mode: 0o700 })
    const file = join(this.exports, randomUUID() + '.mid')
    writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 })
    return file
  }

  close() {
    this.db.close()
  }

  transaction(begin, run) {
    this.db.exec(begin)
    try {
      const result = run()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  list() {
    return this.db.prepare(`SELECT ${summary} FROM revisions
      JOIN (SELECT id, MAX(revision) AS revision FROM revisions GROUP BY id)
      USING (id, revision) ORDER BY updatedAt DESC, id`).all()
  }

  history(id) {
    const history = this.db.prepare(`SELECT ${summary} FROM revisions
      WHERE id = ? ORDER BY revision DESC`).all(id)
    if (!history.length) throw new ProjectError(404, 'Project not found')
    return history
  }

  read(id, revision) {
    return this.transaction('BEGIN', () => {
      const record = this.db.prepare(`SELECT ${summary}, body FROM revisions
        WHERE id = ? AND (? IS NULL OR revision = ?) ORDER BY revision DESC LIMIT 1`)
        .get(id, revision ?? null, revision ?? null)
      if (!record) throw new ProjectError(404, 'Project or revision not found')
      const { body, ...meta } = record
      const project = JSON.parse(inflateRawSync(body).toString())
      const attachments = this.db.prepare(`SELECT track, data FROM attachments
        JOIN samples USING (hash) WHERE id = ? AND revision = ?`)
      for (const { track, data } of attachments.all(id, meta.revision)) {
        project.tracks[track].sample.data = data
      }
      return { ...meta, project }
    })
  }

  save(project, source, id, revision) {
    if (id !== undefined && (!Number.isSafeInteger(revision) || revision < 1)) {
      throw new ProjectError(400, 'Supply the current revision')
    }
    checkProject(project)
    // Keep audio out of repeated autosaves. The public project format always
    // round-trips as self-contained JSON, even after old revisions expire.
    const samples = []
    const tracks = project.tracks.map((track, index) => {
      if (!track.sample) return track
      const { data, ...sample } = track.sample
      samples.push({ index, data, hash: createHash('sha256').update(data).digest('hex') })
      return { ...track, sample }
    })
    const body = deflateRawSync(JSON.stringify({ ...project, tracks }), { level: 1 })

    return this.transaction('BEGIN IMMEDIATE', () => {
      if (id === undefined) {
        id = randomUUID()
        revision = 0
      } else {
        const current = this.db.prepare('SELECT MAX(revision) AS rev FROM revisions WHERE id = ?').get(id).rev
        if (!current) throw new ProjectError(404, 'Project not found')
        if (revision !== current) {
          throw new ProjectError(409, 'Project changed. Read it again before saving.', current)
        }
      }
      revision++
      const updatedAt = new Date().toISOString()
      const name = project.name
      this.db.prepare(`INSERT INTO revisions (${summary}, body) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(id, revision, name, updatedAt, source, body)
      for (const { index, hash, data } of samples) {
        this.db.prepare('INSERT OR IGNORE INTO samples VALUES (?, ?)').run(hash, data)
        this.db.prepare('INSERT INTO attachments VALUES (?, ?, ?, ?)').run(id, revision, index, hash)
      }
      if (revision > historyLimit) {
        this.db.prepare('DELETE FROM revisions WHERE id = ? AND revision <= ?')
          .run(id, revision - historyLimit)
        this.db.exec('DELETE FROM samples WHERE NOT EXISTS (SELECT 1 FROM attachments WHERE attachments.hash = samples.hash)')
      }
      return { id, revision, name, updatedAt, source, project }
    })
  }
}
