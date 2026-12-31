// Several projects: the older novel moves in, the arrow back, new, rename and delete.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { newFolder, projectDir, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const data = newFolder(); novel(data)
let run = await start(data); let { app, page } = run
assert.equal((await page.textContent('.project-name')).trim(), 'My novel')
assert.equal(await page.locator('ol .row').count(), 6)
console.log('✓ the older novel opens as the first project')

await page.click('.section .tiptap'); await page.keyboard.type('Typed just before leaving. ')
await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start')
assert.match(await page.textContent('.project'), /My novel9 chapters · .*words · Opened today/)
assert.ok(query(data, 'SELECT content FROM chapters').some((r) => r.content.includes('Typed just before leaving.')))
if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/9-start.png' })
console.log('✓ the arrow back saves and shows all projects')

await page.click('.new-project'); await page.keyboard.press('Escape'); await page.waitForSelector('button.new-project:not(:disabled)')
await page.click('.new-project'); if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/9-new.png' }); await page.keyboard.type('Second book'); await page.keyboard.press('Enter')
await page.waitForSelector('.app'); await page.click('.way:first-child')
assert.equal((await page.textContent('.project-name')).trim(), 'Second book')
await page.click('.tiptap'); await page.keyboard.type('Another story.')
if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/9-second.png' })
await quit(run)
assert.ok(fs.existsSync(path.join(data, 'Backups', 'Second book')) && fs.existsSync(path.join(data, 'Backups', 'My novel')))
assert.deepEqual(fs.readdirSync(path.join(data, 'Word files')).sort(), ['My novel', 'Second book'])
console.log('✓ a new project, with its own backups and Word files')

run = await start(data); ({ app, page } = run)
assert.equal((await page.textContent('.project-name')).trim(), 'Second book')
assert.match(await page.textContent('.tiptap'), /^Another story\.$/)
console.log('✓ Braid opens the project used last')

await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start')
assert.match(await page.evaluate(() => document.activeElement.textContent), /Second book/)
const fromMenu = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items[0].click())
await page.click('.project'); await page.waitForSelector('.app'); await page.click('.tiptap'); await page.keyboard.type('Before a new one. '); await fromMenu()
await page.waitForFunction(() => document.activeElement.matches('.new-project input')); assert.ok(query(data, 'SELECT content FROM chapters').some((r) => r.content.includes('Before a new one.')))
await page.keyboard.press('Escape'); await page.waitForFunction(() => document.activeElement.matches('.project')); await fromMenu(); await page.waitForSelector('.new-project input'); await page.keyboard.press('Escape')
console.log('✓ File, New project: saves, then asks for a title')
const first = page.locator('.start li').first()
const more = async (text) => { await first.locator('.row-menu > button').click(); await first.locator('.popover button', { hasText: text }).click() }
await first.locator('.row-menu > button').click(); await first.locator('.path').click(); await wait(300) // a click beside the menu only closes it
assert.equal(await page.locator('.start .popover').count(), 0); assert.equal(await page.locator('.start').count(), 1)
await more('Rename')
await page.keyboard.type('Winter'); await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelector('.project').textContent.startsWith('Winter'))
assert.deepEqual(fs.readdirSync(path.join(data, 'Word files')).sort(), ['My novel', 'Winter'])
assert.ok(fs.existsSync(path.join(data, 'Backups', 'Winter')))
await page.click('.project'); await page.waitForSelector('.app')
await page.click('.tiptap'); await page.keyboard.type('More. ')
await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start')
assert.deepEqual(fs.readdirSync(path.join(data, 'Word files', 'Winter')).sort(), ['About these files.txt', 'No character.docx'])
console.log('✓ a new name, and the folders follow')

