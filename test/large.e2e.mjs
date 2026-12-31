// A long novel: 60 chapters, about 170,000 words.
import assert from 'node:assert/strict'
import { command, newFolder, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const data = newFolder()
const { ids } = novel(data, { perCharacter: 20, paragraphs: 80, placed: 60 })
let t = Date.now()
const run = await start(data); const { page } = run
await page.waitForSelector('.tiptap'); console.log('open:', Date.now() - t, 'ms;', await page.textContent('.status'))
await wait(500)
const loaded = await page.evaluate(() => ({ editors: document.querySelectorAll('.tiptap').length, window: [innerWidth, innerHeight], pane: document.querySelector('.pane .scroll').clientHeight, sections: [...document.querySelectorAll('.section')].slice(0, 8).map((s) => Math.round(s.getBoundingClientRect().height)) }))
console.log(JSON.stringify(loaded))
assert.ok(loaded.editors <= 2, 'only nearby chapters are loaded')
await page.click(`.row[data-row="${ids[45]}"] .main`); await wait(1000)
const off = await page.evaluate((id) => { const p = document.querySelector('.pane .scroll').getBoundingClientRect().top; return document.querySelector(`[data-section="${id}"]`).getBoundingClientRect().top - p }, ids[45])
assert.ok(Math.abs(off) < 3, 'landed ' + off)
await wait(600)
assert.equal(await page.getAttribute('.row .main[aria-current=true] >> nth=0', 'aria-current'), 'true')
assert.equal(await page.$eval('.row:has(.main[aria-current=true])', (r) => r.dataset.row), ids[45])
await page.click(`[data-section="${ids[45]}"] .tiptap p:first-child`)
t = Date.now(); await page.keyboard.type('x'.repeat(100)); console.log('per keystroke:', (Date.now() - t) / 100, 'ms')
await command(run, 'find'); await page.fill('.find input', 'coming apart')
t = Date.now(); await page.waitForFunction(() => /^\d+$/.test(document.querySelector('.find .count').textContent)); console.log('find in book:', Date.now() - t, 'ms', await page.textContent('.find .count'))
await page.keyboard.press('Enter'); await page.waitForFunction(() => document.querySelector('.find .count').textContent.startsWith('1 of'))
const seen = () => { const r = document.querySelector('.found')?.getBoundingClientRect(); return !!r && r.top > 0 && r.top < innerHeight }
await page.waitForFunction(seen); await wait(600)
assert.ok(await page.evaluate(seen), 'the match stays on screen')
// The sidebar with 60 chapters: characters stay in view, and a chapter can be dragged a long way.
const people = await page.$eval('.people', (p) => { const r = p.getBoundingClientRect(); return { visible: r.bottom <= innerHeight, h: r.height } })
assert.ok(people.visible && people.h > 90, JSON.stringify(people))
await page.keyboard.press('Escape'); await page.$eval('.chapters', (c) => { c.scrollTop = 0 })
const from = await page.locator(`.row[data-row="${ids[1]}"]`).boundingBox(); const area = await page.locator('.chapters').boundingBox()
const tops = () => page.$$eval('.sidebar, .chapters, .shelf, .people, .chapters .row', (all) => all.map((e) => e.getBoundingClientRect().y + e.offsetHeight)), before = await tops()
await page.mouse.move(from.x + 80, from.y + 10); await page.mouse.down(); await page.mouse.move(from.x + 80, from.y + 40, { steps: 4 })
await wait(200); assert.deepEqual(await tops(), before, 'nothing moves or changes size when a drag starts')
const low = await page.locator('.people').boundingBox() // past the end of the list, which still scrolls it
for (let i = 0; i < 120 && await page.$eval('.chapters', (c) => c.scrollTop + c.clientHeight < c.scrollHeight - 2); i++) { await page.mouse.move(area.x + 80 + (i % 2), low.y + 50); await wait(16) }
const last = await page.locator(`.row[data-row="${ids[59]}"]`).boundingBox()
await page.mouse.move(last.x + 80, last.y + last.height - 3); await wait(60); await page.mouse.up()
await page.waitForFunction((id) => [...document.querySelectorAll('ol .row')].at(-1).dataset.row === id, ids[1])
{ // The heading of the empty list takes a chapter
  // After the drop the list may still scroll to the chapter you are reading. Wait until it is at rest, with the row in sight.
  await page.waitForFunction((id) => { const row = document.querySelector(`.row[data-row="${id}"]`), list = document.querySelector('.chapters'), r = row.getBoundingClientRect(), l = list.getBoundingClientRect(); const rest = window.lastTop === r.top && r.bottom <= l.bottom && r.top >= l.top; window.calm = rest ? (window.calm ?? 0) + 1 : 0; if (!rest) list.scrollTop = list.scrollHeight; window.lastTop = r.top; return window.calm > 3 }, ids[1], { polling: 60 })
  const row = await page.locator(`.row[data-row="${ids[1]}"]`).boundingBox(), head = await page.locator('.shelf.empty h3').boundingBox()
  await page.mouse.move(row.x + 80, row.y + 10); await page.mouse.down(); await page.mouse.move(row.x + 80, row.y + 20, { steps: 3 }); await page.mouse.move(head.x + 80, head.y + 18, { steps: 4 }); await wait(150)
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/7-drag.png' })
  await page.mouse.up(); await page.waitForSelector(`.shelf [data-row="${ids[1]}"]`)
  await page.click('.toast button'); await page.waitForSelector('.shelf.empty')
}
if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/7-long.png' })
console.log('✓ long sidebar')
assert.deepEqual(run.problems, [])
await quit(run); console.log('Large novel passed')
