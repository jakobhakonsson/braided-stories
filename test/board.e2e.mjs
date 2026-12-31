// The outline: cards, summaries, dragging between the two columns.
import assert from 'node:assert/strict'
import path from 'node:path'
import { command, newFolder, query, quit, start, wait } from './harness.mjs'
import { COLOURS } from '../electron/store.js'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const data = newFolder()
const { ids } = novel(data)
const run = await start(data); const { page } = run
const cards = (k) => page.$$eval(`.cards >> nth=${k} >> .card`, (c) => c.map((x) => x.dataset.card)).then((l) => l.map((id) => ids.indexOf(id)))
const card = (i) => `.card[data-card="${ids[i]}"]`

await page.click('.tabs button:text-is("Outline")')
await page.waitForSelector('.card')
assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5]); assert.deepEqual(await cards(1), [6, 7, 8])
const notes = ['Anna leaves before dawn and tells nobody.', 'Bran finds the second door and does not open it.', 'The letter arrives. Cleo burns it unread.']
for (const i of [0, 1, 2]) await page.fill(`${card(i)} .synopsis`, notes[i])
await page.waitForTimeout(200)
assert.equal(query(data, 'SELECT synopsis FROM chapters WHERE id = ?', ids[1])[0].synopsis, notes[1])
const box = (i) => page.locator(card(i)).boundingBox()
const [first, second, empty] = [await box(0), await box(1), await box(3)]
assert.ok(second.y > first.y + first.height && second.x === first.x, 'one below the other')
await page.fill(`${card(1)} .synopsis`, notes[1] + ' ' + 'He hears someone breathing behind it. '.repeat(9))
const long = await box(1); assert.ok(long.height > second.height + 40, `grows: ${second.height} to ${long.height}`)
assert.ok(await page.$eval(`${card(1)} .synopsis`, (t) => t.scrollHeight <= t.clientHeight), 'all of it is visible')
await shot(page, '4-board')
await page.fill(`${card(1)} .synopsis`, notes[1]); assert.equal((await box(1)).height, second.height)
assert.ok(await page.$$eval('.card .chip', (c) => c.every((x) => x.scrollWidth <= x.clientWidth)), 'names are not cut off')
for (const w of [1500, 1200, 940]) {
  await run.app.evaluate(({ BrowserWindow }, x) => BrowserWindow.getAllWindows()[0].setSize(x, 820), w); await wait(150)
  assert.ok(await page.$$eval('.card', (c) => c.every((x) => x.scrollWidth <= x.clientWidth)), 'cards hold what is in them at ' + w)
}
await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1200, 820)); await wait(150)
assert.ok(empty.height <= 80, 'an empty card is small: ' + empty.height)
step('cards in book order, with saved summaries')

{ // A card can be picked up anywhere: by its name, title, summary, first line and number of words
  const spot = async (i, what) => { const r = await page.locator(`${card(i)} ${what}`).first().boundingBox(); return [r.x + Math.min(14, r.width / 2), r.y + r.height / 2] }
  const drag = async (from, i) => { const to = await box(i); await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(from[0] + 6, from[1] + 3); await page.mouse.move(to.x + 60, to.y + 20, { steps: 4 }); await page.mouse.move(to.x + 60, to.y + 6, { steps: 2 }); await page.mouse.up(); await wait(250) }
  for (const what of ['.title', '.synopsis', '.chip', 'small', '.badge', '.n']) {
    await drag(await spot(2, what), 0); assert.deepEqual(await cards(0), [2, 0, 1, 3, 4, 5], 'by its ' + what); assert.equal(await page.evaluate(() => document.activeElement.matches('textarea')), false)
    await drag(await spot(2, what), 3); assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5], 'and back by its ' + what)
  }
  await drag(await spot(3, '.summary'), 0); assert.deepEqual(await cards(0), [3, 0, 1, 2, 4, 5], 'by its first line'); await drag(await spot(3, '.summary'), 4)
  // Without moving it is a click, and in the field you are in, moving marks text
  const [x, y] = await spot(1, '.synopsis'); await page.mouse.click(x, y); const field = () => page.evaluate(() => { const t = document.activeElement; return [t.className, t.selectionStart, t.selectionEnd] })
  const [name, start] = await field(); assert.ok(name === 'synopsis' && start > 0 && start < 6, `the cursor is where you clicked: ${start}`)
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 90, y, { steps: 5 }); await page.mouse.up(); const [, a, b] = await field(); assert.ok(b - a > 5, 'text is marked'); assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5])
  await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement.blur())
  // Several, by the text of one of them
  await page.click(card(1), { modifiers: ['Control'], position: { x: 8, y: 30 } }); await page.click(card(2), { modifiers: ['Control'], position: { x: 8, y: 30 } })
  await drag(await spot(2, '.synopsis'), 0); assert.deepEqual(await cards(0), [1, 2, 0, 3, 4, 5]); await drag(await spot(1, '.title'), 3); assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5]); await page.keyboard.press('Escape')
}
step('drag a card from anywhere on it; a click still edits, and typing still marks text')