// One save folder for a project's backups and Word files
const cloud = fs.mkdtempSync(path.join(path.dirname(data), 'braid-cloud-')) + path.sep + ['A folder with a rather long name', 'and another long one inside it', 'OneDrive', 'Braid'].join(path.sep), here = (...p) => path.join(cloud, 'Winter', ...p)
fs.mkdirSync(cloud, { recursive: true })
const pick = (dir) => app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: !d, filePaths: d ? [d] : [] }) }, dir)
const change = async () => { await more('Change folder'); await wait(300); await page.waitForFunction(() => !document.querySelector('.project').disabled, null, { timeout: 20000 }) }
assert.deepEqual(await first.locator('.path').evaluateAll((all) => all.map((p) => p.title)), [path.join(data, 'Word files', 'Winter')])
assert.match(await page.textContent('.save-note'), /^Note: Braid saves your files locally\. We recommend choosing a save folder that syncs to the cloud, for example to OneDrive, so you won't lose your project in case something happens to your computer\.$/)
await pick(null); await change(); assert.equal(await first.locator('.path').getAttribute('title'), path.join(data, 'Word files', 'Winter'))
const file = path.join(cloud, 'a file'); fs.writeFileSync(file, ''); await pick(file); await change() // a folder Braid cannot write to
assert.match(await page.textContent('.start main > .problem'), /cannot save in .* nothing was changed/); assert.equal(await first.locator('.path').getAttribute('title'), path.join(data, 'Word files', 'Winter')); fs.rmSync(file)
const older = fs.readdirSync(path.join(data, 'Backups', 'Winter')).filter((f) => f.endsWith('.braid'))
await pick(cloud); await first.locator('.change').click(); await wait(300); await page.waitForFunction(() => !document.querySelector('.project').disabled, null, { timeout: 20000 }) // the small button on the card does the same
assert.equal(await page.locator('.start').count(), 1, 'and does not open the project'); assert.equal(await page.locator('.start main > .problem').count(), 0)
assert.equal(await first.locator('.path').getAttribute('title'), here()); assert.equal(await first.locator('.path').textContent(), here())
{ const [head, tail, all] = await first.locator('.path').evaluate((p) => [p.querySelector('.lead'), p.querySelector('.tail'), p].map((e) => [e.clientWidth, e.scrollWidth, e.clientHeight])); assert.ok(head[1] > head[0] && tail[1] <= tail[0] && all[2] < 24, `shortened in the middle, on one line: ${[head, tail, all]}`) }
assert.deepEqual(fs.readdirSync(here()).sort(), ['Backups', 'Word files']); assert.ok(older.length && older.every((f) => fs.existsSync(here('Backups', f)) && fs.existsSync(path.join(data, 'Backups', 'Winter', f))), 'copied, not moved')
assert.deepEqual(fs.readdirSync(here('Word files')).sort(), ['About these files.txt', 'No character.docx'])
assert.equal(await page.locator('.start li').nth(1).locator('.path').getAttribute('title'), path.join(data, 'Word files', 'My novel'), 'the other project stays where it is')
if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/9-folder.png' })
await more('Rename'); await page.keyboard.type('Spring'); await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelector('.path').title.endsWith('Spring')); assert.deepEqual(fs.readdirSync(cloud), ['Spring'])
await page.click('.project'); await page.waitForSelector('.app'); await page.click('.tiptap'); await page.keyboard.type('In the new place. '); await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start')
const backups = () => fs.readdirSync(path.join(cloud, 'Spring', 'Backups')).filter((f) => f.endsWith('.braid')).length
for (let i = 0; i < 100 && backups() <= older.length + 1; i++) await wait(100)
assert.ok(backups() > older.length + 1); await wait(2500) // the Word files follow
fs.rmSync(path.join(cloud, 'Spring'), { recursive: true }); fs.writeFileSync(path.join(cloud, 'Spring'), '') // now it cannot be written any more
await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }) })
await page.click('.project'); await page.waitForSelector('.app'); await page.click('.tiptap'); await page.keyboard.type('More. '); await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.trouble.problem', { timeout: 15000 })
assert.match(await page.textContent('.trouble.problem'), /^The last backup could not be written\./); run.problems.length = 0
if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/9-refused.png' })
console.log('✓ one save folder: chosen, checked, backups copied along, and trouble is on the card')

