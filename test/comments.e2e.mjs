// Comments: adding them in every way there is, and keeping them on their words.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { command, newFolder, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const has = (cmd) => { try { execFileSync(cmd, ['--version'], { stdio: 'ignore' }); return true } catch { return false } }
const data = newFolder(); const { ids } = novel(data)
let run = await start(data); let { page } = run
const text = `[data-section="${ids[0]}"] .tiptap`
const saved = () => page.waitForFunction(() => document.querySelector('.status .saved')?.textContent === 'Saved')
await run.app.evaluate(({ BrowserWindow, nativeTheme }) => { nativeTheme.themeSource = 'light'; BrowserWindow.getAllWindows()[0].setSize(1500, 900) })
await page.waitForSelector(text)
/** Drag over the start of a paragraph, like a person selecting words. */
const select = async (n, chars) => {
  const at = await page.$eval(`${text} > p:nth-of-type(${n})`, (p, c) => { const w = document.createTreeWalker(p, 4); const t = w.nextNode(); const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, Math.min(c, t.length)); const b = r.getBoundingClientRect(); return [b.left + 1, b.right - 1, b.top + b.height / 2] }, chars)
  await page.mouse.move(at[0], at[2]); await page.mouse.down(); await page.mouse.move(at[1], at[2], { steps: 4 }); await page.mouse.up()
}
const add = async (body) => { await page.click('.toolbar button[aria-label^="Comment"]'); await page.waitForSelector('.comment textarea'); await page.keyboard.type(body); await page.keyboard.press('Control+Enter'); await page.waitForFunction((b) => [...document.querySelectorAll('.comment p')].some((p) => p.textContent === b), body) }

await select(1, 30); await add('Is this too slow an opening?')
await select(2, 20); await add('Check the timeline here.')
await select(3, 25); await add('Lovely.')
await saved()
assert.equal(await page.locator('.commented').count(), 3)
const layout = await page.evaluate(() => { const cards = [...document.querySelectorAll('.comment')].map((c) => c.getBoundingClientRect()); const sheet = document.querySelector('.chapter').getBoundingClientRect(); return { beside: cards.every((c) => c.left > sheet.right && c.right < innerWidth), apart: cards.every((c, i) => !i || c.top >= cards[i - 1].bottom) } })
assert.deepEqual(layout, { beside: true, apart: true })
await shot(page, '6-comments')
step('three comments, beside the page, not overlapping')

// Two easier ways: the button beside the selected text, and the right-click menu
const drop = async (body) => { await page.keyboard.type(body); await page.keyboard.press('Control+Enter'); await page.waitForFunction((b) => [...document.querySelectorAll('.comment p')].some((p) => p.textContent === b), body); const c = page.locator('.comment', { hasText: body }); await c.hover(); await c.locator('[aria-label^=Delete]').click(); await page.waitForFunction((b) => ![...document.querySelectorAll('.comment p')].some((p) => p.textContent === b), body) }
await page.click(`${text} > p:nth-of-type(4)`); assert.equal(await page.locator('.add-comment').count(), 0)
await select(4, 25); const button = await page.locator('.add-comment').boundingBox(), line = await page.$eval(`${text} > p:nth-of-type(4)`, (p) => { const r = p.getBoundingClientRect(); return [r.top, r.right] })
assert.ok(button.x > line[1] && Math.abs(button.y + 17 - line[0] - 12) < 16, 'beside the first line'); await shot(page, '6-add')
await page.click('.add-comment'); await page.waitForSelector('.comment textarea'); assert.equal(await page.locator('.add-comment').count(), 0); await drop('From the margin')
await run.app.evaluate(({ Menu }) => { const real = Menu.buildFromTemplate; Menu.buildFromTemplate = (items) => { const m = real.call(Menu, items); if (items.some((i) => i.label === 'Comment')) m.popup = () => { globalThis.menu = m }; return m } })
for (const some of [true, false]) { // on a selection, and on one word without selecting
  const at = await page.$eval(`${text} > p:nth-of-type(5)`, (p) => { const r = p.getBoundingClientRect(); return [r.left + 20, r.top + 10] })
  if (some) await select(5, 30); else await page.click(`${text} > p:nth-of-type(2)`)
  await page.mouse.click(at[0], at[1], { button: 'right' }); await wait(200)
  await run.app.evaluate(() => globalThis.menu.items.find((i) => i.label === 'Comment').click()); await page.waitForSelector('.comment textarea')
  const about = await page.$eval(`${text} > p:nth-of-type(5) .commented`, (c) => c.textContent); assert.ok(some ? about.length > 20 : /^\S+$/.test(about), about)
  await drop(some ? 'From the menu' : 'On one word')
}
await select(5, 30); await page.click('.add-comment'); await page.waitForSelector('.comment textarea'); await page.keyboard.type('Half done')
await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('command', 'save')); await page.waitForSelector('.saved-note')
const half = page.locator('.comment', { hasText: 'Half done' }); assert.equal(await half.locator('p').count(), 1, 'Ctrl+S keeps a comment you are writing'); await half.hover(); await half.locator('[aria-label^=Delete]').click(); await half.waitFor({ state: 'detached' })
step('a button beside the selection, and Comment in the right-click menu')

