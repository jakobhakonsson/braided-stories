import assert from 'node:assert/strict'
import path from 'node:path'
import { command, newFolder, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const data = newFolder(); const { ids } = novel(data)
const run = await start(data); const { page, app } = run
await app.evaluate(({ BrowserWindow, nativeTheme, Menu }) => {
  nativeTheme.themeSource = 'light'; BrowserWindow.getAllWindows()[0].setSize(1400, 900)
  // The real menu is drawn by Windows, out of the test's reach. Catch it instead.
  const build = Menu.buildFromTemplate; Menu.buildFromTemplate = (items) => { const menu = build(items); menu.popup = () => { globalThis.shown = menu }; return menu }
})
const text = (id) => `[data-section="${id}"] .tiptap`
const menu = async (selector, label) => {
  await app.evaluate(() => { globalThis.shown = null })
  await page.click(selector, { button: 'right', position: { x: 120, y: 8 } })
  for (let i = 0; i < 20 && !(await app.evaluate(() => !!globalThis.shown)); i++) await wait(100)
  return app.evaluate((_e, l) => { const item = globalThis.shown.items.find((i) => i.label.startsWith(l)); if (!item) return false; item.click(); return true }, label)
}
const rows = () => page.$$eval('ol .row .main', (all) => all.map((r) => r.textContent))
const words = () => query(data, 'SELECT sum(words) AS n FROM chapters WHERE deleted_at IS NULL')[0].n
const all = words()
await page.waitForSelector(text(ids[0]))

// By hand
await page.click(`${text(ids[0])} > p:nth-child(2)`); await page.keyboard.press('End'); await page.keyboard.type(' Freshly typed. ')
assert.ok(await menu(`${text(ids[0])} > p:nth-child(5)`, 'Split'))
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 7); await wait(300)
assert.equal(await page.locator(`${text(ids[0])} > p`).count(), 4)
const made = query(data, 'SELECT id, content, character_id FROM chapters ORDER BY created_at DESC LIMIT 1')[0]
assert.equal(JSON.parse(made.content).content.length, 8); assert.equal(words(), all + 2)
assert.equal(query(data, 'SELECT character_id FROM chapters WHERE id = ?', ids[0])[0].character_id, made.character_id)
assert.equal((await page.$$eval('ol .row', (all) => all.map((r) => r.dataset.row)))[1], made.id)
await page.click(`${text(ids[0])} > p:nth-child(1)`); await page.keyboard.type('x'); for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z'); await wait(600)
assert.ok(await page.locator(`${text(ids[0])} > p`).count() <= 4, 'Ctrl+Z does not bring the second half back into the first')
step('right-click splits, right after the first half, for the same character')

await page.hover(`[data-row="${ids[0]}"]`); await page.click(`[data-row="${ids[0]}"] .row-menu button`); assert.equal(await page.locator('.popover:popover-open .option:has-text("Join")').count(), 0, 'nothing before the first one'); await page.keyboard.press('Escape')
await page.hover(`[data-row="${made.id}"]`); await page.click(`[data-row="${made.id}"] .row-menu button`); await page.click('.popover:popover-open .option:has-text("Join onto the end of Anna 1") button')
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 6); await wait(300)
assert.equal(await page.locator(`${text(ids[0])} > p`).count(), 12)
await page.click('.toast button'); await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 7); await wait(300)
assert.equal(await page.locator(`${text(ids[0])} > p`).count(), 4); assert.equal(await page.locator(`${text(made.id)} > p`).count(), 8)
step('join with the previous chapter, and undo')
assert.equal(await menu(`${text(ids[0])} > p:nth-child(1)`, 'Split'), true); await page.waitForSelector('text=already the start'); 
await app.evaluate(() => { globalThis.shown = null }); await page.click('.chapter .title', { button: 'right' }); await wait(300)
assert.ok(await app.evaluate(() => !globalThis.shown?.items.some((i) => i.label.startsWith('Split'))))