const gone = projectDir(data)
await app.evaluate(({ dialog, shell }) => { dialog.showMessageBox = async () => ({ response: globalThis.answer ?? 1 }); shell.trashItem = async (p) => { globalThis.trashed = p } })
await more('Delete'); await wait(300)
assert.equal(await app.evaluate(() => globalThis.trashed), undefined)
await app.evaluate(() => { globalThis.answer = 0 })
await more('Delete')
for (let i = 0; i < 80 && !(await app.evaluate(() => globalThis.trashed)); i++) await wait(100) // a backup may still be finishing
assert.equal(await app.evaluate(() => globalThis.trashed), gone)
console.log('✓ deleting asks first, then uses the Recycle Bin')

await page.locator('.start li').nth(1).click({ position: { x: 300, y: 8 } }); await page.waitForSelector('.app')
assert.equal(await page.locator('ol .row').count(), 6)
await app.evaluate(({ Menu }) => { for (const i of Menu.getApplicationMenu().items[0].submenu.items) if (i.label === 'All projects') i.click() })
await page.waitForSelector('.start')
assert.equal(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === 'Import…').enabled), false)
assert.deepEqual(run.problems, [])
await quit(run)

// Word files that were refused before Braid closed: tried again at the next start, and said on the card
const words = path.join(data, 'Word files', 'My novel'), about = path.join(projectDir(data), 'project.json')
const late = () => fs.writeFileSync(about, JSON.stringify({ ...JSON.parse(fs.readFileSync(about, 'utf8')), wordBehind: Date.now() - 86_400_000 }))
late(); run = await start(data); ({ app, page } = run)
await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start li:first-child .trouble', { timeout: 3000 }).catch(() => {}); await page.waitForFunction(() => !document.querySelector('.start li:first-child .trouble'), null, { timeout: 20000 })
assert.equal(JSON.parse(fs.readFileSync(about, 'utf8')).wordBehind, undefined); await quit(run)
fs.rmSync(words, { recursive: true }); fs.writeFileSync(words, ''); late() // now they cannot be written
run = await start(data); ({ app, page } = run)
await page.click('[aria-label^="All projects"]'); await page.waitForFunction(() => document.querySelector('.start li:first-child .trouble')?.textContent.startsWith('The Word files could not be updated: '), null, { timeout: 20000 })
if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/9-trouble.png' })
await page.click('.start li:first-child .trouble button'); await page.waitForSelector('.start li:first-child .trouble button:not(:disabled)'); assert.equal(await page.locator('.start').count(), 1, 'Try again does not open the project')
fs.rmSync(words); await page.click('.start li:first-child .trouble button'); await page.waitForFunction(() => !document.querySelector('.start li:first-child .trouble'), null, { timeout: 15000 })
assert.ok(fs.readdirSync(words).length > 1); await quit(run)
console.log('✓ refused Word files are tried again after a start, or with a button')
run = await start(data); ({ app, page } = run); await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start')
{ // A folder that does not answer must not freeze Braid
  await app.evaluate(() => { const { promises } = process.mainModule.require('node:fs'); globalThis.access = promises.access; promises.access = () => new Promise(() => {}); globalThis.gap = 0; let last = Date.now(); setInterval(() => { globalThis.gap = Math.max(globalThis.gap, Date.now() - last); last = Date.now() }, 20) })
  await page.click('.new-project'); await page.keyboard.type('Slow folder'); await page.keyboard.press('Enter'); await page.waitForSelector('.app', { timeout: 15000 }); await page.click('.way:first-child')
  assert.equal(await page.textContent('.project-name').then((t) => t.trim()), 'Slow folder'); const gap = await app.evaluate(() => globalThis.gap); assert.ok(gap < 1500, `never stuck longer than ${gap} ms`)
  await app.evaluate(() => { process.mainModule.require('node:fs').promises.access = globalThis.access }); await wait(300)
  await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start'); await page.waitForTimeout(500)
}
console.log('✓ a new project while the folder for its files does not answer')
assert.deepEqual(run.problems, []); await quit(run)
console.log('Projects passed')
