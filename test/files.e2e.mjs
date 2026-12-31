// Import and export using only the app itself, so it runs anywhere.
// test/inout.e2e.mjs checks the same files more strictly, with other programs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { newFolder, quit, start } from './harness.mjs'
const data = newFolder()
const f = (name) => path.join(data, name)
fs.writeFileSync(f('Åse.txt'), 'Chapter 1\r\n\r\nSnow fell.\r\n\r\nChapter 2\r\n\r\nIt stopped.\r\n')
const run = await start(data); const { page, app } = run
const menu = (label) => app.evaluate(({ Menu }, l) => { for (const m of Menu.getApplicationMenu().items) for (const i of m.submenu.items) if (i.label === l) return void i.click() }, label)
const open = async (file) => { await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }) }, file); await menu('Import…'); await page.waitForSelector('.import-file li') }
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 700)) // no room beside the window: the explanation is above the list
await open(f('Åse.txt')); await page.waitForSelector('.info-bubble.inside')
const boxes = () => page.$$eval('.import-file li input', (all) => all.map((b) => b.checked))
await page.click('.import-file .select-all'); assert.deepEqual(await boxes(), [false, false]); assert.ok(await page.isDisabled('.modal .primary')); assert.match(await page.textContent('.import-file .choose'), /^0 of 2 chaptersSelect all$/)
await page.click('.import-file .select-all'); assert.deepEqual(await boxes(), [true, true]); if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/13-import.png' })
await page.click('.modal .primary')
await page.waitForFunction(() => document.querySelectorAll('.section').length === 2) // shows the character it just filled
await open(f('Åse.txt'))
await page.check('.modal footer input'); await page.click('.modal .primary')
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 2)
for (const [format, magic] of [['docx', 'PK'], ['pdf', '%PDF'], ['epub', 'PK']]) {
  await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }) }, f('out.' + format))
  await page.click('.export')
  await page.click(`.choice label:has([value=${format}])`)
  await page.click('.modal .primary')
  await page.waitForFunction(() => !document.querySelector('.modal') || document.querySelector('.modal .problem'), null, { timeout: 20000 })
  assert.equal(await page.locator('.modal .problem').count(), 0)
  assert.ok(fs.readFileSync(f('out.' + format)).subarray(0, 4).toString('latin1').startsWith(magic))
  console.log('✓', format, fs.statSync(f('out.' + format)).size, 'bytes')
}
await open(f('out.docx'))
assert.equal(await page.locator('.import-file li').count(), 2)
await page.keyboard.press('Escape')
assert.deepEqual(run.problems, [])

// A Word file per character, written by the menu and again on closing
const words = path.join(f('Word files'), 'My novel')
await app.evaluate(({ shell }) => { shell.openPath = async (p) => { globalThis.opened = p; return '' } })
await menu('Open Word files folder')
for (let i = 0; i < 50 && !(await app.evaluate(() => globalThis.opened)); i++) await new Promise((r) => setTimeout(r, 100))
assert.deepEqual(fs.readdirSync(words).sort(), ['About these files.txt', 'Åse.docx'])
const size = fs.readFileSync(path.join(words, 'Åse.docx'))
await page.click('.section .tiptap'); await page.keyboard.type('Written just before closing. ')
await quit(run)
assert.notDeepEqual(fs.readFileSync(path.join(words, 'Åse.docx')), size)
console.log('✓ a Word file per character, up to date after closing')

// It holds everything: import it into an empty novel and the chapters are back
const other = await start(newFolder())
await other.app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }) }, path.join(words, 'Åse.docx'))
await other.app.evaluate(({ Menu }) => { for (const m of Menu.getApplicationMenu().items) for (const i of m.submenu.items) if (i.label === 'Import…') i.click() })
await other.page.waitForSelector('.import-file li'); assert.equal(await other.page.locator('.import-file li').count(), 4)
assert.equal(await other.page.inputValue('.import-file input[list]'), 'Åse')
assert.match(await other.page.textContent('.import-file ul'), /Written just before closing/)
await quit(other); console.log('✓ and it can be imported again')

// A file held open by another program, the way Word does it on Windows
if (process.platform === 'win32') {
  const { spawn } = await import('node:child_process')
  const file = path.join(words, 'Åse.docx')
  const again = await start(data)
  await again.app.evaluate(({ dialog }) => { globalThis.told = []; dialog.showMessageBox = async (o) => { globalThis.told.push(o.message); return { response: 0 } } })
  const holder = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open($env:HELD, 'Open', 'ReadWrite', 'Read'); 'held'; Start-Sleep 60`], { env: { ...process.env, HELD: file } })
  await new Promise((r) => holder.stdout.once('data', r))
  await again.page.click('.section .tiptap'); await again.page.keyboard.type('While Word had it open. ')
  await again.app.evaluate(({ shell }) => { shell.openPath = async () => { globalThis.opened = true; return '' } })
  await again.app.evaluate(({ Menu }) => { for (const m of Menu.getApplicationMenu().items) for (const i of m.submenu.items) if (i.label === 'Open Word files folder') i.click() })
  await again.page.waitForSelector('text=Windows does not let Braid update', { timeout: 15000 })
  await again.page.click('[aria-label^="All projects"]')
  await again.page.waitForSelector('.start', { timeout: 15000 }); await new Promise((r) => setTimeout(r, 6000))
  assert.deepEqual(await again.app.evaluate(() => globalThis.told), [], 'the way back shows no message')
  const gone = new Promise((r) => holder.once('exit', r)); holder.kill(); await gone
  await again.page.click('.project'); await again.page.waitForSelector('.app')
  await quit(again)
  assert.deepEqual(fs.readdirSync(words).sort(), ['About these files.txt', 'Åse.docx'])
  console.log('✓ a file that is open is reported, and updated once it is closed')
}
console.log('Files passed')
