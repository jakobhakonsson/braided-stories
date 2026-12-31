// Pages without anything on them: a drawing, its artist, and a button that leads on.
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { command, newFolder, quit, start, wait } from './harness.mjs'

const data = newFolder(), shot = async (page, name) => { if (process.env.SHOTS) { await wait(400); await page.screenshot({ path: `${process.env.SHOTS}/18-${name}.png` }) } }
const chapters = (page) => page.evaluate(async () => (await window.braid.store('overview')).chapters)
{
  const app = await _electron.launch({ ...(process.env.BRAID_APP ? { executablePath: process.env.BRAID_APP, args: ['--no-sandbox'] } : { args: ['--no-sandbox', '.'] }), env: { ...process.env, BRAID_DATA: data }, colorScheme: null })
  const page = await app.firstWindow(); await page.waitForSelector('.empty-page svg'); await shot(page, '1')
  { // The plait is always at the bottom of the window, all the way across, and what lies on it covers it
    const look = async (w, h) => { await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]); await wait(300); return page.evaluate(() => { const p = document.querySelector('.start'), r = document.querySelector('.plait').getBoundingClientRect(); return { bottom: Math.round(r.bottom - innerHeight), height: r.height, wide: r.width === p.clientWidth, scrolls: p.scrollHeight > p.clientHeight, covered: ['h1', '.save-note', '.empty-page'].every((s) => getComputedStyle(document.querySelector('.start ' + s)).backgroundColor !== 'rgba(0, 0, 0, 0)') } }) }
    for (const [h, scrolls] of [[820, false], [520, true]]) assert.deepEqual(await look(1000, h), { bottom: 0, height: 150, wide: true, scrolls, covered: true })
    await look(1200, 820)
  }
  await app.evaluate(({ shell }) => { globalThis.opened = []; shell.openExternal = async (url) => void globalThis.opened.push(url) })
  assert.match(await page.textContent('.credit'), /Illustration by Pablo Stanley/); await page.click('.credit button'); await wait(100)
  assert.deepEqual(await app.evaluate(() => globalThis.opened), ['https://www.opendoodles.com/'])
  await page.click('button.new-project'); await page.waitForSelector('.new-project input'); await shot(page, '2'); await quit({ app })
}
console.log('✓ the first page without projects, and the artist is named')
let run = await start(data), { page } = run
await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start li'); await page.click('.start li'); await page.waitForSelector('.app') // the arrow works from the first project on
await page.click('.tabs button:text-is("Chapter Overview")'); await page.waitForSelector('.empty-page'); await shot(page, '3')
await run.app.evaluate(({ dialog }) => { globalThis.asked = 0; dialog.showOpenDialog = async () => { globalThis.asked++; return { canceled: true, filePaths: [] } } })
await page.click('.empty-page button:text-is("Import document")'); await wait(300); assert.equal(await run.app.evaluate(() => globalThis.asked), 1, 'import from the empty page')
await page.click('.empty-page .primary'); await page.waitForSelector('.tiptap'); assert.equal((await chapters(page)).length, 1, 'the blank chapter opens, no second one')
{ // Each page has a drawing of its own, which stays while you go from tab to tab. The next time it is another one.
  const drawing = async (tab) => { await page.click(`.tabs button:text-is("${tab}")`); await page.waitForSelector('.empty-page svg'); return page.$eval('.empty-page .art', (a) => a.innerHTML) }
  let before = [await drawing('Chapter Overview'), await drawing('POV Characters')]
  for (let i = 0; i < 6; i++) {
    assert.notEqual(before[0], before[1]); assert.equal(await drawing('Chapter Overview'), before[0], 'it stays')
    await page.reload(); await page.waitForSelector('.tabs'); const now = [await drawing('Chapter Overview'), await drawing('POV Characters')]
    assert.notEqual(now[0], before[0]); assert.notEqual(now[1], before[1]); before = now
  }
}
await page.click('.dark-switch'); await page.click('.tabs button:text-is("POV Characters")'); await page.waitForSelector('.empty-page'); assert.ok((await page.locator('.empty-page .art svg').boundingBox()).width > 100); await shot(page, '4')
await page.click('.empty-page .add-character'); await shot(page, '5'); await page.keyboard.press('Escape'); await page.waitForSelector('button.add-character')
await page.click('.tabs button:text-is("Book")'); await page.waitForSelector('.tiptap'); assert.equal(await page.locator('.empty-page').count(), 0)
await page.click('.tiptap'); await page.keyboard.type('It begins.'); await wait(900); await page.click('.tabs button:text-is("Chapter Overview")'); await page.waitForSelector('.card')
console.log('✓ Outline and Characters, until there is something in them')
await page.evaluate(async () => { for (const c of (await window.braid.store('overview')).chapters) await window.braid.store('deleteChapter', c.id) })
await quit(run); run = await start(data); ({ page } = run)
const book = () => page.click('.tabs button:text-is("Book")'), outline = () => page.click('.tabs button:text-is("Chapter Overview")')
const clear = async () => { await quit(run); const db = await start(data); for (const c of await chapters(db.page)) await db.page.evaluate((id) => window.braid.store('deleteChapter', id), c.id); await quit(db); run = await start(data); ({ page } = run) }
const text = (page, id) => page.evaluate(async (id) => (await window.braid.store('content', id)).content.map((p) => (p.content ?? []).map((t) => t.text).join('')), id)
await book(); await page.waitForSelector('.blank-page .tiptap'); await shot(page, '6'); assert.equal(await page.locator('.empty-page').count(), 0)
await page.keyboard.press('Enter'); await outline(); await page.waitForSelector('.empty-page'); await book(); await page.waitForSelector('.blank-page .tiptap'); await wait(300)
assert.equal((await chapters(page)).length, 0, 'opening the page makes no chapter')
const blankTop = (await page.locator('.blank-page .tiptap p').boundingBox()).y
await page.keyboard.type('The very first line, typed fast.'); await page.keyboard.press('Enter'); await page.keyboard.type('And the second.')
await page.waitForFunction(() => !document.querySelector('.blank-page')); await page.keyboard.type(' And on.'); await wait(900)
{
  const [only, ...rest] = await chapters(page); assert.equal(rest.length, 0, 'one chapter')
  assert.deepEqual(await text(page, only.id), ['The very first line, typed fast.', 'And the second. And on.'])
  assert.equal(await page.locator('.tiptap').count(), 1); assert.equal(Math.round((await page.locator('.section .tiptap p').first().boundingBox()).y), Math.round(blankTop), 'the text stays where it is'); await shot(page, '7')
}
console.log('✓ a book without chapters is a page to type on')
await clear(); await book(); await page.waitForSelector('.blank-page .tiptap'); await wait(200)
await page.evaluate(() => { const d = new DataTransfer(); d.setData('text/html', '<p>Plain and <em>slanted</em></p><p>Two</p>'); document.querySelector('.blank-page .tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) })
await outline(); await wait(900) // away at once, before the chapter has taken over
{ const all = await chapters(page); assert.equal(all.length, 1); assert.deepEqual(await text(page, all[0].id), ['Plain and slanted', 'Two']); await book(); assert.equal(await page.textContent('.section .tiptap em'), 'slanted') }
await clear(); await page.waitForSelector('.blank-page .tiptap:focus'); // it opens there, with the cursor on the page
await page.keyboard.type('abc'); await quit(run); run = await start(data); ({ page } = run) // closed right after typing
{ const all = await chapters(page); assert.equal(all.length, 1); assert.deepEqual(await text(page, all[0].id), ['abc']) }
console.log('✓ pasting there, and leaving or closing at once, lose nothing')
{ // The update sits right after the version. The name stays in the middle, and gets shorter before the button does.
  const size = (w) => run.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 700), w)
  const box = (s) => page.locator(s).boundingBox()
  await size(1200); await wait(300); const before = await box('.window-title')
  await command(run, 'update', { version: '99.10.0' }); await page.waitForSelector('.drag .update'); await shot(page, '8')
  const title = await box('.window-title'), button = await box('.update'); assert.ok(Math.abs(title.x - before.x) < 1, 'the name does not move'); assert.ok(Math.abs(button.x - title.x - title.width - 10) < 1)
  await size(700); await wait(300); { const name = await box('.window-title'), next = await box('.update'), menus = await box('.menubar'); assert.ok(name.x >= menus.x + menus.width && next.x >= name.x + name.width); assert.ok(Math.abs(next.width - button.width) < 1); assert.match(await page.locator('.version').innerText(), /Braid/) } await shot(page, '9')
  await size(560); await wait(300);
  assert.ok(await page.evaluate(() => { const t = [...document.querySelectorAll('.tabs button')].map((b) => b.getBoundingClientRect()), e = document.querySelector('.export').getBoundingClientRect(); return t.every((r) => r.height < 38) && t.at(-1).right <= e.left }), 'the tabs fit on one line'); const small = await box('.update'), menus = await box('.menubar')
  assert.ok(Math.abs(small.width - button.width) < 1); assert.ok(small.x + small.width <= 560 - 138, 'left of the window’s own buttons'); assert.ok(small.x >= menus.x + menus.width, 'right of the menus')
  for (const state of [{ percent: 45 }, { percent: 100, held: true }, { percent: 100 }]) { await command(run, 'update', { version: '99.10.0', ...state }); await wait(100); const b = await box('.updating'); assert.ok(b.x + b.width <= 560 - 138) }
  await size(1200); await wait(200); await shot(page, '10')
  await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start'); await command(run, 'update', { version: '99.10.0', percent: 45 }); await page.waitForSelector('.drag .updating'); assert.equal(await page.locator('.updating').count(), 1)
}
console.log('✓ the update button, right after the version')
await quit(run); assert.deepEqual(run.problems, [])
console.log('Empty pages passed')
