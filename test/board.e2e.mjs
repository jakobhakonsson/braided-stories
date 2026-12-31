// The outline: cards, summaries, dragging between the two columns.
import assert from 'node:assert/strict'
import path from 'node:path'
import { command, newFolder, query, quit, start, wait } from './harness.mjs'
import { accent, GRID } from '../src/colours.ts'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const data = newFolder()
const { ids } = novel(data)
const run = await start(data); const { page } = run
const cards = (k) => page.$$eval(`.cards >> nth=${k} >> .card`, (c) => c.map((x) => x.dataset.card)).then((l) => l.map((id) => ids.indexOf(id)))
const card = (i) => `.card[data-card="${ids[i]}"]`

await page.click('.tabs button:text-is("Chapter Overview")')
await page.waitForSelector('.card')
assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5]); assert.deepEqual(await cards(1), [6, 7, 8])
const notes = ['Anna leaves before dawn and tells nobody.', 'Bran finds the second door and does not open it.', 'The letter arrives. Cleo burns it unread.']
const isOpen = () => page.$$eval('.card.unfolded', (c) => c.map((x) => x.dataset.card)).then((l) => l.map((id) => ids.indexOf(id)))
const toggle = async (i) => { await page.click(card(i), { position: { x: 8, y: 14 } }); await wait(60) } // beside the fields
const write = async (i) => { await page.hover(card(i)); await page.click(`${card(i)} [aria-label="Chapter menu"]`); await page.click('.row-menu button:has-text("Write a summary")'); await page.waitForFunction(() => document.activeElement.className === 'synopsis') }
assert.equal(await page.locator('.card textarea').count(), 0, 'one line for each chapter')
for (const i of [0, 1, 2]) { await toggle(i); assert.deepEqual(await isOpen(), [i], 'one at a time'); assert.equal(await page.locator(`${card(i)} .synopsis`).count(), 0, 'no empty field'); await write(i); await page.keyboard.type(notes[i]) }
await toggle(2); assert.deepEqual(await isOpen(), [], 'a second click folds it')
await page.waitForTimeout(200)
assert.equal(query(data, 'SELECT synopsis FROM chapters WHERE id = ?', ids[1])[0].synopsis, notes[1])
const box = (i) => page.locator(card(i)).boundingBox()
const [first, second, empty] = [await box(0), await box(1), await box(3)]
assert.ok(second.y > first.y + first.height && second.x === first.x, 'one below the other')
await toggle(1); const open = await box(1); await page.fill(`${card(1)} .synopsis`, notes[1] + ' ' + 'He hears someone breathing behind it. '.repeat(9))
const long = await box(1); assert.ok(long.height > open.height + 40, `grows: ${open.height} to ${long.height}`)
assert.ok(await page.$eval(`${card(1)} .synopsis`, (t) => t.scrollHeight <= t.clientHeight), 'all of it is visible')
await shot(page, '4-board')
await page.fill(`${card(1)} .synopsis`, notes[1]); assert.equal((await box(1)).height, open.height); await page.keyboard.press('Escape'); await wait(60); assert.deepEqual(await isOpen(), []); assert.equal((await box(1)).height, second.height)
assert.ok(await page.$$eval('.card .chip', (c) => c.every((x) => x.scrollWidth <= x.clientWidth)), 'names are not cut off')
for (const w of [1500, 1200, 940]) {
  await run.app.evaluate(({ BrowserWindow }, x) => BrowserWindow.getAllWindows()[0].setSize(x, 820), w); await wait(150)
  assert.ok(await page.$$eval('.card', (c) => c.every((x) => x.scrollWidth <= x.clientWidth)), 'cards hold what is in them at ' + w)
}
await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1200, 820)); await wait(150)
assert.ok(empty.height <= 42 && empty.height === second.height, 'an empty card is small: ' + empty.height)
{ // With the keyboard: Enter unfolds, the arrows go on to the next, Esc folds. The tools come with the pointer or the keyboard.
  const tools = (i) => page.$eval(`${card(i)} .tools`, (t) => getComputedStyle(t).opacity)
  await page.mouse.move(700, 60); await wait(250); await page.evaluate(() => document.activeElement.blur()); assert.equal(await tools(4), '0'); await page.hover(card(4)); await wait(250); assert.equal(await tools(4), '1')
  await page.focus(card(0)); await page.keyboard.press('Enter'); await wait(60); assert.deepEqual(await isOpen(), [0])
  for (const i of [1, 2]) { await page.keyboard.press('ArrowDown'); await wait(60); assert.deepEqual(await isOpen(), [i]) }
  await page.keyboard.press('ArrowUp'); await wait(60); assert.deepEqual(await isOpen(), [1]); await page.keyboard.press('Escape'); await wait(60); assert.deepEqual(await isOpen(), [])
  assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5])
}
step('one line for each chapter; a click or the keyboard unfolds one at a time, with a saved summary')

