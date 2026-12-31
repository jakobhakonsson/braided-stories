// The zoom of the chart in the Characters tab, with a long novel and many characters.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { command, newFolder, quit, start, wait } from './harness.mjs'
const { Store } = createRequire(import.meta.url)('../electron/store.js')
const data = newFolder(), store = new Store(path.join(data, 'novel.db'), { create: true })
const order = store.overview().orders[0].id, names = ['Eskil', 'Margarethe', 'Bran', 'Cleo', 'Dagny Holm', 'Åse', 'Tove and Birk', 'Gudrun', 'Henrik', 'The Innkeeper']
const people = names.map((n) => store.createCharacter(n)), first = store.overview().chapters[0].id
const made = Array.from({ length: 60 }, (_x, i) => store.createChapter({ characterId: people[(i * 7) % 10], orderId: i < 50 ? order : null, title: `Chapter ${i}` }))
store.deleteChapter(first); store.createLink(made[0], made[14], 'They meet'); store.createLink(made[3], made[25]); store.close()
let run = await start(data), { page, app } = run
const shot = async (name) => { if (process.env.SHOTS) { await wait(300); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) } }
await app.evaluate(({ BrowserWindow, nativeTheme }) => { nativeTheme.themeSource = 'light'; BrowserWindow.getAllWindows()[0].setSize(1200, 760) }); await wait(500)
const percent = () => page.textContent('.percent'), fits = () => page.$eval('.chart', (c) => c.scrollWidth <= c.clientWidth && c.scrollHeight <= c.clientHeight)
const middle = (i) => page.$eval(`[data-dot="${made[i]}"]`, (d) => { const r = d.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })
const near = (a, b, far) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < far, `${a} and ${b}`)
await page.click('.tabs button:text-is("POV Characters")'); await page.waitForSelector('.dot'); await wait(500); assert.equal(await percent(), '100%'); assert.equal(await fits(), false)
await page.click('.fit'); await wait(300); assert.ok(await fits(), 'by character, all of it: ' + await percent()); { const z = await percent(); await page.click('.fit'); await wait(200); assert.equal(await percent(), z, 'a second Fit changes nothing') } await shot('14-fit')
await page.click('.switch button:text-is("By book order")'); await wait(400); await page.click('.fit'); await wait(300); assert.ok(await fits(), 'by book order, all of it'); await shot('14-fit-book'); console.log('  by book order:', await percent())
assert.equal(await page.$eval('.dot', (d) => d.offsetWidth >= 7), true); assert.ok(await page.$eval('.person b', (b) => parseFloat(getComputedStyle(b).fontSize)) >= 11)
console.log('✓ Fit shows the whole chart, and names stay readable')

await command(run, 'zoom-reset'); await wait(300); assert.equal(await percent(), '100%')
await page.locator(`[data-dot="${made[25]}"]`).evaluate((d) => d.scrollIntoView({ block: 'center', inline: 'center' })); await wait(100)
const at = await middle(25); await page.mouse.move(...at); await page.keyboard.down('Control'); for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 100); await wait(60) } await page.keyboard.up('Control'); await wait(300)
assert.equal(await percent(), '68%'); near(await middle(25), at, 25)
await page.click('.status [aria-label^="Zoom in"]'); assert.equal(await percent(), '75%'); await page.click('.status [aria-label^="Zoom out"]'); assert.equal(await percent(), '60%'); await shot('14-60')
console.log('✓ Ctrl and the wheel zoom around the pointer, and − and + work')

// Everything still works from further out
await page.click('.switch button:text-is("By character")'); await wait(300); await page.click('.fit'); await wait(300)
const [a, b] = [await middle(1), await middle(4)]; await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move(...b, { steps: 6 }); await page.mouse.up(); await page.waitForSelector('.note-editor'); assert.equal(await page.locator('.link').count(), 3); await page.keyboard.press('Escape')
await page.click('.person:has-text("Eskil")'); await page.waitForSelector('.profile'); await wait(400); assert.equal(await page.$eval('.head.open', (h) => h.offsetWidth), 420); await shot('14-open'); await page.keyboard.press('Escape')
// In the outline, the same people as a filter: names in full, on as many rows as that takes
await page.click('.tabs button:text-is("Chapter Overview")'); await page.waitForSelector('.totals'); await page.waitForFunction(() => /characters with spaces/.test(document.querySelector('.totals').textContent)); assert.match(await page.textContent('.totals'), /^50 chapters · 0 words · 0 characters with spaces$/)
assert.deepEqual(await page.$$eval('.filter span', (all) => all.filter((s) => s.scrollWidth > s.clientWidth).map((s) => s.textContent)), []); assert.ok((await page.locator('.filter').boundingBox()).height > 50); await shot('14-outline'); await page.click('.tabs button:text-is("POV Characters")'); await page.waitForSelector('.dot')
const zoomed = await percent(); await page.click('.tabs button:text-is("Book")'); await page.waitForSelector('.section'); assert.equal(await percent(), '100%', 'the page has its own zoom')
await page.click('.tabs button:text-is("POV Characters")'); await quit(run); run = await start(data); page = run.page; await page.waitForSelector('.dot'); assert.equal(await percent(), zoomed)
console.log('✓ lines and cards work when zoomed out, and the zoom is remembered apart from the page')
assert.deepEqual(run.problems, []); await quit(run); console.log('Zoom passed')
