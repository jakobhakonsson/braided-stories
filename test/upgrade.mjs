// "before" writes a novel in the older installed app; "after" opens it in the new one and
// checks that not a single row changed. On Windows this uses the real data folder.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { _electron } from 'playwright-core'
import { projectDir, quit, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const require = createRequire(import.meta.url)
const { Store } = require('../electron/store.js')
const { fingerprint } = require('../electron/projects.js')
const data = process.env.BRAID_DATA ?? path.join(process.env.APPDATA, 'Braid')
const note = path.join(data, '..', 'braid-upgrade.json')
// Of a copy, because opening a file with this version already brings it up to date
const print = (original) => { const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'braid-print-')), 'novel.db'); fs.copyFileSync(original, file); const s = new Store(file); try { return fingerprint(s) } finally { s.close() } }
const launch = async () => {
  const app = await _electron.launch({ ...(process.env.BRAID_APP ? { executablePath: process.env.BRAID_APP, args: ['--no-sandbox'] } : { args: ['--no-sandbox', process.env.APP_DIR ?? '.'] }), env: process.env })
  const page = await app.firstWindow(); page.setDefaultTimeout(20000)
  await page.waitForSelector('.tiptap')
  return { app, page }
}
if (process.argv[2] === 'before') {
  assert.ok(!fs.existsSync(path.join(data, 'novel.db')))
  fs.mkdirSync(data, { recursive: true })
  novel(data, { perCharacter: 14, paragraphs: 60, placed: 30 })
  { // 0.10.0 organised the file as number 4, and rightly refuses newer ones
    const db = new DatabaseSync(path.join(data, 'novel.db')); db.exec('DROP TABLE suggestions; DROP TABLE proofs; ALTER TABLE characters DROP COLUMN deleted_at; PRAGMA user_version = 4'); db.close()
  }
  const run = await launch()
  await run.page.click('.section .tiptap'); await run.page.keyboard.type('Written in the older version. ')
  await quit(run)
  // What 0.13.0 left behind on a computer where Windows refused to rename the folder
  const half = path.join(data, 'projects', '1804e435-5b7a-4b81-b096-b38383d9318f.new')
  fs.mkdirSync(half, { recursive: true }); fs.copyFileSync(path.join(data, 'novel.db'), path.join(half, 'novel.db'))
  fs.writeFileSync(path.join(half, 'project.json'), JSON.stringify({ name: 'My novel', folder: 'My novel' }))
  fs.writeFileSync(note, JSON.stringify({ print: print(path.join(data, 'novel.db')), at: Date.now() }))
  console.log('✓ a novel written in the older version')
} else {
  const { print: was, at } = JSON.parse(fs.readFileSync(note, 'utf8'))
  const run = await launch()
  assert.equal((await run.page.textContent('.project-name')).trim(), 'My novel')
  assert.ok((await run.page.textContent('.section .tiptap')).includes('Written in the older version.'))
  assert.equal(await run.page.locator('ol .row').count(), 30)
  const backups = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8')).backupDir
  await wait(5000) // the Word files
  const words = JSON.parse(fs.readFileSync(path.join(data, 'settings.json'), 'utf8')).wordDir
  await quit(run)
  assert.equal(print(path.join(projectDir(data), 'novel.db')), was)
  { const db = new DatabaseSync(path.join(projectDir(data), 'novel.db')); assert.equal(db.prepare('PRAGMA user_version').get().user_version, 6); db.close() }
  console.log('✓ the project is the same, row by row')
  assert.equal(fs.readdirSync(path.join(data, 'projects')).length, 1, 'one project, and nothing left of the failed attempt')
  const kept = fs.readdirSync(data).filter((f) => /^before projects .*\.db$/.test(f))
  assert.equal(kept.length, 1); assert.equal(print(path.join(data, kept[0])), was)
  console.log('✓ the old file is kept')
  assert.ok(fs.readdirSync(backups).some((f) => f.endsWith('.braid') && fs.statSync(path.join(backups, f)).mtimeMs > at), 'a fresh backup')
  console.log('✓ a backup was made first')
  assert.deepEqual(fs.readdirSync(path.join(words, 'My novel')).sort(), ['About these files.txt', 'Anna.docx', 'Bran.docx', 'Cleo.docx'])
  console.log('✓ the Word files carry on in the same folder, nothing set aside')
  console.log('Upgrade passed')
}
