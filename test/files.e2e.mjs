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
await open(f('Åse.txt'))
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
await quit(run); console.log('Files passed')
