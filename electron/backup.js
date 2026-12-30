// Backups: whole copies of the database in a folder the writer can see, plus a
// readable copy that opens in Word or a browser WITHOUT this app. If the app
// ever breaks, the novel is still reachable.
const fs = require('node:fs')
const path = require('node:path')
const { Store } = require('./store')
const { moveFile } = require('./move')

const NAME = /^Braid (\d{4}-\d{2}-\d{2}) (\d{2})\.(\d{2})\.(\d{2})\.braid$/
const pad = (n) => String(n).padStart(2, '0')
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** Tiptap JSON to plain HTML. */
function toHtml(node) {
  if (node.type === 'text') {
    return (node.marks || []).reduce((html, mark) => {
      const tag = { bold: 'strong', italic: 'em', underline: 'u', strike: 's' }[mark.type]
      return tag ? `<${tag}>${html}</${tag}>` : html
    }, escape(node.text))
  }
  const inner = (node.content || []).map(toHtml).join('')
  const align = ['center', 'right', 'justify'].includes(node.attrs?.textAlign) ? ` style="text-align:${node.attrs.textAlign}"` : ''
  if (node.type === 'paragraph') return `<p${align}>${inner || '&#160;'}</p>\n`
  if (node.type === 'heading') return `<h${node.attrs.level + 1}${align}>${inner}</h${node.attrs.level + 1}>\n`
  if (node.type === 'bulletList') return `<ul>${inner}</ul>\n`
  if (node.type === 'orderedList') return `<ol${node.attrs?.start > 1 ? ` start="${Math.floor(node.attrs.start)}"` : ''}>${inner}</ol>\n`
  if (node.type === 'listItem') return `<li>${inner}</li>`
  if (node.type === 'blockquote') return `<blockquote>${inner}</blockquote>\n`
  if (node.type === 'horizontalRule') return '<p class="break">* * *</p>\n'
  if (node.type === 'hardBreak') return '<br/>'
  return inner
}

function readableCopy(store) {
  const { chapters, characters, orders } = store.overview()
  const byId = new Map(chapters.map((c) => [c.id, c]))
  const name = new Map(characters.map((c) => [c.id, c.name]))
  const section = (c) =>
    `<h1>${escape([c.title || 'Untitled', name.get(c.characterId)].filter(Boolean).join(' · '))}</h1>\n${toHtml(store.content(c.id))}`
  const placed = orders[0].chapterIds
  const rest = chapters.filter((c) => !placed.includes(c.id))
  return `<!doctype html><meta charset="utf-8"><title>Braid: readable copy</title>
<style>body{font:18px/1.6 Georgia,serif;max-width:38em;margin:3em auto;padding:0 1em}h1{margin-top:3em}.break{text-align:center}</style>
${placed.map((id) => section(byId.get(id))).join('')}${rest.map(section).join('')}`
}

function listBackups(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter((f) => NAME.test(f)).sort().reverse()
}

/** Keep the 20 newest, the last one of each day for 60 days, and one per month for good. */
function backupsToDelete(names, now = new Date()) {
  const days = new Set()
  const months = new Map()
  for (const name of names) months.set(name.slice(6, 13), name) // newest first, so the oldest of the month wins
  const monthly = new Set(months.values())
  return names.filter((name, index) => {
    const day = NAME.exec(name)[1]
    const lastOfDay = !days.has(day)
    days.add(day)
    const age = (now - new Date(day + 'T00:00:00')) / 86_400_000
    return !(index < 20 || monthly.has(name) || (lastOfDay && age <= 60))
  })
}

/** Returns the path of the new backup, or null when nothing changed since the last one. */
function makeBackup(store, dir, { force = false } = {}) {
  fs.mkdirSync(dir, { recursive: true })
  const marker = path.join(path.dirname(store.file), 'last-backup.json')
  const state = JSON.stringify({ dir, revision: store.revision() })
  const existing = listBackups(dir)
  if (!force && existing.length && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === state) return null

  const target = path.join(dir, `Braid ${stamp(new Date())}.braid`)
  if (fs.existsSync(target)) return target // already one from this very second
  // Write under a temporary name first: a half-written file never looks like a backup.
  const temporary = target + '.tmp'
  for (const name of fs.readdirSync(dir)) if (/^Braid .*\.braid\.tmp$/.test(name)) fs.rmSync(path.join(dir, name), { force: true }) // from one that was cut off
  store.db.prepare('VACUUM INTO ?').run(temporary)
  moveFile(temporary, target)
  const readable = path.join(dir, 'Readable copy.html')
  try {
    fs.writeFileSync(readable + '.tmp', readableCopy(store))
    fs.renameSync(readable + '.tmp', readable)
  } catch (error) {
    // Usually: the copy is open in Word, which locks it. The real backup is already made.
    console.error('Readable copy not updated:', error.message)
    fs.rmSync(readable + '.tmp', { force: true })
  }
  fs.writeFileSync(marker, state)
  for (const name of backupsToDelete(listBackups(dir))) fs.rmSync(path.join(dir, name))
  return target
}

/** Swap in a backup. The file being replaced is renamed, never deleted. The store must be closed. */
function swapIn(backupFile, databaseFile) {
  const incoming = databaseFile + '.incoming'
  for (const end of ['', '-wal', '-shm']) fs.rmSync(incoming + end, { force: true })
  fs.copyFileSync(backupFile, incoming)
  new Store(incoming).close() // throws if it is damaged, foreign or too new
  for (const end of ['-wal', '-shm']) fs.rmSync(incoming + end, { force: true })
  const aside = `${databaseFile}.replaced-${stamp(new Date())}`
  for (const end of ['', '-wal', '-shm']) {
    if (fs.existsSync(databaseFile + end)) fs.renameSync(databaseFile + end, aside + end)
  }
  fs.renameSync(incoming, databaseFile)
  fs.rmSync(path.join(path.dirname(databaseFile), 'last-backup.json'), { force: true }) // so the next backup is not skipped
}

module.exports = { escape, stamp, makeBackup, listBackups, backupsToDelete, readableCopy, swapIn, toHtml }
