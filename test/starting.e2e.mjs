// A new project asks once how you want to start, and each tool is explained by itself once.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { newFolder, query, quit, start, wait } from './harness.mjs'

const data = newFolder(), shot = async (page, name) => { if (process.env.SHOTS) { await wait(300); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) } }
const file = path.join(data, 'Old draft.txt')
fs.writeFileSync(file, ['Chapter 1', 'The ferry left before dawn.', 'Chapter 2', 'Nobody waited on the quay.'].join('\n\n'))
let run = await start(data, '--keep-question'), { page, app } = run
const choose = (paths) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: !p, filePaths: p ?? [] }) }, paths)
const bubbles = () => page.locator('.info-bubble').count()

await page.waitForSelector('.modal.beginning'); await shot(page, '16-start')
await choose(null); await page.click('.way:nth-child(2)'); await wait(300); assert.equal(await page.locator('.way').count(), 2, 'still asking when no file was chosen')
await choose([file]); await page.click('.way:nth-child(2)'); await page.waitForSelector('.import-file li')
assert.equal(await page.locator('.beginning').count(), 0); assert.ok(await page.isChecked('.modal footer input'), 'into the book')
console.log('✓ a new project asks how you want to start, and importing goes on from there')

await page.waitForSelector('.info-bubble'); assert.equal(await bubbles(), 1); assert.match(await page.textContent('.info-bubble'), /Automatic chapters/); await shot(page, '16-split')
{ // Beside the window when there is room, and otherwise in a place of its own. Never over the list or the dropdown.
  const look = async (w) => { await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 820), w); await wait(300); return page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), b = r('.info-bubble'), over = (o) => b.left < o.right && o.left < b.right && b.top < o.bottom && o.top < b.bottom; return { beside: b.left >= r('.modal').right, seen: b.left >= 0 && b.right <= innerWidth && b.height > 40, covers: ['.fields select', '.fields input', '.import-file ul', '.import-file .choose'].filter((s) => over(r(s))), after: r('.split-way .info button').left >= r('.fields select').right } }) }
  assert.deepEqual(await look(1200), { beside: true, seen: true, covers: [], after: true })
  assert.deepEqual(await look(800), { beside: false, seen: true, covers: [], after: true }); await shot(page, '16-split-narrow'); await look(1200)
}
await page.keyboard.press('Escape'); assert.equal(await bubbles(), 0); assert.equal(await page.locator('.import-file').count(), 1, 'Esc closed only the explanation')
await page.hover('.fields .info button'); assert.equal(await bubbles(), 1); await page.mouse.move(5, 5); await wait(50); assert.equal(await bubbles(), 0)
await page.click('.modal footer .primary'); await page.waitForSelector('.toolbar .info-bubble'); assert.equal(await bubbles(), 1); await wait(200); await shot(page, '16-scissors')
const [b, i] = await page.evaluate(() => ['.info-bubble', '.toolbar .info button'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON())); assert.ok(b.top >= i.bottom && b.left >= 0 && b.right <= await page.evaluate(() => innerWidth)); assert.ok(b.bottom <= (await page.locator('.chapter').first().boundingBox()).y + 1, 'over the page')
await page.click('.tiptap'); assert.equal(await bubbles(), 0)
assert.equal(query(data, 'SELECT id FROM chapters WHERE deleted_at IS NULL').length, 2, 'the blank first chapter is gone')
await page.focus('.toolbar button[aria-label^="Scissors"]'); await page.keyboard.press('Tab'); assert.equal(await bubbles(), 1, 'by keyboard'); await page.keyboard.press('Tab'); assert.equal(await bubbles(), 0)
console.log('✓ the chapter divider and the scissors are each explained once, and later on hover')

