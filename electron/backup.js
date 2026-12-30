// Backups: whole copies of the database in a folder the writer can see, plus a
// readable copy that opens in Word or a browser WITHOUT this app. If the app
// ever breaks, the novel is still reachable.
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { Store } = require('./store')
const { moveFile, moveSurely } = require('./move')

const NAME = /^Braid (\d{4}-\d{2}-\d{2}) (\d{2})\.(\d{2})\.(\d{2})\.braid$/
const pad = (n) => String(n).padStart(2, '0')
const stamp = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`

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
  const align = ['center', 'right', 'justify'].includes(node.attrs?.textAlign)
    ? ` style="text-align:${node.attrs.textAlign}"`
    : ''
  if (node.type === 'paragraph') return `<p${align}>${inner || '&#160;'}</p>\n`
  if (node.type === 'heading') {
    const tag = `h${([1, 2, 3].includes(node.attrs?.level) ? node.attrs.level : 1) + 1}` // a backup can come from someone else
    return `<${tag}${align}>${inner}</${tag}>\n`
  }
  if (node.type === 'bulletList') return `<ul>${inner}</ul>\n`
  if (node.type === 'orderedList')
    return `<ol${node.attrs?.start > 1 ? ` start="${Math.floor(node.attrs.start)}"` : ''}>${inner}</ol>\n`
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
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Braid: readable copy</title>
<style>body{font:18px/1.6 Georgia,serif;max-width:38em;margin:3em auto;padding:0 1em}h1{margin-top:3em}.break{text-align:center}</style>
${placed.map((id) => section(byId.get(id))).join('')}${rest.map(section).join('')}`
}

function listBackups(dir) {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => NAME.test(f))
    .sort()
    .reverse()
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

/** An old file that cannot be removed now is no reason to go without a new backup. */
const tryRemove = (file) => {
  try {
    fs.rmSync(file, { force: true })
  } catch (error) {
    console.error('Left behind:', error.message)
  }
}
/** Whether this is a complete Braid file. Only reads it. */
function whole(file) {
  if (!fs.existsSync(file)) return false
  let db
  try {
    db = new DatabaseSync(file, { readOnly: true })
    return db.prepare('PRAGMA quick_check').get().quick_check === 'ok' && !!db.prepare('SELECT count(*) AS n FROM chapters').get()
  } catch {
    return false
  } finally {
    db?.close()
  }
}

/** Returns the path of the new backup, or null when nothing changed since the last one. */
function makeBackup(store, dir, { force = false } = {}) {
  fs.mkdirSync(dir, { recursive: true })
  const marker = path.join(path.dirname(store.file), 'last-backup.json')
  const state = JSON.stringify({ dir, revision: store.revision() })
  const existing = listBackups(dir)
  if (!force && existing.length && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === state) return null

  // Two in the same second must not share a name: the first may not have your last words in it.
  let at = Date.now()
  while (fs.existsSync(path.join(dir, `Braid ${stamp(new Date(at))}.braid`))) at += 1000
  const target = path.join(dir, `Braid ${stamp(new Date(at))}.braid`)
  // Write under a temporary name first: a half-written file never looks like a backup.
  const temporary = target + '.tmp'
  for (const name of fs.readdirSync(dir))
    if (/^Braid .*\.braid\.tmp$/.test(name)) {
      // from one that was cut off, perhaps while it was copied to its final name
      const isWhole = whole(path.join(dir, name.slice(0, -4)))
      for (const file of [name, ...(isWhole ? [] : [name.slice(0, -4)])]) tryRemove(path.join(dir, file))
    }
  store.db.prepare('VACUUM INTO ?').run(temporary)
  if (!whole(temporary)) throw new Error('The backup was damaged while it was written.')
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
  for (const name of backupsToDelete(listBackups(dir))) tryRemove(path.join(dir, name))
  return target
}

const ENDS = ['-wal', '-shm', ''] // the novel itself last, because once that is there it counts
const REPLACED = '.replaced-',
  INCOMING = '.incoming-'

/**
 * Swap in a backup. The file being replaced is renamed, never deleted. The store must be closed.
 * Either the backup is in place afterwards, or the novel from before is, and this throws.
 *
 * While it happens there are two extra files with the same time in their names: the backup on its
 * way in, and the novel on its way out. If Braid is stopped in between, finishSwap needs both.
 */
function swapIn(backupFile, databaseFile, patience) {
  const now = stamp(new Date()),
    incoming = databaseFile + INCOMING + now,
    aside = databaseFile + REPLACED + now
  try {
    fs.copyFileSync(backupFile, incoming)
    const check = new Store(incoming) // throws if it is damaged, foreign, empty or too new
    try {
      if (check.all(`SELECT 1 FROM sqlite_schema WHERE type IN ('trigger', 'view')`).length)
        throw new Error('This file was not made by Braid.')
    } finally {
      check.close()
    }
    for (const end of ['-wal', '-shm']) fs.rmSync(incoming + end, { force: true })
    // Bring everything into the one file first, so that nothing hangs on the -wal file moving along with it.
    if (fs.existsSync(databaseFile))
      try {
        const db = new DatabaseSync(databaseFile)
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
        } finally {
          db.close()
        }
      } catch {
        /* damaged: that can be why you restore */
      }
    for (const end of ENDS) if (fs.existsSync(databaseFile + end)) moveSurely(databaseFile + end, aside + end, patience)
    moveSurely(incoming, databaseFile, patience)
  } catch (error) {
    try {
      putBack(aside, databaseFile, patience)
      for (const end of ENDS) tryRemove(incoming + end)
    } catch {
      error.message += `\n\nYour novel is safe in this file:\n${aside}`
    }
    throw error
  }
  fs.rmSync(path.join(path.dirname(databaseFile), 'last-backup.json'), { force: true }) // so the next backup is not skipped
}
function putBack(aside, databaseFile, patience) {
  let ends = ENDS
  if (fs.existsSync(aside) && fs.existsSync(databaseFile)) {
    // a copy was cut off, on the way in or on the way out
    // Nothing is deleted here: a damaged novel may be the only one there is, and most of it can often be saved.
    if (!whole(databaseFile) && whole(aside)) moveSurely(databaseFile, databaseFile + '.damaged-' + stamp(new Date()), patience)
    else ends = ['-wal', '-shm']
  }
  for (const end of ends)
    if (fs.existsSync(aside + end) && !fs.existsSync(databaseFile + end)) moveSurely(aside + end, databaseFile + end, patience)
}
/**
 * If Braid was stopped in the middle of swapIn, the novel is still there under its other name.
 * Only then is its .incoming file there too. Without that one the novel is missing for another
 * reason, and quietly putting an old one in its place would hide that.
 */
function finishSwap(databaseFile) {
  const dir = path.dirname(databaseFile),
    start = path.basename(databaseFile) + INCOMING
  for (const name of fs.readdirSync(dir).filter((n) => n.startsWith(start) && !/-(wal|shm)$/.test(n))) {
    const incoming = path.join(dir, name),
      aside = databaseFile + REPLACED + name.slice(start.length)
    const done = fs.existsSync(databaseFile) && fs.readFileSync(databaseFile).equals(fs.readFileSync(incoming))
    if (!done) putBack(aside, databaseFile)
    if (fs.existsSync(databaseFile)) for (const end of ENDS) tryRemove(incoming + end)
  }
}

module.exports = { escape, stamp, makeBackup, listBackups, backupsToDelete, readableCopy, swapIn, finishSwap, toHtml }