{ // A card can be picked up anywhere: by its name, title, summary, first line and number of words
  const spot = async (i, what) => { const r = await page.locator(`${card(i)} ${what}`).first().boundingBox(); return [r.x + Math.min(14, r.width / 2), r.y + r.height / 2] }
  const drag = async (from, i) => { const to = await box(i); await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(from[0] + 6, from[1] + 3); await page.mouse.move(to.x + 60, to.y + 20, { steps: 4 }); await page.mouse.move(to.x + 60, to.y + 6, { steps: 2 }); await page.mouse.up(); await wait(250) }
  for (const what of ['.chip', 'small', '.badge', '.n']) {
    await drag(await spot(2, what), 0); assert.deepEqual(await cards(0), [2, 0, 1, 3, 4, 5], 'by its ' + what); assert.equal(await page.evaluate(() => document.activeElement.matches('textarea')), false)
    await drag(await spot(2, what), 3); assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5], 'and back by its ' + what)
  }
  for (const what of ['.title', '.synopsis']) { // unfolded
    if (!(await isOpen()).includes(2)) await toggle(2)
    await drag(await spot(2, what), 0); assert.deepEqual(await cards(0), [2, 0, 1, 3, 4, 5], 'by its ' + what)
    await drag(await spot(2, what), 3); assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5], 'and back by its ' + what)
  }
  await toggle(1); await wait(100)
  // Without moving it is a click, and in the field you are in, moving marks text
  const [x, y] = await spot(1, '.synopsis'); await page.mouse.click(x, y); const field = () => page.evaluate(() => { const t = document.activeElement; return [t.className, t.selectionStart, t.selectionEnd] })
  const [name, start] = await field(); assert.ok(name === 'synopsis' && start > 0 && start < 6, `the cursor is where you clicked: ${start}`)
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 90, y, { steps: 5 }); await page.mouse.up(); const [, a, b] = await field(); assert.ok(b - a > 5, 'text is marked'); assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5])
  await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement.blur())
  // Several, by the text of one of them
  await page.click(card(1), { modifiers: ['Control'], position: { x: 8, y: 14 } }); await page.click(card(2), { modifiers: ['Control'], position: { x: 8, y: 14 } })
  await drag(await spot(2, '.chip'), 0); assert.deepEqual(await cards(0), [1, 2, 0, 3, 4, 5]); await drag(await spot(2, '.chip'), 3); assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5]); await page.keyboard.press('Escape')
}
step('drag a card from anywhere on it; a click still edits, and typing still marks text')

