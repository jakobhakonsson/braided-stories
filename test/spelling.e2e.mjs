// English is checked without asking Google for anything; another language only once it is ticked.
// Chromium writes down all its network traffic from the first moment, and that record is read here.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { newFolder, quit, start, wait } from './harness.mjs'
const step = (name) => console.log('✓', name)
const data = newFolder()
const asked = (file) => /gvt1\.com|dl\.google\.com/.test(fs.readFileSync(file, 'utf8'))

/** Types a word in the chapter and returns what is underlined, once a right-click on it offers to correct it. */
async function misspelled({ page, app }, word) {
  await app.evaluate(({ Menu }) => { Menu.prototype.popup = function () { globalThis.clicked = this.items } }) // a real one would wait for a click
  const text = page.locator('.section .tiptap, .chapter .tiptap').first()
  await text.click(); await page.keyboard.press('Control+a'); await page.keyboard.type(`${word} and `)
  for (let i = 0; i < 30; i++) {
    await wait(200)
    await app.evaluate(() => { globalThis.clicked = null })
    await text.locator('p').first().click({ button: 'right', position: { x: 12, y: 12 } })
    await wait(200)
    if (await app.evaluate(() => globalThis.clicked?.some((i) => i.label === 'Add to dictionary'))) return page.textContent('.misspelled')
  }
  return ''
}
const rightClick = async (run, target) => {
  await run.app.evaluate(() => { globalThis.clicked = null }); await target.click({ button: 'right' })
  for (let i = 0; i < 30 && !(await run.app.evaluate(() => !!globalThis.clicked)); i++) await wait(100)
  return run.app.evaluate(() => globalThis.clicked?.map((i) => i.label))
}
/** Switches a language on or off, as a click in the Spelling menu does. */
const tick = (run, name) => run.app.evaluate(({ Menu }, n) => Menu.getApplicationMenu().items.find((m) => m.label === 'Spelling').submenu.items.find((i) => i.label === n).click(), name)
const choose = (run, n) => run.app.evaluate((_e, k) => globalThis.clicked[k].click(), n)
const underlined = ({ page }) => page.$$eval('.misspelled', (w) => w.map((x) => x.textContent))
const becomes = async (run, want) => { for (let i = 0; i < 40 && String(await underlined(run)) !== String(want); i++) await wait(100); assert.deepEqual(await underlined(run), want) }

// The installed Braid has only English on board, so it must not follow a computer that is set to Danish.
const danish = process.env.BRAID_APP ? ['--lang=da'] : []
let log = path.join(data, 'first.json'), run = await start(data, `--log-net-log=${log}`, ...danish)
assert.deepEqual(await run.app.evaluate(({ session }) => session.defaultSession.getSpellCheckerLanguages()), ['en-US'])
if (!(await run.page.locator('.tiptap').count())) await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('command', 'new-chapter'))
await run.page.waitForSelector('.tiptap')
assert.equal(await misspelled(run, 'wrongg'), 'wrongg')
// However it looks, and also in text that was there already
{
  const { page } = run, k = page.keyboard
  await choose(run, 0); await becomes(run, []); assert.equal(await page.textContent('.tiptap p'), 'wrong and ')
  await k.press('Control+a'); await k.press('Control+i'); await k.type('He writed it. '); await becomes(run, ['writed']) // typed in italics
  await k.press('Control+i'); await k.type('And mispelled'); await wait(300); await becomes(run, ['writed']); await k.type(' twice.'); await becomes(run, ['writed', 'mispelled'])
  for (const key of ['Control+b', 'Control+i', 'Control+u', 'Control+Shift+s']) { await k.press('Control+a'); await k.press(key); await wait(150); assert.deepEqual([...new Set((await underlined(run)).join('').match(/writed|mispelled/g))], ['writed', 'mispelled'], key) }
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/18-spelling.png' })
  await page.click('.tabs button:text-is("Chapter Overview")'); await page.waitForSelector('.card'); await page.click('.tabs button:text-is("Book")'); await page.waitForSelector('.tiptap')
  await becomes(run, ['writed', 'mispelled']) // nobody has clicked in it yet
  await page.click('.tiptap'); await k.press('Control+a'); await k.type('Zoltanna’s hat, Zoltanna. It’s 3rd, dont you see. '); await becomes(run, ['Zoltanna’s', 'Zoltanna', 'dont'])
  await rightClick(run, page.locator('.misspelled').nth(1))
  await run.app.evaluate(() => globalThis.clicked.find((i) => i.label === 'Add to dictionary').click()); await becomes(run, ['dont'])
  await rightClick(run, page.locator('.misspelled'))
  await run.app.evaluate(() => globalThis.clicked.find((i) => /^don'?t$/.test(i.label)).click()); await becomes(run, [])
}
step('misspelled words are underlined in any look, in text you open, and can be corrected or added')
// British, too: ticked in the menu, and still nobody is asked
await tick(run, 'British English'); await tick(run, 'American English')
assert.equal(await misspelled(run, 'color'), 'color', 'the British dictionary is in use')
await quit(run)
assert.ok(fs.statSync(log).size > 1000, 'the traffic was recorded'); assert.equal(asked(log), false, 'nothing was asked of Google')
step('a first start checks English, American and British, without Google')

log = path.join(data, 'second.json'); run = await start(data, `--log-net-log=${log}`)
await tick(run, 'Danish'); await wait(1500)
const file = path.join(data, 'Dictionaries', 'da-DK-3-0.bdic')
if (process.env.BRAID_APP) { // where the download can be reached: it is really used
  for (let i = 0; i < 100 && !fs.existsSync(file); i++) await wait(200)
  assert.ok(fs.existsSync(file), 'the Danish dictionary is there')
  await run.page.click('.tiptap'); await run.page.keyboard.press('Control+a'); await run.page.keyboard.type('Drengen sover, wrongg hus og colour ')
  await becomes(run, ['wrongg'])
  step('Danish and English are right in the same chapter')
}
await quit(run)
assert.ok(asked(log), 'the record does show it when Google is asked')
step('Danish is only downloaded once it is chosen')
console.log('Spelling passed')