// Names are in the character's colour, and every colour can be read as text on a card (4.5:1), light and dark
for (const mode of ['light', 'dark']) {
  await run.app.evaluate(({ nativeTheme }, m) => { nativeTheme.themeSource = m }, mode); await wait(200)
  const worst = await page.evaluate((colours) => {
    const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
    const light = (css) => { pen.fillStyle = css; pen.fillRect(0, 0, 1, 1); const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const card = document.querySelector('.card'), chip = card.querySelector('.chip'), was = chip.style.getPropertyValue('--accent'), back = light(getComputedStyle(card).backgroundColor)
    const all = colours.map((c) => { chip.style.setProperty('--accent', c); const l = light(getComputedStyle(chip).color); return [Math.round((Math.max(l, back) + 0.05) / (Math.min(l, back) + 0.05) * 10) / 10, c] })
    chip.style.setProperty('--accent', was)
    return all.sort((a, b) => a[0] - b[0])
  }, COLOURS)
  assert.ok(worst[0][0] >= 4.5, mode + ' ' + worst.join(' ')); console.log('  ', mode, worst[0].join(' '))
}
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot(page, '4-board-dark'); await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
step('names in the character’s colour are readable')

// Without a summary, a card shows how its chapter begins; and an empty title keeps out of the way
const summary = page.locator(`${card(3)} .synopsis`), title = page.locator(`${card(3)} .title`)
const line = page.locator(`${card(3)} .summary p`); await line.waitFor()
const begins = await line.textContent(), begin = query(data, 'SELECT content FROM chapters WHERE id = ?', ids[3])[0].content
assert.ok(JSON.parse(begin).content[0].content[0].text.startsWith(begins.slice(0, 40)), begins)
assert.equal((await box(3)).height, second.height, 'one line, however long the text')
assert.ok(await page.evaluate(() => [...document.querySelectorAll('.card')].every((c) => c.getBoundingClientRect().right <= c.closest('.column').getBoundingClientRect().right)), 'and no wider than its column')
await summary.click({ force: true }); assert.equal(await summary.getAttribute('placeholder'), 'What happens here?'); assert.equal(await summary.inputValue(), '')
assert.equal(await line.count(), 0); await page.keyboard.press('Tab'); assert.equal(await line.textContent(), begins)
assert.equal(query(data, 'SELECT synopsis FROM chapters WHERE id = ?', ids[3])[0].synopsis, '', 'the first line is not saved as a summary')
const was = await title.inputValue(); await title.fill(''); await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement.blur())
const faint = () => title.evaluate((t) => getComputedStyle(t, '::placeholder').opacity)
await page.mouse.move(700, 60); assert.equal(await faint(), '0'); await shot(page, '4-first-lines'); await title.hover({ force: true }); assert.equal(await faint(), '1')
await page.mouse.move(700, 60); await title.focus(); assert.equal(await faint(), '1', 'with the keyboard, too'); await title.fill(was); await wait(200)
step('the first line instead of a question, and no empty titles')

