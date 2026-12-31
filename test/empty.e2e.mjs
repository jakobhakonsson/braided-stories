// Pages without anything on them: a drawing, its artist, and a button that leads on.
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { newFolder, quit, start, wait } from './harness.mjs'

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
await page.click('.tabs button:text-is("Outline")'); await page.waitForSelector('.empty-page'); await shot(page, '3')
await run.app.evaluate(({ dialog }) => { globalThis.asked = 0; dialog.showOpenDialog = async () => { globalThis.asked++; return { canceled: true, filePaths: [] } } })
await page.click('.empty-page button:text-is("Import document")'); await wait(300); assert.equal(await run.app.evaluate(() => globalThis.asked), 1, 'import from the empty page')
await page.click('.empty-page .primary'); await page.waitForSelector('.tiptap'); assert.equal((await chapters(page)).length, 1, 'the blank chapter opens, no second one')
{ // Each page has a drawing of its own, which stays while you go from tab to tab. The next time it is another one.
  const drawing = async (tab) => { await page.click(`.tabs button:text-is("${tab}")`); await page.waitForSelector('.empty-page svg'); return page.$eval('.empty-page .art', (a) => a.innerHTML) }
  let before = [await drawing('Outline'), await drawing('Characters')]
  for (let i = 0; i < 6; i++) {
    assert.notEqual(before[0], before[1]); assert.equal(await drawing('Outline'), before[0], 'it stays')
    await page.reload(); await page.waitForSelector('.tabs'); const now = [await drawing('Outline'), await drawing('Characters')]
    assert.notEqual(now[0], before[0]); assert.notEqual(now[1], before[1]); before = now
  }
}
await page.click('.dark-switch'); await page.click('.tabs button:text-is("Characters")'); await page.waitForSelector('.empty-page'); assert.ok((await page.locator('.empty-page .art svg').boundingBox()).width > 100); await shot(page, '4')
await page.click('.empty-page .add-character'); await shot(page, '5'); await page.keyboard.press('Escape'); await page.waitForSelector('button.add-character')
await page.click('.tabs button:text-is("Book")'); await page.waitForSelector('.tiptap'); assert.equal(await page.locator('.empty-page').count(), 0)
await page.click('.tiptap'); await page.keyboard.type('It begins.'); await wait(900); await page.click('.tabs button:text-is("Outline")'); await page.waitForSelector('.card')
console.log('✓ Outline and Characters, until there is something in them')
await page.evaluate(async () => { for (const c of (await window.braid.store('overview')).chapters) await window.braid.store('deleteChapter', c.id) })
await quit(run); run = await start(data); ({ page } = run)
await page.click('.tabs button:text-is("Book")'); await page.waitForSelector('.empty-page'); assert.equal(await page.locator('.empty-page button:text-is("Import document")').count(), 1); await shot(page, '6')
await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(640, 480)); await wait(300); await shot(page, '7')
const box = await page.locator('.empty-page h2').boundingBox(), button = await page.locator('.empty-page .primary').boundingBox(); assert.ok(box.y > 0 && button.y + button.height < 480)
await page.click('.tabs button:text-is("Outline")'); await page.click('.empty-page .primary'); await page.waitForSelector('.tiptap'); assert.equal((await chapters(page)).length, 1)
await quit(run); assert.deepEqual(run.problems, [])
console.log('✓ a book without chapters, also in a small window')
console.log('Empty pages passed')
