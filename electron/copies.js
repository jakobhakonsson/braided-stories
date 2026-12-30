// A Word file for every character, kept up to date in a folder. They are copies for safety
// and for reading elsewhere: Braid writes them and never reads them back.
//
// Because they are a safety net, nothing in that folder is ever lost to an update:
// - a file is written beside the old one first, and takes its place only when complete
// - a file somebody changed is set aside under another name, not overwritten
// - a file Braid did not make is left alone
// - when a character is gone, or has no text any more, their last file moves to "Earlier"
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { toDocx } = require('./exporting')
const { moveFile } = require('./move')

const LOOK = 1 // raise this when the files themselves should look different
const NOBODY = 'nobody'
const README = 'About these files.txt'
const ABOUT =
  'Braid writes these Word files, one for each character, and updates them by itself.\r\n\r\nThey are copies. Braid does not read what you change in them. If you do change one,\r\nBraid sets it aside under a new name before it writes a fresh copy.\r\n\r\nTo bring text back into Braid, use Import in the menu.\r\n'

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const inUse = (error) => ['EBUSY', 'EPERM', 'EACCES', 'EISDIR', 'UNKNOWN'].includes(error.code) // the ways Windows says no
const HOLD = 4000 // sync programs and virus scanners hold a file only for a moment, so it is worth waiting
/** Word and LibreOffice leave a small file beside a document they have open. */
const isOpen = (dir, name) =>
  [`~$${name.slice(Math.min(2, Math.max(0, path.basename(name, '.docx').length - 6)))}`, `.~lock.${name}#`].some((n) =>
    fs.existsSync(path.join(dir, n)),
  )
const day = (now) => {
  const d = new Date(now)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

/** A name Windows accepts. */
function fileName(name) {
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 100)
  return !clean || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? `_${clean}` : clean
}

/** What belongs in the folder now. Reads everything at once, so the novel can go on changing meanwhile. */
function wanted(store, orderId, known) {
  const { characters, chapters, orders, comments, format } = store.overview()
  const placed = (orders.find((o) => o.id === orderId) ?? orders[0]).chapterIds
  const byId = new Map(chapters.map((c) => [c.id, c]))
  const sorted = [...placed.map((id) => byId.get(id)), ...chapters.filter((c) => !placed.includes(c.id))]
  const open = comments.filter((c) => !c.resolvedAt)
  return [...characters, { id: NOBODY, name: 'No character' }].flatMap(({ id, name }) => {
    const theirs = sorted.filter((c) => (c.characterId ?? NOBODY) === id)
    if (!theirs.some((c) => c.words)) return []
    const ids = new Set(theirs.map((c) => c.id))
    const notes = open.filter((c) => ids.has(c.chapterId))
    const print = hash(JSON.stringify([LOOK, name, format, theirs.map((c) => [c.id, c.updatedAt, c.title, c.words]), notes]))
    if (known[id]?.print === print && known[id].there) return [{ id, name, print }]
    return [
      {
        id,
        name,
        print,
        book: {
          title: '',
          author: '',
          format,
          comments: new Map(notes.map((c) => [c.id, c])),
          // Numbered, unlike in the book, so the chapters can be told apart and Import can cut them again.
          chapters: theirs.map((c, i) => {
            const title = c.title.trim()
            const extra =
              title && !/^chapter\s+\w+$/i.test(title) && title.toLowerCase() !== name.toLowerCase() ? `: ${title}` : ''
            return { heading: `Chapter ${i + 1}${extra}`, content: store.content(c.id) }
          }),
        },
      },
    ]
  })
}

/**
 * Brings the folder up to date. `list` is a file elsewhere that remembers what Braid wrote.
 * Answers with the files written, those that could not be replaced (`blocked`), which of these
 * are open in Word (`open`), and what Windows said about it (`why`).
 */
