// English is checked without asking Google for anything; another language only once it is ticked.
// Chromium writes down all its network traffic from the first moment, and that record is read here.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { newFolder, quit, start, wait } from './harness.mjs'
const step = (name) => console.log('✓', name)
const data = newFolder()
const asked = (file) => /gvt1\.com|dl\.google\.com/.test(fs.readFileSync(file, 'utf8'))

/** Types a word in the chapter and returns what a right-click on it says is misspelled. */
async function misspelled({ page, app }, word) {
  await app.evaluate(({ BrowserWindow, Menu }) => {
    Menu.prototype.popup = () => {} // a real one would wait for a click
    BrowserWindow.getAllWindows()[0].webContents.on('context-menu', (_e, params) => { globalThis.clicked = params.misspelledWord })
  })
  const text = page.locator('.section .tiptap, .chapter .tiptap').first()
  await text.click(); await page.keyboard.press('Control+a'); await page.keyboard.type(`${word} and `)
  for (let i = 0; i < 30; i++) {
    await wait(200)
    await app.evaluate(() => { globalThis.clicked = null })
    await text.locator('p').first().click({ button: 'right', position: { x: 12, y: 12 } })
    await wait(100)
    const found = await app.evaluate(() => globalThis.clicked)
    if (found) return found
  }
  return ''
}

// The installed Braid has only English on board, so it must not follow a computer that is set to Danish.
const danish = process.env.BRAID_APP ? ['--lang=da'] : []
let log = path.join(data, 'first.json'), run = await start(data, `--log-net-log=${log}`, ...danish)
assert.deepEqual(await run.app.evaluate(({ session }) => session.defaultSession.getSpellCheckerLanguages()), ['en-US'])
if (!(await run.page.locator('.tiptap').count())) await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('command', 'new-chapter'))
await run.page.waitForSelector('.tiptap')
assert.equal(await misspelled(run, 'wrongg'), 'wrongg')
// British, too: ticked in the menu, and still nobody is asked
await run.app.evaluate(({ session }) => session.defaultSession.setSpellCheckerLanguages(['en-GB']))
assert.equal(await misspelled(run, 'color'), 'color', 'the British dictionary is in use')
await quit(run)
assert.ok(fs.statSync(log).size > 1000, 'the traffic was recorded'); assert.equal(asked(log), false, 'nothing was asked of Google')
step('a first start checks English, American and British, without Google')

log = path.join(data, 'second.json'); run = await start(data, `--log-net-log=${log}`)
await run.app.evaluate(({ session }) => session.defaultSession.setSpellCheckerLanguages(['en-GB', 'da'])); await wait(1500)
await quit(run)
assert.ok(asked(log), 'the record does show it when Google is asked')
step('Danish is only downloaded once it is chosen')
console.log('Spelling passed')
