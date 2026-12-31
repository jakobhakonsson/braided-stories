// Find and replace in the real app: options, where to look, one at a time, all with one undo, and an
// expression that never ends.
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { command, newFolder, projectDir, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const step = (name) => console.log('✓', name)
const data = newFolder(); const { ids } = novel(data) // 0–5 are in the book, 6–8 are not
const run = await start(data); const { page } = run
const shot = async (name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const query = (sql, ...a) => { const db = new DatabaseSync(path.join(projectDir(data), 'novel.db'), { readOnly: true }); try { return db.prepare(sql).all(...a) } finally { db.close() } }
const words = () => ids.map((id) => query('SELECT content FROM chapters WHERE id = ?', id)[0].content.replaceAll(',"textAlign":null', '')) // which the editor writes out
const count = (texts, re) => texts.map((t) => (t.match(re) ?? []).length)
const sum = (l) => l.reduce((a, b) => a + b, 0)
const said = (text) => page.waitForFunction((t) => document.querySelector('.scope .hint')?.textContent === t, text).catch(async (e) => { console.log('it says:', await page.textContent('.scope .hint')); throw e })
const field = (name) => page.locator(`.find [aria-label="${name}"]`)
const option = (label) => page.click(`.find label:has-text("${label}")`)
const saved = () => page.waitForFunction(() => document.querySelector('.status')?.textContent.includes('Saved') ?? true)
const before = words()

await page.waitForSelector('.tiptap'); await command(run, 'replace'); await page.waitForSelector('.find.unfolded')
const inBook = sum(count(before.slice(0, 6), /bell/g)), everywhere = sum(count(before, /bell/g))
const chapters = (k) => count(before.slice(0, k), /bell/g).filter(Boolean).length + ' chapters'
assert.ok(inBook > 5 && everywhere > inBook)
await field('Find').fill('BELL'); await said(`${inBook} matches in ${chapters(6)}`)
await option('Match case'); await said('0 matches'); await option('Match case')
await field('Find').fill('ell'); await option('Whole words only'); await said('0 matches'); await option('Whole words only')
await field('Find').fill('BELL'); await field('Where to look').selectOption('All chapters'); await said(`${everywhere} matches in ${chapters(9)}`)
await field('Where to look').selectOption('This chapter'); await said(`${count(before, /bell/g)[0]} matches in 1 chapter`)
await shot('17-replace')
step('counts what you choose, where you choose')

// One at a time
await field('Replace with').fill('bells'); await page.click('.find button:text-is("Replace")')
await said(`1 of ${count(before, /bell/g)[0]} in 1 chapter`); await saved(); assert.deepEqual(words(), before, 'the first press only shows it')
await page.click('.find button:text-is("Replace")'); await said(`2 of ${count(before, /bell/g)[0]} in 1 chapter`) // the new word matches too, and is passed over
await wait(700); assert.equal(count(words(), /bells/g)[0], 1); assert.equal(count(words(), /bell/g)[0], count(before, /bell/g)[0])
await page.keyboard.press('Control+z'); await wait(700); assert.deepEqual(words(), before)
step('one at a time, after showing it, and Ctrl+Z')

// All, in chapters that are not on screen too
await field('Where to look').selectOption('All chapters'); await field('Find').fill('bell'); await field('Replace with').fill('parcel'); await said(`${everywhere} matches in ${chapters(9)}`)
await page.click('.find button:text-is("Replace all")'); await page.waitForSelector(`.toast:has-text("Replaced ${everywhere} in ${chapters(9)}")`)
assert.deepEqual(words(), before.map((t) => t.replaceAll('bell', 'parcel'))); await said('0 matches')
assert.match(await page.textContent('.tiptap'), /parcel/); await shot('17-replaced')
assert.equal(query('SELECT count(DISTINCT chapter_id) AS n FROM versions WHERE content LIKE ?', '%bell%')[0].n, count(before, /bell/g).filter(Boolean).length, 'an older version of each')
await page.keyboard.press('Control+z'); await said(`${everywhere} matches in ${chapters(9)}`); assert.deepEqual(words(), before)
step('all of them in every chapter, and one Ctrl+Z puts them back')

// Regular expressions
await option('Use regular expressions'); await field('Find').fill('(\\w+) the (bell|kitchen)'); await field('Replace with').fill('$2 the $1')
const re = /(\w+) the (bell|kitchen)/g, n = sum(count(before, re)); await page.waitForFunction((k) => document.querySelector('.scope .hint').textContent.startsWith(k + ' matches'), String(n))
await page.waitForSelector('.found'); await page.click('.find .link'); await shot('17-regex')
await page.click('.find button:text-is("Replace all")'); await page.waitForSelector(`.toast:has-text("Replaced ${n} ")`)
assert.deepEqual(words(), before.map((t) => t.replace(re, '$2 the $1')))
await page.click('.toast button'); await wait(500); assert.deepEqual(words(), before)
await field('Find').fill('(bell'); await said('This is not a complete regular expression')
await page.evaluate(() => { globalThis.longest = 0; let last = performance.now(); setInterval(() => { const now = performance.now(); globalThis.longest = Math.max(globalThis.longest, now - last); last = now }, 10) })
await field('Find').fill('(\\w+\\s?)+#'); await said('This takes too long')
const longest = await page.evaluate(() => globalThis.longest); assert.ok(longest < 700, `stuck for ${longest} ms`)
await field('Find').fill('kitchen'); await page.waitForFunction(() => /^\d+ matches/.test(document.querySelector('.scope .hint').textContent)); assert.deepEqual(words(), before)
step(`regular expressions, also one that never ends (never stuck longer than ${Math.round(longest)} ms)`)
await option('Use regular expressions')

// Next leads out of the book, to a chapter that is not in it
await field('Find').fill('bell'); await said(`${everywhere} matches in ${chapters(9)}`)
await page.click('.find button:text-is("Previous")'); await said(`${everywhere} of ${everywhere} in ${chapters(9)}`)
await page.waitForSelector(`.tiptap >> nth=0`); await page.waitForFunction((id) => document.querySelector(`[data-chapter="${id}"]`)?.contains(getSelection().anchorNode), ids.findLast((_x, i) => count(before, /bell/g)[i]))
assert.equal(await field('Find').inputValue(), 'bell')
step('goes to chapters outside the book, and stays open')

await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.find, .found')).catch(async (e) => { console.log(await page.evaluate(() => [document.activeElement.outerHTML.slice(0, 200), !!document.querySelector('.find'), document.querySelectorAll('.found').length])); throw e })
await wait(300); await page.locator('.tiptap > p').first().click(); await page.keyboard.press('Control+Home'); await page.keyboard.press('Control+Shift+ArrowRight'); await page.keyboard.press('Control+Shift+ArrowRight'); await wait(200)
const first = await page.evaluate(() => String(getSelection()).trim())
await command(run, 'find'); assert.equal((await field('Find').inputValue()).trim(), first); assert.equal(await page.locator('.find.unfolded').count(), 0)
step('Ctrl+F starts with what is selected')
await quit(run)
assert.deepEqual(run.problems, [])