await page.click('.sidebar .slim:nth-child(1) .main'); await page.waitForFunction(() => document.querySelectorAll('.section').length === 3)
await page.waitForFunction(() => document.querySelectorAll('.comment').length === 3)
await page.click('.commented >> nth=1')
await page.waitForFunction(() => document.querySelector('.comment.active p')?.textContent === 'Check the timeline here.')
await page.click('.comment.active [aria-label="Edit comment"]'); await page.keyboard.press('Control+a'); await page.keyboard.type('Changed'); await page.click('.comment .primary')
await page.waitForFunction(() => document.querySelector('.comment.active p')?.textContent === 'Changed')
await page.click('.tabs button:text-is("Book")'); await page.waitForFunction(() => [...document.querySelectorAll('.comment p')].some((p) => p.textContent === 'Changed'))
step('the same comments in the character document and the book; click the text to find its comment; edit')

await page.click(`${text} > p:nth-of-type(1)`, { position: { x: 3, y: 8 } }); await page.keyboard.press('Home'); await page.keyboard.type('Before. ')
await saved()
assert.match(await page.textContent('.commented >> nth=0'), /^Snow had fallen/)
step('a comment stays on its words while the text around it changes')

const card = (body) => `.comment:has-text("${body}")`
await page.click(card('Changed')); await page.click(`${card('Changed')} [aria-label="Resolve comment"]`)
await page.waitForFunction(() => document.querySelectorAll('.comment').length === 2 && document.querySelectorAll('.commented').length === 2)
await command(run, 'resolved-comments'); await page.waitForSelector('.comment.resolved'); await page.click(card('Changed')); await page.click('[aria-label="Reopen comment"]')
await page.waitForFunction(() => !document.querySelector('.comment.resolved')); await command(run, 'resolved-comments')
await page.click(card('Lovely')); await page.click(`${card('Lovely')} [aria-label="Delete comment"]`)
await page.waitForFunction(() => document.querySelectorAll('.comment').length === 2)
await page.click('.toast button'); await page.waitForFunction(() => document.querySelectorAll('.comment').length === 3)
step('resolve, reopen, delete, undo')

