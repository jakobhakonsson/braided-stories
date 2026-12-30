// Files can come from someone else. Whatever is in them, Braid stays quick and nothing in them runs.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const JSZip = require('jszip')
const { Store } = require('../electron/store')
const { readableCopy, swapIn } = require('../electron/backup')
const { readForImport } = require('../electron/importing')

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'braid-untrusted-'))

test('a malformed Word file is refused quickly', async () => {
  const zip = new JSZip()
  zip.file('word/document.xml', `<w:document>${'<w:commentRangeStart w:id="1" '.repeat(5000)}</w:document>`)
  zip.file('word/comments.xml', '<w:comments/>')
  const file = path.join(folder(), 'x.docx')
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  const began = Date.now()
  assert.equal((await readForImport(file)).kind, 'error')
  assert.ok(Date.now() - began < 3000)
})

test('markup in a backup stays text', () => {
  const store = new Store(path.join(folder(), 'novel.db'), { create: true })
  const content = { type: 'doc', content: [{ type: 'heading', attrs: { level: '1><img src=x><h' }, content: [{ type: 'text', text: 'Hello' }] }] }
  store.run('UPDATE chapters SET content = ?', JSON.stringify(content))
  store.run(`INSERT INTO meta VALUES ('format', ?)`, JSON.stringify({ font: 'x"}</style><img src=x>', size: '1<', spacing: 99 }))
  assert.ok(!readableCopy(store).includes('<img'))
  assert.deepEqual(store.format(), { font: 'Times New Roman', size: 12, spacing: 1.15 })
  store.close()
})

test('a backup with code of its own is refused', () => {
  const dir = folder(), file = path.join(dir, 'other.braid'), novel = path.join(dir, 'novel.db')
  new Store(novel, { create: true }).close()
  const other = new Store(file, { create: true })
  other.db.exec(`CREATE TRIGGER t AFTER UPDATE ON chapters BEGIN DELETE FROM versions; END`)
  other.close()
  assert.throws(() => swapIn(file, novel), /not made by Braid/)
  new Store(novel).close() // untouched
})
