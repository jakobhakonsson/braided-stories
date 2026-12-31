// Writing: typing in two views at once, saving, versions, deleting, closing, and a disk that refuses.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { command, kill, newFolder, query, quit, start, wait } from './harness.mjs'

const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(250); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)

const data = newFolder()
let run = await start(data)
let { page } = run

await page.waitForSelector('.tiptap')
await page.keyboard.type('The wall')
await page.keyboard.press('Enter')
await page.keyboard.type('"It\'s cold," Bran said -- and it was.')
await page.keyboard.press('Enter')
await page.keyboard.type('Second paragraph.')
assert.match(await page.textContent('.tiptap'), /“It’s cold,” Bran said — and it was\./)
step('title, Enter into the text, smart punctuation')

await page.keyboard.press('Shift+Home')
await page.click('.toolbar button[aria-label^="Italic"]')
assert.equal(await page.textContent('.tiptap em'), 'Second paragraph.')
step('toolbar formats the selection')

await page.click('.chip')
await page.fill('.popover input', 'Bran')
await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelector('.chip').textContent === 'Bran')
step('create a character from the chapter')

await page.click('.tiptap')
await page.keyboard.press('Control+End')
await page.keyboard.type(' LASTWORDS')
await wait(700)
await kill(run)
assert.match(JSON.stringify(query(data, 'SELECT content FROM chapters')), /LASTWORDS/)
step('killed the app 0.7 s after typing: nothing lost')

run = await start(data); page = run.page
await page.waitForSelector('.tiptap')
await page.click('.tiptap'); await page.keyboard.press('Control+End')
await page.keyboard.type('QUITNOW')
await quit(run)
assert.match(JSON.stringify(query(data, 'SELECT content FROM chapters')), /QUITNOW/)
assert.ok(fs.readdirSync(path.join(data, 'Backups', 'My novel')).filter((f) => f.endsWith('.braid')).length >= 1)
step('closing right after a keystroke saves it, and makes a backup')

run = await start(data); page = run.page
await page.click('.new button')
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 2)
await page.waitForFunction(() => document.activeElement.classList.contains('title'))
await page.keyboard.type('Ice')
await page.keyboard.press('Enter')
await page.keyboard.type('one two three')
await page.click('ol .row:nth-child(1) .main') // switch immediately, no pause
// The list opens the whole book, so both are there
await page.waitForFunction(() => { const t = [...document.querySelectorAll('.section .tiptap')].map((x) => x.textContent); return t.length === 2 && t[0].includes('QUITNOW') && t[1].includes('one two three') })
await page.locator('ol .row:nth-child(2) .main').dblclick() // on its own
await page.waitForFunction(() => document.querySelectorAll('.tiptap').length === 1 && document.querySelector('.tiptap').textContent.includes('one two three'))
step('switching chapters mid-sentence keeps the text')

const long = 'The snow kept falling on the old road. '.repeat(12)
await page.click('.tiptap'); await page.keyboard.press('Control+End')
await page.evaluate((t) => document.execCommand('insertText', false, t), long)
await wait(600)
await page.keyboard.press('Control+a'); await page.keyboard.press('Delete')
await wait(700)
await command(run, 'versions')
await page.waitForSelector('.versions .preview .tiptap')
assert.match(await page.textContent('.versions .preview .tiptap'), /snow kept falling/)
await shot(page, '1-versions')
await page.click('.versions .primary')
await page.waitForFunction(() => !document.querySelector('.modal') && document.querySelector('.tiptap').textContent.includes('snow kept'))
step('a deleted text comes back from an older version')

await command(run, 'find')
await page.fill('.find input', 'SNOW')
await page.waitForFunction(() => document.querySelector('.find .count').textContent === '12')
await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelector('.find .count').textContent === '2 of 12')
assert.equal(await page.locator('.found').count(), 12)
await page.keyboard.press('Escape')
await page.waitForFunction(() => !document.querySelector('.found'))
step('find')

await page.hover('ol .row:nth-child(2)')
await page.click('ol .row:nth-child(2) .icon-button')
await page.click('.popover .option:last-child .main')
await page.waitForSelector('.toast button')
assert.equal(await page.locator('ol .row').count(), 1)
await page.click('.toast button')
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 2)
await page.dblclick('ol .row:nth-child(2) .main'); await page.waitForSelector('.tiptap')
step('delete and undo')

await page.evaluate(() => {
  const dt = new DataTransfer()
  dt.setData('text/html', '<h1 class=x>Kapitel</h1><p class=MsoNormal><b>Bold</b> and <i>it</i><o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p><ul><li>listed words</li></ul>')
  document.querySelector('.tiptap').focus()
  document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
})
const html = await page.innerHTML('.tiptap')
assert.match(html, /<strong>Bold<\/strong> and <em>it<\/em>/)
assert.match(html, /listed words/)
const ids = await page.evaluate(() => [...document.querySelectorAll('.tiptap [data-id]')].map((n) => n.dataset.id))
assert.ok(ids.length > 3 && new Set(ids).size === ids.length, 'every paragraph has its own id')
step('paste from Word; paragraph ids are unique')

await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' }); await shot(page, '1-light')
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot(page, '1-dark')
await command(run, 'full-screen', true); await shot(page, '1-full'); await command(run, 'full-screen', false)

// Ctrl+S saves at once and says so, without taking the cursor out of the text
await page.click('.tiptap'); await page.keyboard.press('Control+End'); await page.keyboard.type('ATONCE')
assert.equal(await run.app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === 'Save').accelerator), 'CmdOrCtrl+S')
await command(run, 'save'); await page.waitForSelector('.saved-note'); assert.match(JSON.stringify(query(data, 'SELECT content FROM chapters')), /ATONCE/)
assert.match(await page.textContent('.saved-note'), /^Document saved!Braid actually saves your progress continuously, so no need to save manually\.$/)
await shot(page, '1-saved'); await command(run, 'save'); await command(run, 'save'); await page.keyboard.type(' ANDON'); assert.match(await page.textContent('.tiptap'), /ATONCE ANDON/)
assert.equal(await page.locator('.saved-note').count(), 1); await page.waitForSelector('.saved-note', { state: 'detached', timeout: 6000 })
step('Ctrl+S saves, says so once, and leaves by itself')

// A store that refuses to save must be loud, and must not lose the text.
await run.app.evaluate(({ ipcMain }) => {
  globalThis.realStore = ipcMain._invokeHandlers.get('store')
  ipcMain.removeHandler('store')
  ipcMain.handle('store', (e, m, a) => { if (m === 'saveContent') throw new Error('disk full'); return globalThis.realStore(e, m, a) })
})
run.problems.length = 0
await page.click('.tiptap'); await page.keyboard.press('Control+End'); await page.keyboard.type('RESCUED')
await page.waitForSelector('.status strong')
await command(run, 'save'); await page.waitForSelector('.saved-note.failed'); assert.match(await page.textContent('.saved-note'), /^!Not saved yet/); await shot(page, '1-not-saved')
await run.app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('store'); ipcMain.handle('store', globalThis.realStore) })
await page.waitForFunction(() => document.querySelector('.status .saved')?.textContent === 'Saved', null, { timeout: 6000 })
assert.match(JSON.stringify(query(data, 'SELECT content FROM chapters')), /RESCUED/)
assert.ok(run.problems.every((p) => /Save failed/.test(p)), run.problems.join('\n'))
step('a failing disk is reported, retried, and the text survives')

await quit(run)
console.log('Stage 1 passed')