// All of them hidden: nothing is lost, and the page stays where it is
const toggle = async () => { await page.click('.menubar button:text-is("View")'); await page.click('.entry:has-text("Show comments")'); await wait(200) }
const ticked = async () => { await page.click('.menubar button:text-is("View")'); const on = await page.getAttribute('.entry:has-text("Show comments")', 'aria-checked'); await page.keyboard.press('Escape'); return on }
const seen = () => page.evaluate(() => [document.querySelectorAll('.comment').length, document.querySelectorAll('.commented').length])
const place = () => page.$eval(`${text} > p:nth-of-type(6)`, (p) => Math.round(p.getBoundingClientRect().top)), before = await place()
await toggle(); assert.deepEqual(await seen(), [0, 0]); assert.equal(await place(), before); assert.equal(await page.textContent('.toolbar .count'), '3'); assert.equal(await ticked(), 'false'); await shot(page, '6-hidden')
await toggle(); assert.deepEqual(await seen(), [3, 3]); assert.equal(await ticked(), 'true'); assert.equal(await page.locator('.toolbar .count').count(), 0)
await toggle(); await select(5, 12); await page.click('.toolbar button[aria-label^="Comment"]'); await page.waitForSelector('.comment textarea'); assert.equal(await page.locator('.comment').count(), 4, 'a new one shows them all'); await page.keyboard.type('Being written')
await toggle(); assert.deepEqual(await seen(), [0, 0]); await toggle(); await page.waitForSelector('.comment p:text-is("Being written")'); { const c = page.locator('.comment', { hasText: 'Being written' }); await c.hover(); await c.locator('[aria-label^=Delete]').click(); await c.waitFor({ state: 'detached' }) }
step('hide and show all comments')

await select(4, 10); await page.click('.toolbar button[aria-label^="Comment"]'); await page.waitForSelector('.comment textarea'); await page.keyboard.press('Escape')
await page.waitForFunction(() => document.querySelectorAll('.comment').length === 3 && document.querySelectorAll('.commented').length === 3)
step('a cancelled comment leaves nothing behind')

// Send it to a reader, and get it back.
const out = path.join(data, 'out.docx')
const exportIt = async (withComments) => {
  await run.app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }) }, out)
  await page.click('.export'); await page.click('.choice label:has([value=docx])'); await page.setChecked('.modal .check input', withComments); await page.click('.modal .primary'); await page.waitForFunction(() => !document.querySelector('.modal'))
}
const pandoc = () => execFileSync('pandoc', [out, '--track-changes=all', '-t', 'markdown', '--wrap=none'], { encoding: 'utf8' })
await exportIt(false)
if (has('pandoc')) assert.ok(!/comment-start/.test(pandoc()), 'private unless asked for')
await exportIt(true)
if (has('pandoc')) { const md = pandoc(); assert.equal(md.match(/comment-start/g).length, 3); assert.match(md, /\[Is this too slow an opening\?\]\{\.comment-start[^}]*\}Snow had fallen all night/) }
let file = out
if (has('soffice')) { execFileSync('soffice', [`-env:UserInstallation=file://${data}/lo`, '--headless', '--convert-to', 'docx:MS Word 2007 XML', '--outdir', path.join(data, 'lo-out'), out], { stdio: 'ignore' }); file = path.join(data, 'lo-out', 'out.docx') }
await run.app.evaluate(({ dialog, Menu }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); for (const i of Menu.getApplicationMenu().items[0].submenu.items) if (i.label === 'Import…') i.click() }, file)
await page.waitForSelector('.import-file li'); await page.fill('.import-file input', 'Reader'); await page.click('.modal .primary')
await page.waitForFunction(() => !document.querySelector('.modal') && document.querySelectorAll('.comment').length === 3)
assert.deepEqual(await page.$$eval('.comment p', (l) => l.map((p) => p.textContent)), ['Is this too slow an opening?', 'Changed', 'Lovely.'])
assert.match(await page.textContent('.commented >> nth=0'), /^Snow had fallen all night/)
step('comments go out to Word and come back on the same words')

await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 700)); await wait(300)
await page.click('.commented >> nth=1'); await wait(200)
assert.equal(await page.$$eval('.comment', (l) => l.filter((c) => getComputedStyle(c).visibility === 'visible').length), 1)
await shot(page, '6-narrow')
step('a narrow window shows only the comment you click')
await toggle(); await quit(run); run = await start(data); page = run.page; await page.waitForSelector('.toolbar .count'); assert.equal((await seen())[0], 0, 'remembered')
await toggle(); await page.waitForFunction(() => document.querySelectorAll('.comment').length === 3)
assert.deepEqual(run.problems, [])
await quit(run); console.log('Comments passed')
