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

await page.fill('.start main > form input', 'Second book'); await page.click('.start .primary')
await page.waitForSelector('.app')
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
const first = page.locator('.start li').first()
await first.hover(); await first.locator('[aria-label^=Rename]').click()
await page.keyboard.type('Winter'); await page.keyboard.press('Enter')
await page.waitForFunction(() => document.querySelector('.project').textContent.startsWith('Winter'))
assert.deepEqual(fs.readdirSync(path.join(data, 'Word files')).sort(), ['My novel', 'Winter'])
assert.ok(fs.existsSync(path.join(data, 'Backups', 'Winter')))
await page.click('.project'); await page.waitForSelector('.app')
await page.click('.tiptap'); await page.keyboard.type('More. ')
await page.click('[aria-label^="All projects"]'); await page.waitForSelector('.start')
assert.deepEqual(fs.readdirSync(path.join(data, 'Word files', 'Winter')).sort(), ['About these files.txt', 'No character.docx'])
console.log('✓ a new name, and the folders follow')

const gone = projectDir(data)
await app.evaluate(({ dialog, shell }) => { dialog.showMessageBox = async () => ({ response: globalThis.answer ?? 1 }); shell.trashItem = async (p) => { globalThis.trashed = p } })
await first.hover(); await first.locator('[aria-label^=Delete]').click(); await wait(300)
assert.equal(await app.evaluate(() => globalThis.trashed), undefined)
await app.evaluate(() => { globalThis.answer = 0 })
await first.locator('[aria-label^=Delete]').click()
for (let i = 0; i < 80 && !(await app.evaluate(() => globalThis.trashed)); i++) await wait(100) // a backup may still be finishing
assert.equal(await app.evaluate(() => globalThis.trashed), gone)
console.log('✓ deleting asks first, then uses the Recycle Bin')

await page.locator('.project').nth(1).click(); await page.waitForSelector('.app')
assert.equal(await page.locator('ol .row').count(), 6)
await app.evaluate(({ Menu }) => { for (const i of Menu.getApplicationMenu().items[0].submenu.items) if (i.label === 'All projects') i.click() })
await page.waitForSelector('.start')
assert.equal(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items.find((i) => i.label === 'Import…').enabled), false)
assert.deepEqual(run.problems, [])
await quit(run)
console.log('Projects passed')