// Names are in the character's colour, and every colour of the grid can be read as text on a card, also a selected one (4.5:1), light and dark
for (const mode of ['light', 'dark']) {
  await run.app.evaluate(({ nativeTheme }, m) => { nativeTheme.themeSource = m }, mode); await wait(200)
  const worst = await page.evaluate((colours) => {
    const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
    const light = (css) => { pen.fillStyle = css; pen.fillRect(0, 0, 1, 1); const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const contrast = (a, b) => Math.round((Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05) * 10) / 10
    const card = document.querySelector('.card'), was = card.getAttribute('style'), chip = card.querySelector('.chip'), badge = card.querySelector('.badge'), all = []
    card.dataset.selected = ''; const inner = badge.getAttribute('style')
    for (const [name, style] of colours) {
      for (const e of [card, badge]) for (const [k, v] of Object.entries(style)) e.style.setProperty(k, v)
      const back = getComputedStyle(card).backgroundColor, own = getComputedStyle(badge)
      if (own.backgroundColor === 'rgba(0, 0, 0, 0)') throw new Error('no circle in ' + name)
      all.push([contrast(getComputedStyle(chip).color, back), name], [contrast(own.color, own.backgroundColor) + 1.5, name + ' letter'])
      const tag = document.querySelectorAll('.filter button')[1], normal = tag.getAttribute('style'); for (const [k, v] of Object.entries(style)) tag.style.setProperty(k, v)
      for (const on of ['false', 'true']) { tag.setAttribute('aria-pressed', on); const t = getComputedStyle(tag); all.push([contrast(t.color, t.backgroundColor), name + (on === 'true' ? ' chosen tag' : ' tag')]) }
      tag.setAttribute('aria-pressed', 'false'); tag.setAttribute('style', normal)
      if (contrast(own.backgroundColor, back) < 1.3 && /rgba\(0, 0, 0, 0\)/.test(own.boxShadow)) all.push([0, name + ' cannot be seen'])
    }
    card.setAttribute('style', was); badge.setAttribute('style', inner); delete card.dataset.selected
    return all.sort((a, b) => a[0] - b[0])
  }, GRID.flat().map((c) => [c, accent(c)]))
  assert.ok(worst[0][0] >= 4.5, mode + ' ' + worst.join(' ')); console.log('  ', mode, worst[0].join(' '))
}
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot(page, '4-board-dark'); await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
step('names in the character’s colour are readable')

// Without a summary, an unfolded card shows how its chapter begins
await toggle(3); const line = page.locator(`${card(3)} .summary p`); await line.waitFor()
const begins = await line.textContent(), begin = query(data, 'SELECT content FROM chapters WHERE id = ?', ids[3])[0].content
assert.ok(JSON.parse(begin).content[0].content[0].text.startsWith(begins.slice(0, 40)), begins)
assert.ok(begins.length <= 400); assert.equal(await page.locator(`${card(3)} .synopsis`).count(), 0, 'no empty line for a summary'); assert.equal(query(data, 'SELECT synopsis FROM chapters WHERE id = ?', ids[3])[0].synopsis, '', 'the first line is not saved as a summary')
await shot(page, '4-unfolded'); await toggle(1); await page.waitForSelector(`${card(1)} .synopsis`); assert.equal(await page.locator(`${card(1)} .summary p`).count(), 0, 'a summary replaces it'); await toggle(1)
{ // Left empty, the field goes away again. A summary you empty stays until you leave it.
  await write(3); assert.deepEqual(await isOpen(), [3], 'from a folded card too'); await page.keyboard.press('Escape'); await wait(60); assert.deepEqual(await isOpen(), []); await toggle(3); assert.equal(await page.locator(`${card(3)} .synopsis`).count(), 0)
  await write(3); await page.keyboard.type('Brief.'); await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); assert.equal(await page.locator(`${card(3)} .synopsis`).count(), 1); await page.focus(card(3)); await wait(60); assert.equal(await page.locator(`${card(3)} .synopsis`).count(), 0); await toggle(3)
}
step('an unfolded card shows the summary, or else how the chapter begins')

const grab = { sourcePosition: { x: 8, y: 14 } }
assert.ok((await box(6)).x > first.x + first.width, 'what is not in the book is in a column on the right')
await page.dragAndDrop(card(4), card(1), { ...grab, targetPosition: { x: 200, y: 5 } })
await page.waitForFunction((id) => document.querySelectorAll('ol .row')[1].dataset.row === id, ids[4])
assert.deepEqual(await cards(0), [0, 4, 1, 2, 3, 5])
await page.dragAndDrop(card(8), card(0), { ...grab, targetPosition: { x: 200, y: 5 } })
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 7)
assert.deepEqual(await cards(0), [8, 0, 4, 1, 2, 3, 5])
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
await shown('Chapter Overview', 0); assert.equal(await page.locator('.format-bar').count(), 0); assert.equal(await page.$eval('.sidebar', (s) => s.getBoundingClientRect().width), 0)
await page.click('.column .order'); await page.click('.orders:popover-open .option .main, .popover .option .main'); await page.keyboard.press('Escape')
 await shown('POV Characters', 0); await shown('Book', 1)
await page.click('.tabs button:text-is("Chapter Overview")', { modifiers: ['Control'] }); await wait(200)
assert.equal(await page.locator('.toolbar').count(), 1)
step('the toolbar is there for text, also side by side, and gone on the outline and chart')
assert.deepEqual(run.problems, [])
await quit(run)
console.log('Stage 4 passed')
