// The three lists in the left panel: drag the lines between them, and tell chapters without a title apart.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { newFolder, quit, start, wait } from './harness.mjs'
const { Store } = createRequire(import.meta.url)('../electron/store.js')
const data = newFolder(), store = new Store(path.join(data, 'novel.db'), { create: true })
const order = store.overview().orders[0].id, first = store.overview().chapters[0].id, eddie = store.createCharacter('Eddie')
for (let i = 1; i < 9; i++) store.createCharacter(`Person ${i}`)
const text = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] }] })
const make = (t, orderId, title = '') => { const id = store.createChapter({ characterId: eddie, orderId, title }); store.saveContent(id, text(t)); return id }
for (let i = 0; i < 20; i++) make(`In the book, number ${i}.`, order)
const loose = Array.from({ length: 12 }, (_x, i) => make(i ? `Beginning number ${i}, which goes on for a while.` : '', null, i === 1 ? 'The storm' : ''))
store.deleteChapter(first); store.close()
let run = await start(data), { page, app } = run
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 760)); await wait(500)
const sizes = () => page.evaluate(() => ['.chapters', '.shelf', '.people'].map((s) => document.querySelector(s).offsetHeight))
const close = (a, b, far = 2) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= far, `${a} and ${b}`))
const drag = async (n, by) => { const r = await page.locator('.divider').nth(n).boundingBox(), y = r.y + 4; await page.mouse.move(100, y); await page.mouse.down(); await page.mouse.move(100, y + by / 2); await page.mouse.move(100, y + by); await page.mouse.up(); await wait(100) }

await page.waitForSelector('.shelf .row')
const row = (i) => page.locator(`.shelf [data-row="${loose[i]}"]`)
assert.ok(!(await page.textContent('.shelf')).includes('Beginning number'), 'less text: how a chapter begins is in the tooltip'); assert.equal(await row(1).locator('small').textContent(), 'The storm')
await page.waitForFunction((id) => /Beginning number 2, which goes on for a while\./.test(document.querySelector(`.shelf [data-row="${id}"]`).outerHTML), loose[2])
console.log('✓ pointing at a chapter without a title says how it begins')

const auto = await sizes(); await drag(0, -80); close(await sizes(), [auto[0] - 80, auto[1] + 80, auto[2]])
await drag(1, 60); close(await sizes(), [auto[0] - 80, auto[1] + 140, auto[2] - 60])
await drag(0, -2000); const [top] = await sizes(); assert.equal(top, 84); await drag(1, 2000); assert.equal((await sizes())[2], 84)
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/15-panel.png` })
await page.locator('.divider').nth(1).dblclick(); await wait(100); close(await sizes(), auto, 0)
await page.locator('.divider').nth(0).focus(); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await wait(100); close(await sizes(), [auto[0] - 48, auto[1] + 48, auto[2]])
console.log('✓ drag a line, no list disappears, double-click for automatic, and the arrow keys')

await page.locator('.divider').nth(0).dblclick(); await wait(100); await drag(0, 40); const mine = await sizes(); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 640)); await wait(400)
const small = await sizes(), share = (s) => s.map((x) => Math.round((100 * x) / (s[0] + s[1] + s[2]))); close(share(small), share(mine), 1)
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 760)); await wait(400); close(await sizes(), mine)
await quit(run); run = await start(data); page = run.page; app = run.app; await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 760)); await wait(500); close(await sizes(), mine)
console.log('✓ in proportion after a resize, and remembered')

// Folding
const shown = () => page.evaluate(() => ['.chapters .list', '.shelf .list', '.people .list'].map((s) => document.querySelector(s).checkVisibility()))
const fold = (name) => page.click(`.sidebar .fold:text-is("${name}")`)
await fold('Not in the book'); await wait(200); assert.deepEqual(await shown(), [true, false, true]); assert.equal(await page.textContent('.shelf .count'), '12'); assert.equal(await page.locator('.divider').count(), 1)
const two = await sizes(); assert.ok(two[0] > mine[0] && two[2] > mine[2]); await drag(0, -50); assert.ok(Math.abs((await sizes())[0] - two[0] + 50) < 3)
await page.click('.heading .fold'); await wait(200); assert.deepEqual(await shown(), [false, false, true]); assert.equal(await page.textContent('.heading .count'), '20'); assert.equal(await page.locator('.divider').count(), 0)
{ const [end, bottom] = await page.evaluate(() => [document.querySelector('.people').getBoundingClientRect().bottom, innerHeight]); assert.ok(Math.abs(end - bottom) < 2, 'the last list takes the room') }
if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/15-folded.png` })
await quit(run); run = await start(data); page = run.page; app = run.app; await wait(300); assert.deepEqual(await shown(), [false, false, true])
await page.click('.heading .fold'); await wait(200)
{ // held over the folded list, it opens, and the chapter can be dropped at its place
  const held = await page.locator('.chapters .row').nth(1).getAttribute('data-row'), from = await page.locator('.chapters .row').nth(1).boundingBox(), head = await page.locator('.shelf h3').boundingBox()
  await page.mouse.move(from.x + 90, from.y + 12); await page.mouse.down(); await page.mouse.move(from.x + 95, from.y + 40, { steps: 3 }); await page.mouse.move(head.x + 60, head.y + 16, { steps: 4 }); await wait(800)
  assert.deepEqual(await shown(), [true, true, true]); const to = await page.locator('.shelf .row').nth(1).boundingBox(); await page.mouse.move(to.x + 60, to.y + 4, { steps: 4 }); await page.mouse.up(); await wait(400)
  assert.equal(await page.locator('.shelf .row').count(), 13); assert.equal(await page.locator('.shelf .row').nth(1).getAttribute('data-row'), held)
}
console.log('✓ fold a list, the others take its room, remembered, and it opens for a chapter held over it')
{ // To the last place of a list longer than its room, while the list below it is filled
  const rows = page.locator('.chapters .row'), id = await rows.nth(1).getAttribute('data-row'); await page.$eval('.chapters', (c) => { c.scrollTop = 0 })
  const from = await rows.nth(1).boundingBox(), before = await sizes(), box = await page.locator('.chapters').boundingBox()
  await page.mouse.move(from.x + 90, from.y + 12); await page.mouse.down(); await page.mouse.move(from.x + 95, from.y + 30, { steps: 3 }); await wait(200); assert.deepEqual(await sizes(), before, 'no list changes size')
  for (let i = 0; i < 120 && await page.$eval('.chapters', (c) => c.scrollTop + c.clientHeight < c.scrollHeight - 2); i++) { await page.mouse.move(box.x + 80 + (i % 2), box.y + box.height - 8); await wait(16) }
  const last = await rows.last().boundingBox(); await page.mouse.move(last.x + 80, last.y + last.height - 3, { steps: 2 }); await wait(80); await page.mouse.up(); await wait(300)
  assert.equal(await rows.last().getAttribute('data-row'), id)
}
console.log('✓ drag to the last place of a long list; nothing changes size meanwhile')
assert.deepEqual(run.problems, []); await quit(run); console.log('Panel passed')
