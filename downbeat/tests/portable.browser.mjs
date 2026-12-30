// Optional integration suite. Run with a Playwright installation and a
// Chromium executable. The packager and generated page need neither package.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {buildPortable} from '../portable.mjs'

const {chromium} = createRequire(import.meta.url)('playwright')
const folder = mkdtempSync(join(tmpdir(), 'downbeat-portable-'))
const file = join(folder, 'Downbeat.html')
writeFileSync(file, buildPortable())
const url = pathToFileURL(file).href
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--autoplay-policy=no-user-gesture-required','--disable-gpu'],
  timeout: 120_000,
})
const failures = []
async function open(blocked = false) {
  const page = await browser.newPage({offline:true, viewport:{width:1440, height:900}})
  page.setDefaultTimeout(60_000)
  page.on('pageerror', error => failures.push(error.message.slice(0, 250)))
  page.on('console', info => {
    if (info.type() === 'error') failures.push(info.text().slice(0, 250))
  })
  page.on('request', req => {
    if (req.url() !== url && !/^(blob|data):/.test(req.url())) failures.push(req.url().slice(0, 120))
  })
  if (blocked) await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {get() { throw new DOMException('Blocked', 'SecurityError') }})
  })
  await page.goto(url)
  await page.locator('#project-name').waitFor()
  return page
}
const click = (page, name) => page.locator('[data-do="' + name + '"]').first().click()
async function downloaded(page, name) {
  const [download] = await Promise.all([page.waitForEvent('download'), click(page, name)])
  return readFileSync(await download.path())
}
async function exportFile(page, format) {
  await click(page, 'export')
  await page.locator('[data-change="format"]').selectOption(format)
  return downloaded(page, 'download')
}
async function tempo(page, bpm) {
  const input = page.locator('[data-change="bpm"]')
  await input.fill(String(bpm))
  await input.blur()
}
async function saved(page, label) {
  await page.waitForFunction(value => document.querySelector('#saving')?.textContent.includes(value), label)
}

try {
  const page = await open()
  await saved(page, 'In browser · v1')
  assert.equal(await page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].every(font => font.status === 'loaded')
  }), true)
  const clock = await page.locator('.counter').textContent()
  await click(page, 'play')
  await page.waitForFunction(value => document.querySelector('.counter').textContent !== value, clock)
  await click(page, 'view:fx')
  await click(page, 'capture')
  await page.locator('#top [data-do="capture"]').waitFor()
  await page.waitForTimeout(900)
  const wav = await downloaded(page, 'capture')
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt32LE(40), wav.length - 44)
  assert.ok(wav.subarray(44).some(byte => byte !== 0), 'Live capture should carry audible PCM')
  await click(page, 'play')
  console.log('Recorded', wav.length, 'bytes of stereo WAV using the embedded worklet')

  const initial = await page.locator('[data-change="bpm"]').inputValue()
  await tempo(page, 131)
  await saved(page, 'In browser · v2')
  await page.reload()
  await saved(page, 'In browser · v2')
  assert.equal(await page.locator('[data-change="bpm"]').inputValue(), '131')
  await click(page, 'projects')
  await click(page, 'history')
  await click(page, 'restore:1')
  await saved(page, 'In browser · v3')
  assert.equal(await page.locator('[data-change="bpm"]').inputValue(), initial)
  console.log('Restored a previous revision after editing and reloading')

  // Use the captured audio as a real sample. Trim the fixture to 8,192 frames.
  const sample = wav.subarray(0, 44 + 8192 * wav.readUInt16LE(32))
  sample.writeUInt32LE(sample.length - 8, 4)
  sample.writeUInt32LE(sample.length - 44, 40)
  await page.locator('#sample').setInputFiles({name:'tap.wav', mimeType:'audio/wav', buffer:sample})
  await saved(page, 'In browser · v4')
  await tempo(page, 132)
  await saved(page, 'In browser · v5')
  await page.reload()
  await saved(page, 'In browser · v5')
  const backup = await exportFile(page, 'json')
  const project = JSON.parse(backup)
  assert.equal(project.bpm, 132)
  assert.equal(project.tracks.find(t => t.sample).sample.data, 'data:audio/wav;base64,' + sample.toString('base64'))
  const midi = await exportFile(page, 'midi')
  assert.equal(midi.toString('ascii', 0, 4), 'MThd')
  const previous = page.url()
  await page.locator('#file').setInputFiles({name:'tap.downbeat.json', mimeType:'application/json', buffer:backup})
  await saved(page, 'In browser · v1')
  assert.notEqual(page.url(), previous)
  assert.deepEqual(JSON.parse(await exportFile(page, 'json')), project)
  await click(page, 'agent')
  assert.match(await page.locator('#modal').innerText(), /node downbeat\/server\.mjs/)
  await page.close()
  console.log('Reopened a project with its original sample and exported MIDI offline')

  const blocked = await open(true)
  await saved(blocked, 'Tab only · v1')
  await tempo(blocked, 133)
  await saved(blocked, 'Tab only · v2')
  const leavesEditsBehind = () => blocked.evaluate(() =>
    !dispatchEvent(new Event('beforeunload', {cancelable:true})))
  assert.ok(await leavesEditsBehind())
  assert.equal(JSON.parse(await downloaded(blocked, 'save')).bpm, 133)
  assert.equal(await leavesEditsBehind(), false)
  assert.deepEqual(failures, [])
  console.log('Tab-only fallback downloaded edits. No external requests or browser errors.')
} finally {
  await browser.close()
  rmSync(folder, {recursive:true, force:true})
}
