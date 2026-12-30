// The menus in the top bar, and the bar under it.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { newFolder, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const data = newFolder(); const { ids } = novel(data)
const run = await start(data); const { page, app } = run
const step = (name) => console.log('✓', name)
const shot = async (name) => { if (process.env.SHOTS) { await wait(200); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) } }
const top = (label) => page.click(`.menubar button:text-is("${label}")`)
const entry = (label) => page.click(`.entry:has-text("${label}")`)
await page.waitForSelector('.section .tiptap')
assert.deepEqual(await page.$$eval('.menubar > div > button', (b) => b.map((x) => x.textContent)), ['File', 'Edit', 'View', 'Spelling'])
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
assert.equal(await page.textContent('.drag'), `My novel – Braid ${version}`)
await top('File'); await page.waitForSelector('.menu'); await shot('11-menu')
await top('Edit'); await wait(200); assert.equal(await page.getAttribute('.menu', 'aria-label'), 'Edit') // moving there opened it; the click keeps it
await top('Edit'); await page.waitForSelector('.menu', { state: 'detached' }); await top('File'); await page.waitForSelector('.menu')
await page.hover('.menubar button:text-is("View")'); await page.waitForSelector('.menu[aria-label=View]')
await entry('Outline'); await page.waitForSelector('.board'); assert.equal(await page.locator('.menu').count(), 0)
await page.keyboard.press('F10'); await page.waitForSelector('.menu[aria-label=File]')
await page.keyboard.press('ArrowRight'); await page.waitForSelector('.menu[aria-label=Edit]')
await page.keyboard.press('ArrowRight'); await page.waitForSelector('.menu[aria-label=View]'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter')
await page.waitForSelector('.chart')
await page.keyboard.press('Alt'); await page.waitForSelector('.menu[aria-label=File]'); await page.keyboard.press('Escape'); await page.waitForSelector('.menu', { state: 'detached' })
step('click, hover, F10, Alt and the arrow keys')

await page.click('.tabs button:text-is("Book")'); await page.waitForSelector('.section .tiptap')
const first = `[data-section="${ids[0]}"] .tiptap`
const text = () => page.textContent(first)
const before = await text()
await page.dblclick(`${first} p`, { position: { x: 20, y: 10 } })
const word = await page.evaluate(() => getSelection().toString()); assert.ok(word.trim())
await top('Edit'); await entry('Cut'); await wait(200); assert.notEqual(await text(), before)
await top('Edit'); await page.locator('.entry').filter({ hasText: /^Paste/ }).first().click(); await wait(300); assert.equal(await text(), before)
step('cut and paste keep working on the selection')
await top('View'); await entry('App colours: dark'); await wait(200)
await top('View'); assert.equal(await page.getAttribute('.entry:has-text("App colours: dark")', 'aria-checked'), 'true'); await shot('11-menu-dark'); await page.keyboard.press('Escape')
step('checked items')
await top('Spelling')
const danish = page.locator('.menu[aria-label=Spelling] .entry').filter({ hasText: 'Danish' }); await danish.click()
assert.equal(await danish.getAttribute('aria-checked'), 'true')
assert.ok((await app.evaluate(({ session }) => session.defaultSession.getSpellCheckerLanguages())).includes('da')); await shot('11-spelling')
await page.keyboard.press('Enter'); await wait(100); assert.equal(await danish.getAttribute('aria-checked'), 'false', 'it stays open, and Enter works too')
await danish.click(); await page.keyboard.press('Escape'); await top('Spelling'); await page.waitForSelector('.menu'); const used = await page.$$eval('.menu .entry', (all) => all.slice(0, 2).map((e) => [e.textContent, e.ariaChecked]))
assert.ok(used.some(([name, on]) => name === 'Danish' && on === 'true'), 'the ones in use come first'); await page.keyboard.press('Escape')
step('spelling languages')
await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start'); await top('File'); await page.waitForSelector('.menu')
assert.equal(await page.textContent('.drag'), `Braid ${version}`)
assert.equal(await page.isDisabled('.entry:has-text("Import")'), true); await shot('11-start'); await page.keyboard.press('Escape')
step('on the start page too')
assert.deepEqual(run.problems, []); await quit(run); console.log('Menu passed')
