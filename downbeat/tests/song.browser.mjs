// Exercise the portable release as a musician would. Read the download back
// independently of the renderer, including every channel of every bar.
import { createRequire } from 'node:module'
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { buildPortable } from '../portable.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const dir = await mkdtemp(join(tmpdir(), 'downbeat-song-'))
let browser
try {
  const candidate = process.argv[2]
  const file = candidate ? resolve(candidate) : join(dir, 'Downbeat.html')
  if (candidate) assert.equal(await readFile(file, 'utf8'), buildPortable(), 'Stale package')
  else await writeFile(file, buildPortable())
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--disable-gpu'], timeout: 120000,
  })
  const page = await browser.newPage({ offline: true, acceptDownloads: true })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(120000)
  await page.goto(pathToFileURL(file).href)
  await page.locator('[data-do="explore"]').first().click()
  await page.locator('[data-do="newProject:pulse"]').click()
  await page.waitForFunction(()=>document.title.startsWith('Neon Hours'))
  await page.locator('[data-do="export"]').click()
  const pending = page.waitForEvent('download', { timeout: 180000 })
  await page.locator('[data-do="download"]').click()
  const download = await pending
  assert.equal(download.suggestedFilename(), 'Neon Hours.wav')
  const pcm = await readFile(await download.path())
  assert.equal(pcm.toString('ascii', 0, 4), 'RIFF')
  assert.equal(pcm.readUInt32LE(4), pcm.length - 8)
  assert.equal(pcm.toString('ascii', 8, 16), 'WAVEfmt ')
  assert.equal(pcm.readUInt16LE(20), 1)
  assert.equal(pcm.readUInt16LE(22), 2)
  assert.equal(pcm.readUInt32LE(24), 44100)
  assert.equal(pcm.readUInt16LE(34), 24)
  assert.equal(pcm.readUInt32LE(40), pcm.length - 44)

  // At 126 BPM each four-beat bar is exactly 84,000 sample frames.
  const bar = 84000
  const frames = (pcm.length - 44) / 6
  assert.equal(frames, 44 * bar + 2 * 44100)
  let peak = 0
  let energy = 0
  let quietest = Infinity
  for (let start = 0; start < frames; start += bar) {
    const end = Math.min(start + bar, frames)
    const sum = [0, 0]
    for (let i = start; i < end; i++) {
      for (let ch = 0; ch < 2; ch++) {
        const sample = pcm.readIntLE(44 + i * 6 + ch * 3, 3) / 8388608
        peak = Math.max(peak, Math.abs(sample))
        sum[ch] += sample * sample
      }
    }
    energy += sum[0] + sum[1]
    if (start < 44 * bar) quietest = Math.min(quietest, Math.sqrt(Math.min(...sum) / bar))
  }
  assert.ok(quietest > 0.001, 'Unexpected silent bar or missing channel')
  assert.ok(peak < 0.99999, 'Clipped master')
  assert.deepEqual(errors, [])
  console.log({frames, seconds: frames / 44100, peak, rms: Math.sqrt(energy / frames / 2), quietest})
} finally {
  await browser?.close()
  await rm(dir, { recursive: true, force: true })
}
