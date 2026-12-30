// Projects. Each one is a folder of its own with its own database, so trouble in one
// cannot reach another. There is no central list to go wrong: the list is whatever
// folders are there, each with a small project.json that says what it is called.
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const { Store } = require('./store')
const { stamp, finishSwap } = require('./backup')
const { fileName } = require('./copies')
const { moveFile } = require('./move')

const FIRST = 'My novel'
const UNFINISHED = 'unfinished'

class Projects {
  constructor(data) {
    this.data = data
    this.root = path.join(data, 'projects')
  }
  dir(id) {
    if (!/^[\w-]+$/.test(id)) throw new Error('Unknown project.')
    return path.join(this.root, id)
  }
  database(id) {
    return path.join(this.dir(id), 'novel.db')
  }

  read(id) {
    return JSON.parse(fs.readFileSync(path.join(this.dir(id), 'project.json'), 'utf8'))
  }
  write(id, fields) {
    const file = path.join(this.dir(id), 'project.json')
    let now = {}
    try {
      now = this.read(id)
    } catch {
      /* new, or unreadable: the novel itself is another file */
    }
    fs.writeFileSync(file + '.tmp', JSON.stringify({ ...now, ...fields }, null, 2))
    moveFile(file + '.tmp', file)
  }
  settings(id) {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir(id), 'settings.json'), 'utf8'))
    } catch {
      return {}
    }
  }
  /** A folder with a novel in it, or one that should have a novel in it: hiding that would look as if the book never existed. */
  isProject(id) {
    const has = (name) => fs.existsSync(path.join(this.dir(id), name))
    if (has(UNFINISHED)) return false
    if (has('project.json'))
      try {
        finishSwap(this.database(id))
      } catch (error) {
        console.error('The novel could not be put back:', error.message)
      }
    return has('novel.db') || has('project.json')
  }
  /** Most recently opened first. */
  list() {
    if (!fs.existsSync(this.root)) return []
    return fs
      .readdirSync(this.root)
      .filter((id) => /^[\w-]+$/.test(id) && this.isProject(id))
      .map((id) => {
        let about = {}
        try {
          about = this.read(id)
        } catch {
          /* shown under its folder's name */
        }
        return {
          id,
          name: about.name || 'Unnamed project',
          folder: about.folder || id,
          saveDir: about.saveDir,
          openedAt: about.openedAt ?? 0,
          words: about.words ?? null,
          chapters: about.chapters ?? null,
        }
      })
      .sort((a, b) => b.openedAt - a.openedAt || a.name.localeCompare(b.name))
  }
  /** The name of this project's folder among the backups and Word files. */
  freeFolder(name, except, used = () => false) {
    const taken = new Set(
      this.list()
        .filter((p) => p.id !== except)
        .map((p) => p.folder.toLowerCase()),
    )
    for (let n = 1; ; n++) {
      const folder = fileName(name) + (n > 1 ? ` ${n}` : '')
      if (!taken.has(folder.toLowerCase()) && !used(folder)) return folder
    }
  }
  /** `saveDir`: where its backups and Word files go, or nothing for the places used before. */
  create(name, saveDir, used = () => false) {
    const clean = String(name).trim().slice(0, 120)
    if (!clean) throw new Error('A project needs a name.')
    const id = randomUUID()
    const folder = this.freeFolder(clean, null, (folder) => used(folder, saveDir))
    const unfinished = path.join(this.dir(id), UNFINISHED)
    fs.mkdirSync(this.dir(id), { recursive: true })
    fs.writeFileSync(unfinished, '')
    this.write(id, { name: clean, folder, saveDir, openedAt: Date.now() })
    const store = new Store(this.database(id), { create: true })
    try {
      this.count(id, store)
    } finally {
      store.close()
    }
    fs.rmSync(unfinished) // from here on it is a project
    return id
  }
  /** For the start page. */
  count(id, store) {
    const { chapters } = store.overview()
    this.write(id, { chapters: chapters.length, words: chapters.reduce((n, c) => n + c.words, 0) })
  }

  // -- from before there were projects ---------------------------------------
  /**
   * The novel from an older Braid becomes a project. It is copied, the copy is compared
   * with the original row by row, and only then does the original step aside. It is
   * kept under another name, never deleted. `backup` is called first, with the original open.
   */
  adopt({ backup, settings = {} }) {
    const old = path.join(this.data, 'novel.db')
    if (!fs.existsSync(old)) return null
    const store = new Store(old)
    let print, words, chapters
    try {
      print = fingerprint(store)
      ;({ length: chapters } = store.overview().chapters)
      words = store.overview().chapters.reduce((n, c) => n + c.words, 0)
      const known = this.list().some((p) => {
        try {
          return this.read(p.id).adopted === print
        } catch {
          return false
        }
      })
      if (known) {
        store.close()
        this.setAside(old)
        return null
      } // it was interrupted right at the end last time
      if (!words && this.list().length) {
        store.close()
        this.setAside(old)
        return null
      } // the empty novel an older version made when it was opened again
      if (!backup(store)) throw new Error('The novel could not be backed up first.')
    } finally {
      try {
        store.close()
      } catch {
        /* already */
      }
    }

    // The project is built in its final place, because not every computer lets a folder be
    // renamed. While the note UNFINISHED is in there, it does not count as a project.
    const id = randomUUID()
    const dir = this.dir(id)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, UNFINISHED), '')
    for (const end of ['', '-wal']) if (fs.existsSync(old + end)) fs.copyFileSync(old + end, this.database(id) + end)
    const check = new Store(this.database(id))
    try {
      if (fingerprint(check) !== print) throw new Error('The copy of the novel was not the same as the original.')
    } finally {
      check.close()
    }
    const name = this.list().some((p) => p.name === FIRST) ? `${FIRST} (from an older Braid)` : FIRST
    const { panes, order, export: exporting } = settings
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ panes, order, export: exporting }))
    if (fs.existsSync(path.join(this.data, 'word-files.json')))
      fs.copyFileSync(path.join(this.data, 'word-files.json'), path.join(dir, 'word-files.json'))
    fs.writeFileSync(
      path.join(dir, 'project.json'),
      JSON.stringify({ name, folder: this.freeFolder(name), openedAt: Date.now(), adopted: print, chapters, words }),
    )
    fs.rmSync(path.join(dir, UNFINISHED)) // from here on it is a project
    this.setAside(old)
    this.tidy(print)
    return id
  }
  /** Removes what earlier attempts left behind, but only copies of exactly the novel that is a project now. */
  tidy(print) {
    for (const name of fs.readdirSync(this.root)) {
      const dir = path.join(this.root, name)
      if (!/^[\w-]+\.new$/.test(name) && !fs.existsSync(path.join(dir, UNFINISHED))) continue
      try {
        const store = new Store(path.join(dir, 'novel.db'))
        let same
        try {
          same = fingerprint(store) === print
        } finally {
          store.close()
        }
        if (same) fs.rmSync(dir, { recursive: true })
      } catch {
        /* it takes a little space, and does no harm */
      }
    }
  }
  /** The same for a novel that became a project earlier, as 0.13.0 did without tidying up. */
  tidyAll() {
    if (!fs.existsSync(this.root) || !fs.readdirSync(this.root).some((name) => name.endsWith('.new'))) return
    for (const { id } of this.list()) {
      let adopted
      try {
        ;({ adopted } = this.read(id))
      } catch {
        continue
      }
      if (adopted) this.tidy(adopted)
    }
  }
  setAside(old) {
    const aside = path.join(this.data, `before projects ${stamp(new Date())}.db`)
    // The project is complete by now, so this must not keep Braid from opening. It is tried again next time.
    try {
      for (const end of ['-wal', '-shm', '']) if (fs.existsSync(old + end)) moveFile(old + end, aside + end)
    } catch (error) {
      console.error('The old file stays where it was:', error.message)
    }
  }
}

/** The same for two databases exactly when everything in them is the same. */
function fingerprint(store) {
  const sum = createHash('sha256')
  for (const { name } of store.all(
    `SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
  )) {
    const columns = store
      .all(`SELECT name FROM pragma_table_info('${name}')`)
      .map((_c, i) => i + 1)
      .join()
    for (const row of store.all(`SELECT * FROM "${name}" ORDER BY ${columns}`)) sum.update(name + JSON.stringify(row))
  }
  return sum.digest('hex')
}

module.exports = { Projects, fingerprint, FIRST }
