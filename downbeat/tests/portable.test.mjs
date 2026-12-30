import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildPortable} from '../portable.mjs'
import {createProject} from '../public/model.mjs'
import {request, persistent} from '../portable/store.mjs'

test('the portable page embeds every module, font, license, worklet and Blood artifact', () => {
  const html = buildPortable()
  assert.equal(buildPortable() === html, true)
  const data = html.match(/<script type="importmap">(.+)<\/script>/)[1]
  const {imports} = JSON.parse(data)
  const decode = url => Buffer.from(url.split(',')[1], 'base64').toString('utf8')
  const module = name => decode(imports['downbeat/public/' + name + '.mjs'])
  const wasm = readFileSync(new URL('../public/downbeat.wasm', import.meta.url))
  assert.ok(module('sequence').includes(wasm.toString('base64')))
  assert.ok(module('library').includes('downbeat/portable/store.mjs'))
  const worklet = module('audio/recorder').match(/addModule\("([^"]+)"\)/)[1]
  assert.ok(decode(worklet).includes("registerProcessor('downbeat-capture'"))
  for (const url of Object.values(imports)) {
    const code = decode(url)
    assert.ok(!/\/api\/|import\.meta\.url|import\('node:|\bfetch\(/.test(code))
    for (const [, name] of code.matchAll(/^import .*? from ['"]([^'"]+)['"]/gm))
      assert.ok(imports[name], 'Missing ' + name)
  }
  assert.equal(html.match(/url\(data:font\/woff2;base64,/g).length, 4)
  assert.equal(html.match(/-OFL\.txt"/g).length, 3)
  assert.ok(html.includes('BLOOD-LICENSE.txt'))
  assert.ok(!html.includes('src="app.mjs"'))
})

test('tab-only storage snapshots edits, keeps samples with their revisions and rejects stale writes', async () => {
  assert.equal(persistent, false)
  const p = createProject('empty')
  const data = 'data:audio/wav;base64,AQID'
  p.tracks[2].sample = {name:'test.wav', data, start:0, end:1, reverse:false, root:60}
  const pending = request('', {project:p}, 'POST')
  p.name = 'Later change'
  const first = await pending
  const path = '/' + first.id
  assert.notEqual(first.project.name, p.name)
  first.project.name = 'Mutated UI copy'
  assert.equal((await request(path)).project.name, 'Untitled')
  p.tracks[2].sample.data = null
  const edit = revision => request(path, {project:p, reuseSamples:true, revision}, 'PUT')
  const [a,b] = await Promise.allSettled([edit(1), edit(1)])
  assert.equal(a.value.revision, 2)
  assert.equal(b.reason.status, 409)
  p.bpm = 999
  await assert.rejects(edit(2), /bpm/)
  p.bpm = 125
  assert.equal((await request(path)).revision, 2)
  assert.equal((await request(path)).project.tracks[2].sample.data, data)
  assert.equal((await request(path + '/history/1')).project.name, 'Untitled')
  p.tracks[2].sample.data = 'data:audio/wav;base64,BAUG'
  await edit(2)
  assert.equal((await request(path)).project.tracks[2].sample.data, p.tracks[2].sample.data)
  assert.equal((await request(path + '/history/2')).project.tracks[2].sample.data, data)
  assert.deepEqual((await request(path + '/history')).history.map(v => v.revision), [3,2,1])
})

test('a sample survives expiry of the first revision that attached it', async () => {
  const p = createProject('empty')
  const data = 'data:audio/wav;base64,AAEC'
  p.tracks[6].sample = {name:'kit.wav', data, start:0, end:1, reverse:false, root:60}
  const {id} = await request('', {project:p}, 'POST')
  const path = '/' + id
  p.tracks[6].sample.data = null
  for (let revision = 1; revision <= 128; revision++) {
    p.bpm = 60 + revision
    await request(path, {project:p, reuseSamples:true, revision}, 'PUT')
  }
  assert.equal((await request(path + '/history')).history.length, 128)
  await assert.rejects(request(path + '/history/1'), /no longer available/)
  assert.equal((await request(path + '/history/2')).project.tracks[6].sample.data, data)
  assert.equal((await request(path)).project.tracks[6].sample.data, data)
})