const grab = { sourcePosition: { x: 8, y: 34 } }
assert.ok((await box(6)).x > first.x + first.width, 'what is not in the book is in a column on the right')
await page.dragAndDrop(card(4), card(1), { ...grab, targetPosition: { x: 200, y: 5 } })
await page.waitForFunction((id) => document.querySelectorAll('ol .row')[1].dataset.row === id, ids[4])
assert.deepEqual(await cards(0), [0, 4, 1, 2, 3, 5])
await page.dragAndDrop(card(8), card(0), { ...grab, targetPosition: { x: 200, y: 60 } })
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 7)
assert.deepEqual(await cards(0), [0, 8, 4, 1, 2, 3, 5])
await page.dragAndDrop(card(0), '.column:last-child .new-card', grab)
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 6)
assert.deepEqual(await cards(1), [6, 7, 0])
step('dragging cards within the book, into it and out of it')
for (const i of [6, 7, 0]) await page.dragAndDrop(card(i), '.column:first-child h2', grab)
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 9)
await page.waitForSelector('.column:last-child .hint'); await shot(page, '4-empty')
// Drop in the empty space far below the last card
const right = await page.locator('.column:last-child').boundingBox()
for (const i of [6, 7, 0]) await page.dragAndDrop(card(i), '.column:last-child', { ...grab, targetPosition: { x: 100, y: right.height - 30 } })
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 6)
assert.deepEqual((await cards(1)).sort(), [0, 6, 7]); assert.deepEqual(await cards(0), [8, 4, 1, 2, 3, 5])
step('an empty column takes a card anywhere')

await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1)); await wait(200)
await page.click(`${card(4)} .icon-button[aria-label^="Open"]`, { modifiers: ['Control'] })
await page.waitForSelector(`.pane:nth-child(2) [data-chapter="${ids[4]}"] .tiptap`)
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot(page, '4-split-dark')
await page.click('.pane:nth-child(2) .tiptap'); await page.keyboard.type('hello ')
await page.click(`${card(1)} .icon-button[aria-label^="Open"]`)
await page.waitForSelector(`.pane:nth-child(1) [data-chapter="${ids[1]}"] .tiptap`)
await command(run, 'board'); await page.waitForSelector('.card')
await page.click('.cards >> nth=0 >> .new-card button'); await wait(300)
await page.keyboard.type('Brand new')
await page.waitForFunction(() => [...document.querySelectorAll('ol .row b')].at(-1).textContent === 'Brand new')
step('open a card here or to the side; new cards')
// The toolbar shows only beside text
if (await page.locator('.pane').count() > 1) { await page.locator('.pane [aria-label^=Close]').last().click(); await wait(200) }
const shown = async (view, expected) => { await page.click(`.tabs button:text-is("${view}")`); await wait(200); assert.equal(await page.locator('.toolbar').count(), expected, view) }
await shown('Book', 1); assert.equal(await page.locator('.format-bar').count(), 1)
await shown('Outline', 0); assert.equal(await page.locator('.format-bar').count(), 0); assert.equal(await page.$eval('.sidebar', (s) => s.getBoundingClientRect().width), 0)
await page.click('.column .order'); await page.click('.orders:popover-open .option .main, .popover .option .main'); await page.keyboard.press('Escape')
 await shown('Characters', 0); await shown('Book', 1)
await page.click('.tabs button:text-is("Outline")', { modifiers: ['Control'] }); await wait(200)
assert.equal(await page.locator('.toolbar').count(), 1)
step('the toolbar is there for text, also side by side, and gone on the outline and chart')
assert.deepEqual(run.problems, [])
await quit(run)
console.log('Stage 4 passed')