// Ctrl+Enter: at the cursor, ready to write on, and Ctrl+Z takes it back
{
  const id = ids[1], box = `[data-section="${id}"] .tiptap`, count = () => page.locator('ol .row').count(), n = await count(), total = words()
  const until = (want) => page.waitForFunction((x) => document.querySelectorAll('ol .row').length === x, want)
  const cursor = () => page.evaluate(() => { const s = getSelection(); return [s.anchorNode?.parentElement.closest('[data-chapter]')?.dataset.chapter, s.anchorOffset, document.activeElement.classList.contains('tiptap')] })
  await page.click(`.row[data-row="${id}"] .main`); await page.waitForSelector(box); const paragraphs = await page.locator(`${box} > p`).count()
  await page.click(`${box} > p:nth-child(4)`); await page.keyboard.press('Control+Enter'); await until(n + 1); await wait(900)
  const next = await page.evaluate((x) => document.querySelector(`ol .row[data-row="${x}"]`).nextElementSibling.dataset.row, id)
  assert.deepEqual(await cursor(), [next, 0, true]); assert.equal(await page.locator(`${box} > p`).count(), 3)
  await page.keyboard.press('Control+z'); await until(n); await wait(300)
  assert.equal(await page.locator(`${box} > p`).count(), paragraphs); assert.equal((await cursor())[0], id); assert.equal(words(), total)
  { const b = await page.locator(`${box} > p:nth-child(4)`).boundingBox(); await page.mouse.click(b.x + 20, b.y + b.height - 6) } await page.keyboard.press('End'); await page.keyboard.type(' Just written.'); await page.keyboard.press('Control+Enter'); await until(n + 1); await wait(900)
  assert.match(await page.textContent(`${box} > p:last-child`), /Just written\./); assert.equal(await page.locator(`${box} > p`).count(), 4, 'what was just written stays')
  await page.keyboard.type('X'); await page.keyboard.press('Control+z'); await wait(300); assert.equal(await count(), n + 1, 'after typing, Ctrl+Z is about the typing again')
  await page.click('.toast button'); await until(n); await wait(300)
  await page.click(`${box} > p:last-child`); await page.keyboard.press('Control+End'); await page.keyboard.press('Control+Enter'); await until(n + 1); await wait(900)
  await page.keyboard.type('A fresh one'); await wait(700)
  const [fresh] = query(data, "SELECT content, character_id FROM chapters WHERE content LIKE '%A fresh one%'"), [mine] = query(data, 'SELECT character_id FROM chapters WHERE id = ?', id)
  assert.equal(fresh.character_id, mine.character_id)
  await page.keyboard.press('Shift+Enter'); assert.equal(await count(), n + 1)
  const made = await page.evaluate((x) => document.querySelector(`ol .row[data-row="${x}"]`).nextElementSibling.dataset.row, id)
  await page.hover(`[data-row="${made}"]`); await page.click(`[data-row="${made}"] .row-menu button`); await page.click('.popover:popover-open .option:has-text("Delete") button'); await until(n)
}
step('Ctrl+Enter splits at the cursor, goes on in the new chapter, and Ctrl+Z undoes it')

// A long text with "Chapter 1" lines in it
await page.click('.new'); await page.waitForFunction(() => document.activeElement?.className.trim() === 'title')
await page.keyboard.type('All of it'); await page.keyboard.press('Enter')
for (const line of ['Some words before.', 'Chapter 1', 'The first text.', 'Part of him wanted to leave.', 'Chapter 2', 'The second text.', 'Chapter 3: The inn', 'The third text.']) { await page.keyboard.type(line); await page.keyboard.press('Enter') }
await page.waitForSelector('.split-hint'); assert.match(await page.textContent('.split-hint'), /3 chapters/)
await page.$eval('.split-hint', (e) => e.scrollIntoView({ block: 'center' })); await shot(page, '10-hint')
await page.click('.split-hint button:first-of-type'); await page.waitForSelector('.modal li')
assert.equal(await page.locator('.modal li').count(), 4)
await page.click('.modal li:nth-child(3) label'); assert.match(await page.textContent('.modal .primary'), /3 chapters/); await page.click('.modal li:nth-child(3) label')
await shot(page, '10-dialog')
await page.click('.modal .primary'); await page.waitForSelector('.modal', { state: 'detached' }); await wait(400)
let titles = await rows(); const at = titles.findIndex((t) => t.includes('All of it'))
assert.deepEqual(titles.slice(at, at + 4).map((t) => /All of it|Chapter \d(: The inn)?/.exec(t)?.[0]), ['All of it', 'Chapter 1', 'Chapter 2', 'Chapter 3: The inn'])
await page.waitForSelector('.split-hint', { state: 'detached' })
await shot(page, '10-split')
await page.click('.toast button'); await page.waitForSelector('.split-hint'); titles = await rows()
assert.ok(!titles.some((t) => t.includes('Chapter 2')))
await page.click('.split-hint button:last-of-type'); assert.equal(await page.locator('.split-hint').count(), 0)
step('finds the chapters in a long text, asks, splits, and can undo')

// The same for a character: the numbering is Braid's, so the lines themselves go
const long = query(data, "SELECT id FROM chapters WHERE title = 'All of it'")[0].id
await page.click(`[data-section="${long}"] .chip`); await page.click('.popover .option:has-text("Anna") .main'); await wait(300)
await page.click(`${text(long)} > p:nth-child(4)`); await command(run, 'find-chapters'); await page.waitForSelector('.modal li'); await page.click('.modal .primary'); await page.waitForSelector('.modal', { state: 'detached' }); await wait(400)
titles = await rows(); assert.ok(titles.some((t) => /AnnaThe inn/.test(t)), titles.join()); assert.ok(!titles.some((t) => t.includes('Chapter')))
const where = await page.$$eval('.where', (all) => all.map((w) => w.textContent)); assert.match(where[0], /^Chapter 1 in the book · Anna’s chapter 1$/)
assert.equal(await page.textContent(`[data-section="${ids[0]}"] .chip`), 'Anna')
step('for a character, chapters carry the name and are counted')
assert.deepEqual(run.problems, [])
await quit(run)
console.log('Split passed')