await quit(run); run = await start(data, '--keep-question'); ({ page, app } = run); await wait(400)
assert.equal(await page.locator('.beginning').count(), 0); assert.equal(await bubbles(), 0)
await choose([file]); await page.click('.new button:has-text("Import")'); await page.waitForSelector('.import-file li'); await wait(200); assert.equal(await bubbles(), 0); await page.keyboard.press('Escape')
await page.click('[aria-label^="All projects"]'); await page.click('button.new-project'); await page.keyboard.press('Enter'); await page.waitForSelector('.beginning')
await page.keyboard.press('Escape'); await page.waitForSelector('.beginning', { state: 'detached' }); await page.waitForSelector('.tiptap')
{ // Choosing before the page has opened, on a slow computer: the cursor still gets there
  await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start'); await page.waitForSelector('button.new-project')
  const cpu = await page.context().newCDPSession(page); await cpu.send('Emulation.setCPUThrottlingRate', { rate: 20 })
  await page.evaluate(() => new MutationObserver((_, me) => { const way = document.querySelector('.way'); if (way) { me.disconnect(); window.early = !document.querySelector('main .tiptap'); way.click() } }).observe(document, { subtree: true, childList: true }))
  await page.click('button.new-project'); await page.keyboard.press('Enter'); await page.waitForSelector('.tiptap:focus', { timeout: 15000 }); console.log('  chosen before the page was there:', await page.evaluate(() => window.early))
  await cpu.send('Emulation.setCPUThrottlingRate', { rate: 1 })
}
await wait(200); await quit(run); run = await start(data, '--keep-question'); await wait(400); assert.equal(await run.page.locator('.beginning').count(), 0)
await quit(run); assert.deepEqual(run.problems, [])
console.log('✓ not again after a restart, but once for the next project, where Esc means from scratch')

{ // Numbers on a line of their own: those in a row are cut, others only when you say so
  const numbers = path.join(data, 'Numbers.txt'), own = newFolder()
  fs.writeFileSync(numbers, ['1', 'The ferry left before dawn.', '2.', 'Nobody waited on the quay.', '2048', 'That was the code.', '3', 'The end.'].join('\n\n'))
  const run = await start(own), { page, app } = run
  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }) }, numbers)
  await page.click('.new button:has-text("Import")'); await page.waitForSelector('.import-file li'); await page.keyboard.press('Escape')
  const rows = () => page.$$eval('.import-file li', (all) => all.map((li) => li.querySelector('b')?.textContent ?? 'uncut'))
  assert.deepEqual(await rows(), ['1', '2.', 'uncut', '3']); await shot(page, '17-numbers')
  await page.click('.uncut button'); assert.deepEqual(await rows(), ['1', '2.', '2048', '3'])
  await page.hover('.import-file li:nth-child(3)'); await page.click('.import-file li:nth-child(3) .quiet'); assert.deepEqual(await rows(), ['1', '2.', 'uncut', '3'])
  assert.equal(await page.locator('.import-file .problem').count(), 0, 'no text is missing')
  await page.fill('.import-file input', 'Ingrid'); await page.click('.modal footer .primary'); await page.waitForSelector('.modal', { state: 'detached' }); await wait(300)
  const saved = query(own, 'SELECT title, content FROM chapters WHERE deleted_at IS NULL ORDER BY rowid')
  assert.equal(saved.length, 3); assert.deepEqual(saved.map((c) => c.title), ['', '', '']); assert.ok(saved[1].content.includes('2048') && saved[1].content.includes('code'))
  { // A heading right above another one: no text, and nothing of it is lost
    const titled = path.join(own, 'Titled.txt'); fs.writeFileSync(titled, ['Chapter 1', 'Chapter 2', 'The tide turned.'].join('\n\n'))
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }) }, titled)
    await page.click('.new button:has-text("Import")'); await page.waitForSelector('.import-file li')
    assert.match(await page.textContent('.import-file li'), /^Chapter 1Only a title/); assert.equal(await page.locator('.import-file .problem').count(), 0); await page.keyboard.press('Escape')
  }
  await quit(run); assert.deepEqual(run.problems, [])
  console.log('✓ cuts at numbers on their own line, and leaves a number in the story alone')
}
console.log('Starting passed')