async function updateCopies(store, { dir, list, orderId, now = Date.now(), hold = HOLD }) {
  let files = {}
  try {
    const kept = JSON.parse(fs.readFileSync(list, 'utf8'))
    if (kept.dir === dir) files = kept.files
  } catch {
    /* the first time */
  }
  const remember = () => {
    fs.writeFileSync(list + '.tmp', JSON.stringify({ dir, files }, null, 1))
    moveFile(list + '.tmp', list)
  }
  const at = (name) => path.join(dir, name)
  for (const f of Object.values(files)) f.there = fs.existsSync(at(f.name))
  const now_ = wanted(store, orderId, files)
  const result = { written: [], blocked: [], open: [], why: [] }
  const until = Date.now() + hold // for all files together
  const gone = Object.keys(files).filter((id) => !now_.some((w) => w.id === id))
  if (!gone.length && now_.every((w) => !w.book)) return result
  fs.mkdirSync(dir, { recursive: true })
  for (const name of fs.readdirSync(dir)) if (/^~braid-\d+\.tmp$/.test(name)) fs.rmSync(at(name), { force: true }) // from one that was cut off
  if (!fs.existsSync(at(README))) fs.writeFileSync(at(README), ABOUT)

  const free = (base, folder = dir) => {
    const taken = new Set([
      ...fs.readdirSync(folder).map((n) => n.toLowerCase()),
      ...(folder === dir ? Object.values(files).map((f) => f.name.toLowerCase()) : []),
    ])
    for (let n = 1; ; n++) {
      const name = `${base}${n > 1 ? ` ${n}` : ''}.docx`
      if (!taken.has(name.toLowerCase())) return name
    }
  }
  const isOurs = (f) => [f.hash, f.next].includes(hash(fs.readFileSync(at(f.name))))
  const attempt = async (name, work) => {
    for (let pause = 100; ; pause *= 2) {
      const last = Date.now() + pause > until || isOpen(dir, name)
      try {
        work(last)
        return true
      } catch (error) {
        if (!inUse(error)) throw error
        if (last) {
          result.blocked.push(name)
          if (isOpen(dir, name)) result.open.push(name)
          result.why.push(`${error.code} ${error.syscall ?? ''} ${name}`)
          return false
        }
      }
      await new Promise((r) => setTimeout(r, pause))
    }
  }

  for (const id of gone) {
    const f = files[id]
    await attempt(f.name, () => {
      if (f.there) {
        fs.mkdirSync(at('Earlier'), { recursive: true })
        fs.renameSync(at(f.name), path.join(dir, 'Earlier', free(`${path.basename(f.name, '.docx')} ${day(now)}`, at('Earlier'))))
      }
      delete files[id]
      remember()
    })
  }
  for (const { id, name, print, book } of now_) {
    if (!book) continue
    const bytes = await toDocx(book)
    const temporary = at(`~braid-${process.pid}.tmp`)
    let f = files[id]
    const done = await attempt(f?.name ?? name, (last) => {
      fs.writeFileSync(temporary, bytes)
      if (f?.there && !isOurs(f)) {
        // someone has worked in it
        fs.renameSync(at(f.name), at(free(`${path.basename(f.name, '.docx')} (changed outside Braid, ${day(now)})`)))
        f.there = false
      }
      if (!f || f.base !== fileName(name)) {
        // new, or renamed: the file goes along
        const base = fileName(name)
        const next = free(base)
        if (f?.there) fs.renameSync(at(f.name), at(next))
        f = files[id] = { ...f, name: next, base }
        remember()
      }
      if (!f.there && fs.existsSync(at(f.name))) f.name = free(f.base) // another file has taken the name
      f.next = hash(bytes)
      remember()
      if (last)
        moveFile(temporary, at(f.name)) // some programs allow writing in a file, but not replacing it
      else fs.renameSync(temporary, at(f.name))
      files[id] = { name: f.name, base: f.base, print, hash: f.next }
      remember()
      result.written.push(f.name)
    })
    if (!done) fs.rmSync(temporary, { force: true })
  }
  return result
}

module.exports = { updateCopies, fileName }
