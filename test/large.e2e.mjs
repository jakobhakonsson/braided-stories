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
assert.deepEqual(run.problems, [])
await quit(run); console.log('Large novel passed')
