// The page and the toolbar.
import assert from 'node:assert/strict'
import path from 'node:path'
import { newFolder, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const data = newFolder(); const { ids } = novel(data)
let run = await start(data); let { page } = run
const theme = (t) => run.app.evaluate(({ nativeTheme }, x) => { nativeTheme.themeSource = x }, t)
const tool = (label) => page.click(`.toolbar button[aria-label^="${label}"]`)
const text = `[data-section="${ids[0]}"] .tiptap`
await theme('light')
await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1460, 900)); await wait(300)
await page.waitForSelector(text)

const box = await page.$eval('.chapter', (c) => { const s = getComputedStyle(c); return { w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height, pad: s.paddingLeft, size: getComputedStyle(c.querySelector('.tiptap')).fontSize } })
assert.ok(Math.abs(box.w - 793.7) < 1 && box.h >= 1122 && box.pad === '96px' && box.size === '16px', JSON.stringify(box))
const perLine = await page.$eval(`${text} p:nth-child(2)`, (p) => {
  const node = p.firstChild; const r = document.createRange(); const tops = []
  for (let i = 0; i < node.length; i++) { r.setStart(node, i); r.setEnd(node, i + 1); tops.push(Math.round(r.getBoundingClientRect().top)) }
  const lines = [...new Set(tops)]; return tops.filter((t) => t === lines[1]).length // the first full line without an indent
})
const second = await page.$eval(`${text} p:nth-child(2)`, (p) => [getComputedStyle(p).textIndent, getComputedStyle(p).marginTop])
assert.deepEqual(second, ['0px', '10.72px'], 'no indent, and a small gap, like Word')
assert.ok(perLine > 70, 'characters per line: ' + perLine)
step(`an A4 page with 2.54 cm margins, 12 pt text, about ${Math.round(perLine)} characters a line`)

const p = (n) => `${text} > :nth-child(${n})`
const pick = async (n) => { await page.click(p(n), { position: { x: 90, y: 8 } }); await page.keyboard.press('Control+Home'); for (let i = 1; i < n; i++) await page.keyboard.press('Control+ArrowDown').catch(() => {}); await page.click(p(n), { clickCount: 3, position: { x: 90, y: 8 } }) }
await pick(1)
for (const [label, tag] of [['Bold', 'strong'], ['Italic', 'em'], ['Underline', 'u'], ['Strikethrough', 's']]) {
  await tool(label); assert.equal(await page.locator(`${p(1)} ${tag}`).count() > 0, true, label)
  assert.equal(await page.getAttribute(`.toolbar button[aria-label^="${label}"]`, 'aria-pressed'), 'true')
}
await tool('Underline'); await tool('Strikethrough'); await tool('Italic')
await tool('Undo'); assert.equal(await page.locator(`${p(1)} em`).count(), 1); await tool('Redo'); assert.equal(await page.locator(`${p(1)} em`).count(), 0)
await tool('Bold')
await page.click(p(2), { position: { x: 90, y: 8 } }); await tool('Centre')
assert.equal(await page.$eval(p(2), (e) => getComputedStyle(e).textAlign), 'center')
await page.click(p(3), { position: { x: 90, y: 8 } }); await page.selectOption('.toolbar select', 'h2')
assert.equal(await page.$eval(p(3), (e) => e.nodeName), 'H2')
await page.click(p(4), { position: { x: 90, y: 8 } }); await page.selectOption('.toolbar select', 'quote')
assert.equal(await page.$eval(p(4), (e) => e.nodeName), 'BLOCKQUOTE')
assert.equal(await page.inputValue('.toolbar select'), 'quote')
await page.selectOption('.toolbar select', 'text')
assert.equal(await page.$eval(p(4), (e) => e.nodeName), 'P')
await page.click(p(5), { position: { x: 90, y: 8 } }); await tool('Numbered'); assert.equal(await page.$eval(p(5), (e) => e.nodeName), 'OL')
await tool('Bulleted'); assert.equal(await page.$eval(p(5), (e) => e.nodeName), 'UL')
await page.waitForFunction(() => document.querySelector('.status .saved')?.textContent === 'Saved')
assert.match(query(data, 'SELECT content FROM chapters WHERE id = ?', ids[0])[0].content, /"textAlign":"center"/)
await page.evaluate(() => { document.querySelector('.pane .scroll').scrollTop = 0 })
await shot(page, '5-light')
step('bold, italic, underline, strikethrough, undo, redo, alignment, styles, lists')

const fits = () => page.$eval('.toolbar', (t) => { const last = t.lastElementChild.getBoundingClientRect(), box = t.getBoundingClientRect(); return [Math.round(box.top), Math.round(box.right - last.right)] })
for (const width of [1062, 1020, 1200]) {
  await run.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 900), width); await wait(250)
  for (const sidebar of ['open', 'closed']) {
    const [top, room] = await fits(); assert.ok(room >= 0, `${width} ${sidebar}: the toolbar is cut off by ${-room}`); console.log('  ', width, sidebar, 'row', top > 40 ? 2 : 1, 'room', room)
    await page.click('.bar [aria-label^=Sidebar]'); await wait(300)
  }
}
await tool('Dark page')
const colours = () => page.evaluate(() => [getComputedStyle(document.querySelector('.chapter')).backgroundColor, getComputedStyle(document.querySelector('.tiptap')).color, getComputedStyle(document.querySelector('.sidebar')).backgroundColor])
let [bg, ink, side] = await colours(); assert.deepEqual([bg, ink, side], ['rgb(31, 31, 35)', 'rgb(220, 220, 224)', 'rgb(245, 245, 246)'])
await shot(page, '5-dark-page')
await theme('dark'); await tool('Light page'); await wait(100)
;[bg, ink, side] = await colours(); assert.deepEqual([bg, side], ['rgb(255, 255, 255)', 'rgb(17, 17, 19)'])
await shot(page, '5-light-page-dark-app'); await tool('Dark page'); await shot(page, '5-dark')
step('the page turns light or dark on its own')

await tool('Font'); await page.selectOption('.form label:nth-of-type(1) select', 'Georgia'); await page.selectOption('.form label:nth-of-type(2) select', '14')
await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('.tiptap')).fontSize) > 18.6)
await page.keyboard.press('Escape')
await page.click('.status .icon-button[aria-label^="Larger page"]')
await page.waitForFunction(() => document.querySelector('.percent').textContent === '110%')
assert.ok(Math.abs(await page.$eval('.chapter', (c) => c.getBoundingClientRect().width) - 873) < 1)
await page.click('.percent'); await page.click('text=Fit page width'); await wait(100)
const fit = await page.evaluate(() => [document.querySelector('.chapter').getBoundingClientRect().width, document.querySelector('.pane .scroll').clientWidth])
assert.ok(fit[1] - fit[0] > 20 && fit[1] - fit[0] < 70, fit.join())
await quit(run); run = await start(data); page = run.page
await page.waitForSelector('.tiptap')
assert.deepEqual(await page.evaluate(() => [document.querySelector('.book-text-button').textContent, document.querySelector('.percent').textContent !== '100%']), ['Georgia14', true])
step('font, size and zoom, remembered after a restart')

await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(820, 700)); await page.keyboard.press('Control+0'); await wait(300)
await shot(page, '5-narrow')
assert.ok(await page.evaluate(() => { const b = document.querySelector('.toolbar').getBoundingClientRect(); return b.top >= 74 && document.querySelector('.chapter').getBoundingClientRect().top >= 114 }))
step('a narrow window gives the toolbar its own row')
assert.deepEqual(run.problems, [])
await quit(run); console.log('Format passed')
