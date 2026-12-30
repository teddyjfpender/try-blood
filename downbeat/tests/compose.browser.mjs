// Exercise pointer editing and the files produced by the standalone app.
import {createRequire} from 'node:module'
import {readFile, mkdtemp, writeFile, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {buildPortable} from '../portable.mjs'

const {chromium}=createRequire(import.meta.url)('playwright')
const dir=await mkdtemp(join(tmpdir(),'compose-'))
const file=join(dir,'studio.html')
await writeFile(file,buildPortable())
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM||'/usr/bin/chromium',
  args:['--disable-gpu','--autoplay-policy=no-user-gesture-required'],
  timeout:120000
})
try {
  const page=await browser.newPage({offline:true,viewport:{width:1440,height:900}})
  page.setDefaultTimeout(90000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message.slice(0,150)))
  const button=k=>page.locator('[data-do="'+k+'"]').first()
  const click=k=>button(k).click()
  const set=(k,v)=>page.locator('[data-change="'+k+'"]').selectOption(''+v)
  const change=(k,v)=>page.locator('[data-field="'+k+'"]').evaluate((el,value)=>{
    el.value=value
    for(const type of ['input','change']) el.dispatchEvent(new Event(type,{bubbles:true}))
  },v)
  const download=async format=>{
    await click('export')
    await set('format',format)
    if(format==='wav') {
      await set('range','scene')
      await set('level',-16)
    }
    const receive=page.waitForEvent('download')
    await click('download')
    return readFile(await (await receive).path())
  }
  const snapshot=async()=>JSON.parse(await download('json'))
  const note=(at,tone)=>page.locator('[data-onset="'+at+'"][data-tone="'+tone+'"]')
  const drag=async(from,to)=>{
    await page.mouse.move(...from)
    await page.mouse.down()
    await page.mouse.move(...to,{steps:6})
    await page.mouse.up()
  }
  await page.goto(pathToFileURL(file).href)
  await click('explore')
  assert.equal(await page.locator('.album').count(),5)
  await click('auditionProject:duet')
  await page.waitForSelector('.listening')
  await click('auditionProject:duet')
  await click('newProject:concerto')
  await page.waitForSelector('.orchestration')
  assert.equal(await page.locator('.arr-clip').count(),64)
  await change('project.humanize',.54)
  await click('envelopes:0')
  await change('from.tempo',67)
  await change('to.tempo',90)
  await click('saveEnvelopes')
  const score=await snapshot()
  assert.equal(score.humanize,.54)
  assert.deepEqual(score.arrangement[0].tempo,[67,90])
  await click('partClip:1:4')
  await set('ghost',3)
  assert.ok(await page.locator('.ghost-note').count())
  await click('shape:short')
  assert.ok((await snapshot()).scenes[1].clips[4].steps.filter(Boolean).every(s=>s.gate<=.72))
  await click('undo')
  assert.deepEqual((await snapshot()).scenes[1].clips[4],score.scenes[1].clips[4])
  console.log('Auditioned a score, changed phrasing and tempo, opened a part and restored its articulations')

  await click('explore')
  await click('newProject:empty')
  await page.waitForFunction(()=>document.title.startsWith('Untitled'))
  await click('view:compose')
  await set('scoreLane',4)
  const coords=async()=>{
    const box=await page.locator('.score-paper').boundingBox()
    const n=await page.locator('.ruler i').count()
    const pitch=await page.locator('.staff-row').evaluateAll(rows=>+rows[Math.floor(rows.length/2)].dataset.midi)
    const r=await page.locator('[data-midi="'+pitch+'"]').boundingBox()
    return {pitch,point:(i,up=0)=>[box.x+box.width*(i+.32)/n,r.y+9-up*20]}
  }
  const {pitch,point}=await coords()
  await drag(point(1),point(3))
  await note(1,pitch).waitFor({timeout:8000})
  let handle=await note(1,pitch).locator('.resize-note').boundingBox()
  await drag([handle.x+handle.width/2,handle.y+7],point(4))
  assert.equal((await snapshot()).scenes[0].clips[4].steps[1].gate,4)
  await drag(point(1),point(3,2))
  await note(3,pitch+2).waitFor({timeout:8000})
  const moved=await note(3,pitch+2).boundingBox()
  assert.ok(Math.abs(moved.y+9-point(3,2)[1])<=2,'the pitch grid should stay under the pointer')
  await page.keyboard.press('ArrowUp')
  assert.equal(await note(3,pitch+3).count(),1)
  await page.keyboard.press('ArrowDown')
  assert.equal(await note(3,pitch+2).count(),1)
  await page.keyboard.down('Alt')
  await drag(point(3,2),point(9,1))
  await page.keyboard.up('Alt')
  assert.equal(await page.locator('.note').count(),2)
  await note(9,pitch+1).click({button:'right',timeout:8000})
  assert.equal(await page.locator('.note').count(),1)
  await click('save')
  await page.reload()
  await page.waitForSelector('.matrix')
  const clip=(await snapshot()).scenes[0].clips[4]
  assert.equal(clip.steps.filter(Boolean).length,1)
  assert.deepEqual(clip.steps[3].notes,[pitch+2])
  assert.equal(clip.steps[3].gate,4)
  console.log('Drew, resized, moved, copied, erased and reopened a note')

  await click('explore')
  await click('newProject:pocket')
  await page.waitForFunction(()=>document.title.startsWith('After'))
  await click('track:7')
  await click('rack:sample')
  await click('cuts')
  await click('detectCuts')
  await click('testCut:2')
  await page.locator('#printCuts').check()
  await click('saveCuts')
  const sample=await snapshot()
  assert.equal(sample.tracks[7].sample.cuts.length,15)
  assert.deepEqual(sample.scenes[1].clips[7].steps.map(s=>s.slice),Array.from({length:16},(_,i)=>i))
  const wav=await download('wav')
  assert.equal(wav.toString('ascii',0,4),'RIFF')
  assert.ok(wav.subarray(44).some(v=>v))
  await click('export')
  assert.match(await page.locator('.last-render').innerText(),/LUFS.*dBTP/)
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:390,height:844})
  await click('view:compose')
  await click('panRoll')
  assert.ok(await page.locator('.roll-scroll.pan').count())
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  console.log('Printed detected slices, measured a WAV and checked narrow-screen navigation')
} finally {
  await browser.close()
  await rm(dir,{recursive:true,force:true})
}
