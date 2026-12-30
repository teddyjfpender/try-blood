// Optional Playwright check using the actual project library, HTTP/SSE
// server, Blood module and an independent stdio MCP process.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { connect, session, silence } from './mcp-client.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')

test('live agent edits and concurrent studio autosaves preserve both mixes', { timeout: 180000 }, async t => {
  const { run } = session(t)
  const server = run('server.mjs')
  const origin = (await server.read()).split(' ')[1]
  const { call } = await connect(run)
  const { id } = await call('create_project', { name: 'Live', preset: 'empty' })
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    timeout: 120000
  })
  const errors = []
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(45000)
    page.on('pageerror', e => errors.push(e.message))
    // Start on the real origin without mounting transport or audio hardware.
    await page.goto(origin + '/library.mjs')
    await page.evaluate(async () => {
      const { Library } = await import('/library.mjs')
      window.notices = []
      window.library = new Library({
        onOpen() {}, onStatus() {},
        onError(error) { throw error },
        onNotice(message) { window.notices.push(message) }
      })
      await window.library.start()
    })
    assert.equal(await page.evaluate(() => window.library.record.id), id)
    await call('edit_project', { id, revision: 1, project: { bpm: 126 } })
    await page.waitForFunction(() => window.library.record.revision === 2)
    assert.equal(await page.evaluate(() => window.library.project.bpm), 126)
    assert.ok((await page.evaluate(() => window.notices)).some(message => message.includes('Agent')))

    // A normal browser edit must become visible to the same agent.
    const writes = []
    page.on('request', request => {
      if (request.method() === 'PUT') writes.push(request.postDataBuffer().length)
    })
    await page.evaluate(async () => {
      window.library.edit(p => { p.tracks[3].pan = -0.45 })
      await window.library.flush()
    })
    assert.equal((await call('inspect_project', { id })).tracks[3].pan, -0.45)

    const data = silence(393216)
    await page.evaluate(async data => {
      const db = window.library
      db.edit(p => {
        p.tracks[3].sample = { name: 'A', data, start: 0, end: 1, root: 60, reverse: false }
      })
      await db.flush()
      db.edit(p => { p.tracks[3].sample.start = 0.25 })
      await db.flush()
    }, data)
    assert.ok(writes[1] > data.length)
    assert.ok(writes[2] < data.length / 10)
    const replacement = silence(800)
    await page.evaluate(async bytes => {
      const db = window.library
      db.edit(p => { p.tracks[3].sample.data = bytes })
      await db.flush()
      db.travel()
      await db.flush()
    }, replacement)
    assert.ok(writes.at(-1) > data.length)
    const latest = await call('inspect_project', { id })
    assert.equal(latest.tracks[3].sample.start, 0.25)

    // Mount the actual studio and check that live updates are visible.
    await page.goto(origin + '/#' + id)
    await page.locator('#project-name').waitFor()
    const changed = await call('edit_project', {
      id, revision: latest.revision, project: { name: 'Stage', bpm: 129 }
    })
    await page.waitForFunction(() => document.querySelector('#project-name')?.textContent === 'Stage')
    assert.match(await page.locator('#notice').textContent(), /Agent saved revision/)
    const tempo = page.getByLabel('Tempo', { exact: true })
    assert.equal(await tempo.inputValue(), '129')

    // Pause a real browser write before it reaches SQLite. Let the agent win
    // that revision, then release the request and check conflict recovery.
    const resume = Promise.withResolvers()
    await page.route(origin + '/api/projects/' + id, async route => {
      if (route.request().method() === 'PUT') await resume.promise
      await route.continue()
    })
    const pending = page.waitForRequest(request => request.method() === 'PUT')
    await tempo.fill('119')
    await tempo.blur()
    await pending
    try {
      await call('edit_project', { id, revision: changed.revision, project: { bpm: 140 } })
    } finally {
      resume.resolve()
    }
    await page.waitForFunction(() => document.querySelector('#project-name')?.textContent === 'Stage (local mix)')
    const local = new URL(page.url()).hash.slice(1)
    assert.notEqual(local, id)
    assert.equal(await tempo.inputValue(), '119')
    assert.match(await page.locator('#saving').textContent(), /Saved/)
    assert.equal((await call('inspect_project', { id })).bpm, 140)
    const copy = await call('inspect_project', { id: local })
    assert.equal(copy.bpm, 119)
    assert.equal(copy.name, 'Stage (local mix)')
    const stored = await (await fetch(origin + '/api/projects/' + local)).json()
    assert.equal(stored.project.tracks[3].sample.data, data)
    assert.equal((await call('list_projects')).projects.length, 2)
    assert.deepEqual(errors, [])
  } finally {
    if (errors.length) t.diagnostic(errors.join('\n'))
    await browser.close()
  }
})
