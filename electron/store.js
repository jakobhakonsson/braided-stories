// The store: the only code that touches the database file.
//
// The key idea of the app lives in this file. A chapter's text is saved ONCE,
// in the `chapters` table. A book order is only a list of chapter ids. "Anna's
// document" and "the book" are therefore not files that must be kept in sync:
// they are two ways of asking for the same rows.
const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const { randomUUID } = require('node:crypto')

const APPLICATION_ID = 0x42524144 // "BRAD": marks a file as one of ours
const SCHEMA_VERSION = 6

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const SNAPSHOT_EVERY = 5 * MINUTE // while writing, keep an older version this often
const BIG_CHANGE = 100 // characters removed or replaced in one save: always keep the text before it

// What new characters get. All are also in the grid people choose from (src/colours.ts), but there is
// no red or green among them: those read as "wrong" and "right". And no orange: that is for the name Braid.
const COLOURS = [
  ...['#3c78d8', '#bf9000', '#a4c2f4', '#134f5c', '#a64d79', '#9900ff', '#7f6000', '#76a5af', '#674ea7'],
  ...['#c27ba0', '#45818e', '#d5a6bd', '#1155cc', '#8e7cc3', '#6d9eeb', '#0b5394', '#666666', '#a2c4c9'],
]

/** How different two colours look, from 0 to about 1: their distance in OKLab, made to match what eyes see. */
function difference(a, b) {
  const lab = (hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }
  const [x, y] = [lab(a), lab(b)]
  return Math.hypot(...x.map((v, i) => v - y[i]))
}
// Up to 0.14.0 characters got other ones. These have a clear successor; the reds and greens get a free one.
const SUCCESSOR = {
  '#8a56c2': '#6540b0',
  '#b7791f': '#b5820c',
  '#1f8a9c': '#2a9dbd',
  '#c24a86': '#a63a86',
  '#5b6678': '#667285',
}
const BEFORE = [...Object.keys(SUCCESSOR), '#c2513f', '#2f8a63', '#6b7a2a', '#a0522d']

// How the file is organised. When that changes, a step is added at the end and the ones before are
// never touched, so a novel from any older Braid can be brought up to date, one step after the other.
const MIGRATIONS = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE characters (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, colour TEXT NOT NULL, rank INTEGER NOT NULL
  );
  CREATE TABLE chapters (
    id TEXT PRIMARY KEY,
    character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
    title TEXT NOT NULL DEFAULT '',
    synopsis TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,            -- the text, as Tiptap JSON
    words INTEGER NOT NULL DEFAULT 0,
    rank INTEGER NOT NULL,            -- order among chapters not placed in a book
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER                -- set = in the bin; the text is kept
  );
  CREATE TABLE orders (id TEXT PRIMARY KEY, name TEXT NOT NULL, rank INTEGER NOT NULL);
  CREATE TABLE order_items (
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (order_id, chapter_id)
  );
  CREATE TABLE versions (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    content TEXT NOT NULL, words INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX versions_by_chapter ON versions(chapter_id, created_at);
  `,
  // 2: comments. The text only holds a mark with the comment's id.
  `
  CREATE TABLE comments (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    author TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    resolved_at INTEGER, deleted_at INTEGER
  );
  `,
  // 3: character profiles. The picture is a small JPEG written as text.
  `
  ALTER TABLE characters ADD COLUMN description TEXT NOT NULL DEFAULT '';
  ALTER TABLE characters ADD COLUMN picture TEXT;
  ALTER TABLE characters ADD COLUMN picture_at INTEGER;
  `,
  // 4: lines drawn between two chapters. They have no direction, so each pair is stored one way round.
  `
  CREATE TABLE links (
    id TEXT PRIMARY KEY,
    a TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    b TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    note TEXT NOT NULL DEFAULT '',
    CHECK (a < b), UNIQUE (a, b)
  );
  `,
  // 5: a deleted character is kept, like a deleted chapter, so that both can come back together.
  `
  ALTER TABLE characters ADD COLUMN deleted_at INTEGER;
  `,
  // 6: proofreading. The text as it was sent out, and what the proofreader suggests. A suggestion is a place in
  // that text ("from" to "until", counted in characters) and what should be there, never a part of the chapter.
  `
  CREATE TABLE proofs (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, sent_at INTEGER NOT NULL,
    chapters TEXT NOT NULL            -- JSON: [{ id, heading, content }]
  );
  CREATE TABLE suggestions (
    id TEXT PRIMARY KEY,
    proof_id TEXT NOT NULL REFERENCES proofs(id) ON DELETE CASCADE,
    sent_as TEXT NOT NULL,            -- the chapter it was when it was sent
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE, -- where those words are now
    block TEXT,                       -- the id of the paragraph it starts in
    start INTEGER NOT NULL, until INTEGER NOT NULL,
    old TEXT NOT NULL,
    runs TEXT,                        -- JSON: the new words and their looks. NULL: only the looks change
    was TEXT NOT NULL, look TEXT NOT NULL,
    author TEXT NOT NULL, created_at INTEGER NOT NULL,
    decided TEXT CHECK (decided IN ('accepted', 'rejected')), decided_at INTEGER
  );
  CREATE INDEX suggestions_by_chapter ON suggestions(chapter_id);
  `,
]

const DEFAULT_FORMAT = { font: 'Times New Roman', size: 12, spacing: 1.15 }

const emptyDoc = () => ({ type: 'doc', content: [{ type: 'paragraph', attrs: { id: randomUUID() } }] })

/** Plain text of a document, one line per paragraph. */
function plainText(node) {
  if (node.type === 'text') return node.text
  if (node.type === 'hardBreak') return '\n'
  if (!node.content) return ''
  const block = !['text', 'hardBreak'].includes(node.content[0]?.type) // holds paragraphs, not words
  return node.content.map(plainText).join(block ? '\n' : '')
}
/** How much of the old text is gone, counted from the first difference to the last. */
function lost(old, now) {
  let start = 0,
    end = 0
  const most = Math.min(old.length, now.length)
  while (start < most && old[start] === now[start]) start++
  while (end < most - start && old[old.length - 1 - end] === now[now.length - 1 - end]) end++
  return old.length - start - end
}
/** The permanent ids of the paragraphs in a stored text. */
const blockIds = (json) => [...json.matchAll(/"id":"([\w-]+)"/g)].map((m) => m[1])
const countWords = (text) => (text.match(/[\p{L}\p{N}]+(?:['’\-.,][\p{L}\p{N}]+)*/gu) || []).length

/** At most this many letters, cut after a whole word, with "…" when there was more. */
const shorten = (text, most) =>
  text.length <= most
    ? text
    : text
        .slice(0, most)
        .replace(/(?<=\S)\s+\S*$/, '')
        .replace(/[\s,;:.–—-]+$/, '') + '…'

class Store {
  /** Only `create` may start a new novel. Otherwise a missing or empty file is an error: an empty book would look as if everything was lost. */
  constructor(file, { now = Date.now, create = false } = {}) {
    if (!create && !fs.existsSync(file)) throw new Error('The file of this novel is missing.')
    this.file = file
    this.now = now
    this.db = new DatabaseSync(file)
    try {
      // FULL: when a save returns, the bytes are on the disk, even if the power goes.
      this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;')
      this.migrate(create)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  // -- plumbing ------------------------------------------------------------
  one(sql, ...args) {
    return this.db.prepare(sql).get(...args)
  }
  all(sql, ...args) {
    return this.db.prepare(sql).all(...args)
  }
  run(sql, ...args) {
    return this.db.prepare(sql).run(...args)
  }

  /** Everything inside happens completely or not at all. */
  write(fn) {
    if (this.db.isTransaction) return fn() // already inside a larger all-or-nothing step
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.run(`INSERT INTO meta VALUES ('revision', 1) ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1`)
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Checks the file, and brings one from an older Braid up to date. A copy from before is kept beside it. */
  migrate(create) {
    const version = this.one('PRAGMA user_version').user_version
    const appId = this.one('PRAGMA application_id').application_id
    const tables = this.one('SELECT count(*) AS n FROM sqlite_schema').n
    if (!tables && !create) throw new Error('The file of this novel is empty.')
    if (tables > 0 && appId !== APPLICATION_ID) throw new Error('This file was not made by Braid.')
    if (version > SCHEMA_VERSION) throw new Error('This file was made by a newer version of Braid.')
    const check = this.one('PRAGMA quick_check')
    if (check.quick_check !== 'ok') throw new Error('The file is damaged: ' + check.quick_check)
    if (version === SCHEMA_VERSION) return
    if (version > 0) {
      // About to change how the file is organised. Keep a copy from before, just in case.
      const copy = `${this.file}.version-${version}`
      if (!fs.existsSync(copy)) this.db.prepare('VACUUM INTO ?').run(copy)
    }
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (let v = version; v < SCHEMA_VERSION; v++) this.db.exec(MIGRATIONS[v])
      this.db.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${SCHEMA_VERSION}`)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    if (version === 0) {
      const orderId = randomUUID()
      this.write(() => this.run('INSERT INTO orders VALUES (?, ?, 0)', orderId, 'Order 1'))
      this.createChapter({ orderId })
    }
  }

  /** Goes up by one with every change, which is how a backup knows whether there is anything new. */
  revision() {
    return Number(this.one(`SELECT value FROM meta WHERE key = 'revision'`)?.value ?? 0)
  }
  close() {
    this.db.close()
  }

  // -- reading -------------------------------------------------------------
  /** Everything except the chapter texts, which are loaded one by one. */
  overview() {
    const chapter = `SELECT id, character_id AS characterId, title, synopsis, words, updated_at AS updatedAt FROM chapters`
    return {
      format: this.format(),
      characters: this.all(
        'SELECT id, name, colour, description, picture_at AS pictureAt FROM characters WHERE deleted_at IS NULL ORDER BY rank',
      ),
      gone: this.all('SELECT id, name FROM characters WHERE deleted_at IS NOT NULL'), // deleted, but their chapters in the bin say whose they are
      chapters: this.all(`${chapter} WHERE deleted_at IS NULL ORDER BY rank`),
      bin: this.all(`${chapter} WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`),
      comments: this.all(
        'SELECT id, chapter_id AS chapterId, author, body, created_at AS createdAt, resolved_at AS resolvedAt FROM comments WHERE deleted_at IS NULL ORDER BY created_at',
      ),
      proofs: this.all('SELECT id, name, sent_at AS sentAt FROM proofs ORDER BY sent_at DESC'),
      suggestions: this.suggestions(),
      // A line to a chapter in the bin is hidden, and comes back with the chapter.
      links: this.all(
        `SELECT id, a, b, note FROM links WHERE NOT EXISTS (SELECT 1 FROM chapters WHERE chapters.id IN (a, b) AND deleted_at IS NOT NULL) ORDER BY rowid`,
      ),
      orders: this.all('SELECT id, name FROM orders ORDER BY rank').map((order) => ({
        ...order,
        chapterIds: this.all(
          `SELECT chapter_id FROM order_items JOIN chapters ON chapters.id = chapter_id
           WHERE order_id = ? AND deleted_at IS NULL ORDER BY position`,
          order.id,
        ).map((r) => r.chapter_id),
      })),
    }
  }

  format() {
    const row = this.one(`SELECT value FROM meta WHERE key = 'format'`)
    const { font, size, spacing } = { ...DEFAULT_FORMAT, ...(row ? JSON.parse(row.value) : {}) }
    // These end up in a style sheet, and the file may be a backup from someone else.
    return {
      font: /^[\p{L}\p{N} ._-]{1,60}$/u.test(font) ? font : DEFAULT_FORMAT.font,
      size: typeof size === 'number' && size >= 6 && size <= 72 ? size : DEFAULT_FORMAT.size,
      spacing: typeof spacing === 'number' && spacing >= 0.8 && spacing <= 3 ? spacing : DEFAULT_FORMAT.spacing,
    }
  }
  setFormat({ font, size, spacing }) {
    if (!(size >= 6 && size <= 72) || !(spacing >= 0.8 && spacing <= 3)) throw new Error('That size does not work.')
    this.write(() =>
      this.run(
        `INSERT INTO meta VALUES ('format', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        JSON.stringify({ font, size, spacing }),
      ),
    )
  }

  content(id) {
    const row = this.one('SELECT content FROM chapters WHERE id = ?', id)
    if (!row) throw new Error('That chapter no longer exists.')
    return JSON.parse(row.content)
  }
  /**
   * How these chapters begin, as a few lines of text for each, and how long they are. A heading that only
   * repeats whose chapter it is, or its number or title, is left out.
   */
  glance(ids) {
    const found = {}
    for (const id of ids) {
      const row = this.one(
        'SELECT content, title, name FROM chapters LEFT JOIN characters ON characters.id = character_id WHERE chapters.id = ?',
        id,
      )
      if (!row) continue
      const doc = JSON.parse(row.content)
      const bare = (text) =>
        text
          .replace(/^(chapter\s+[\p{L}\p{N}-]+|[\divxlc]+(?=[\s.:)–-]|$))?[\s.:)–-]*/iu, '')
          .trim()
          .toLowerCase()
      const known = ['', ...[row.title, row.name].filter(Boolean).map((t) => bare(t))]
      let line = '',
        heading = ''
      for (const block of doc.content ?? []) {
        const text = plainText(block).replace(/\s+/g, ' ').trim()
        if (!/[\p{L}\p{N}]/u.test(text)) continue // so no empty lines, and no "* * *"
        if (!line && (block.type === 'heading' || known.includes(bare(text)))) heading ||= text
        else line += (line && ' ') + text
        if (line.length > 400) break
      }
      // Counted like "Characters (with spaces)" in Word: the ends of paragraphs are not characters.
      found[id] = { line: shorten(line || heading, 400), characters: plainText(doc).replaceAll('\n', '').length }
    }
    return found
  }

  // -- chapters ------------------------------------------------------------
  /** With an orderId the chapter is placed in that book: after `afterId`, or last. */
  createChapter({ characterId = null, title = '', content = emptyDoc(), orderId = null, afterId = null } = {}) {
    const id = randomUUID()
    const now = this.now()
    this.write(() => {
      const rank = this.one('SELECT coalesce(max(rank), 0) + 1 AS r FROM chapters').r
      this.run(
        `INSERT INTO chapters (id, character_id, title, content, words, rank, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        characterId,
        title,
        JSON.stringify(content),
        countWords(plainText(content)),
        rank,
        now,
        now,
      )
      if (orderId) {
        const ids = this.orderIds(orderId)
        const at = ids.indexOf(afterId)
        ids.splice(at < 0 ? ids.length : at + 1, 0, id)
        this.writeOrder(orderId, ids)
      }
    })
    return id
  }

  /** Add many chapters at once. If one fails, none are added. */
  importChapters(files, orderId = null) {
    const ids = []
    // The blank chapter a new novel starts with is only in the way once there is real text.
    const present = this.all('SELECT id, title, words FROM chapters WHERE deleted_at IS NULL')
    const blank = present.length === 1 && !present[0].title && !present[0].words ? present[0].id : null
    this.write(() => {
      if (blank) this.deleteChapter(blank)
      for (const { character, chapters } of files) {
        const name = character?.trim()
        const known = name && this.namesake(name)
        const characterId = known ? known.id : name ? this.createCharacter(name) : null
        for (const { title, content, comments = [] } of chapters) {
          const id = this.createChapter({ characterId, title, content, orderId })
          ids.push(id)
          for (const comment of comments) this.saveComment({ ...comment, chapterId: id })
        }
      }
    })
    return ids
  }

  /** Title, summary or character: whichever of them is in `fields`. */
  updateChapter(id, fields) {
    const columns = { title: 'title', synopsis: 'synopsis', characterId: 'character_id' }
    this.write(() => {
      for (const [key, column] of Object.entries(columns)) {
        if (key in fields) this.run(`UPDATE chapters SET ${column} = ?, updated_at = ? WHERE id = ?`, fields[key], this.now(), id)
      }
    })
  }

  /** Stores the text of a chapter. Before a big change, or every few minutes, the text from before is kept as a version. */
  saveContent(id, doc) {
    const row = this.one('SELECT content, words FROM chapters WHERE id = ?', id)
    if (!row) throw new Error('That chapter no longer exists.')
    if (doc?.type !== 'doc') throw new Error('Refused to save something that is not a chapter.')
    const content = JSON.stringify(doc)
    if (content === row.content) return { words: row.words }
    const text = plainText(doc)
    const words = countWords(text)
    this.write(() => {
      const last = this.one('SELECT max(created_at) AS at FROM versions WHERE chapter_id = ?', id).at ?? 0
      const removed = lost(plainText(JSON.parse(row.content)), text)
      if (this.now() - last >= SNAPSHOT_EVERY || removed >= BIG_CHANGE) this.keepVersion(id)
      this.run('UPDATE chapters SET content = ?, words = ?, updated_at = ? WHERE id = ?', content, words, this.now(), id)
    })
    return { words }
  }

  // -- splitting and joining -------------------------------------------------
  // Both answer with a note of how things were, which `undoRearrange` puts back.
  remember(ids) {
    return {
      chapters: ids.map((id) => ({
        id,
        title: this.one('SELECT title FROM chapters WHERE id = ?', id).title,
        content: this.content(id),
      })),
      comments: ids.flatMap((id) => this.all('SELECT id, chapter_id AS chapterId FROM comments WHERE chapter_id = ?', id)),
      suggestions: ids.flatMap((id) => this.all('SELECT id, chapter_id AS chapterId FROM suggestions WHERE chapter_id = ?', id)),
      made: [],
      binned: [],
      links: [],
    }
  }
  /** Comments belong to the chapter that has their mark. */
  moveComments(content, chapterId) {
    const marked = new Set()
    const look = (node) => {
      for (const m of node.marks ?? []) if (m.type === 'comment') marked.add(m.attrs.id)
      node.content?.forEach(look)
    }
    look(content)
    for (const id of marked) this.run('UPDATE comments SET chapter_id = ? WHERE id = ?', chapterId, id)
  }
  /** Suggestions go where the paragraph went that they are about. */
  moveSuggestions(content, chapterId, from) {
    const here = new Set(blockIds(JSON.stringify(content)))
    for (const s of this.all('SELECT id, block FROM suggestions WHERE chapter_id = ?', from))
      if (here.has(s.block)) this.run('UPDATE suggestions SET chapter_id = ? WHERE id = ?', chapterId, s.id)
  }
  /** The first piece stays in this chapter. The others become new ones, right after it in every book. */
  splitChapter(id, pieces) {
    const [first, ...rest] = pieces
    const row = this.one(
      'SELECT title, content, character_id AS characterId FROM chapters WHERE id = ? AND deleted_at IS NULL',
      id,
    )
    if (!row || !rest.length) throw new Error('There is nothing to split.')
    const size = (doc) => countWords(plainText(doc))
    if (
      pieces.reduce((n, p) => n + size(p.content) + countWords(p.line ?? ''), 0) < // the line "Chapter 4" has left the text
      size(JSON.parse(row.content))
    )
      throw new Error('Refused: some words would be lost.')
    const undo = this.remember([id])
    this.write(() => {
      this.keepVersion(id)
      const now = this.now()
      this.run(
        'UPDATE chapters SET title = ?, content = ?, words = ?, updated_at = ? WHERE id = ?',
        first.title,
        JSON.stringify(first.content),
        size(first.content),
        now,
        id,
      )
      let last = id
      for (const { title, content } of rest) {
        const next = this.createChapter({ characterId: row.characterId, title, content })
        for (const { id: order } of this.all('SELECT id FROM orders')) {
          const ids = this.orderIds(order)
          const at = ids.indexOf(last)
          if (at >= 0) {
            ids.splice(at + 1, 0, next)
            this.writeOrder(order, ids)
          }
        }
        const { rank } = this.one('SELECT rank FROM chapters WHERE id = ?', last)
        this.run('UPDATE chapters SET rank = rank + 1 WHERE rank > ?', rank)
        this.run('UPDATE chapters SET rank = ? WHERE id = ?', rank + 1, next)
        this.moveComments(content, next)
        this.moveSuggestions(content, next, id)
        undo.made.push(next)
        last = next
      }
      this.moveComments(first.content, id) // a comment across a cut stays with its beginning
    })
    return undo
  }
  /** `content` is the text of both. The second chapter goes to the bin, with its own text still in it. */
  joinChapters(id, second, content) {
    const size = (doc) => countWords(plainText(doc))
    if (size(content) < size(this.content(id)) + size(this.content(second))) throw new Error('Refused: some words would be lost.')
    const undo = this.remember([id, second])
    this.write(() => {
      this.keepVersion(id)
      this.run(
        'UPDATE chapters SET content = ?, words = ?, updated_at = ? WHERE id = ?',
        JSON.stringify(content),
        size(content),
        this.now(),
        id,
      )
      this.run('UPDATE comments SET chapter_id = ? WHERE chapter_id = ?', id, second)
      this.run('UPDATE suggestions SET chapter_id = ? WHERE chapter_id = ?', id, second)
      for (const link of this.all('SELECT a, b, note FROM links WHERE a = ? OR b = ?', second, second)) {
        const other = link.a === second ? link.b : link.a
        if (other === id || this.one('SELECT 1 FROM links WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)', id, other, other, id))
          continue
        undo.links.push(this.createLink(id, other, link.note))
      }
      this.deleteChapter(second)
      undo.binned.push(second)
    })
    return undo
  }
  /** Puts back what a split or a join changed, from the note they answered with. */
  undoRearrange({ chapters, comments, suggestions, made, binned, links }) {
    this.write(() => {
      for (const { id, title, content } of chapters) {
        this.keepVersion(id)
        this.run(
          'UPDATE chapters SET title = ?, content = ?, words = ?, updated_at = ? WHERE id = ?',
          title,
          JSON.stringify(content),
          countWords(plainText(content)),
          this.now(),
          id,
        )
      }
      for (const c of comments) this.run('UPDATE comments SET chapter_id = ? WHERE id = ?', c.chapterId, c.id)
      for (const s of suggestions) this.run('UPDATE suggestions SET chapter_id = ? WHERE id = ?', s.chapterId, s.id)
      binned.forEach((id) => this.restoreChapter(id))
      links.forEach((id) => this.deleteLink(id))
      // Something written in a new chapter since then is kept in the bin.
      for (const id of made) {
        const row = this.one('SELECT created_at = updated_at AS untouched FROM chapters WHERE id = ?', id)
        if (row?.untouched && !this.one('SELECT 1 FROM comments WHERE chapter_id = ?', id))
          this.run('DELETE FROM chapters WHERE id = ?', id)
        else this.deleteChapter(id)
      }
    })
  }

  deleteChapter(id) {
    this.write(() => this.run('UPDATE chapters SET deleted_at = ? WHERE id = ?', this.now(), id))
  }
  restoreChapter(id) {
    this.write(() => {
      this.run('UPDATE chapters SET deleted_at = NULL WHERE id = ?', id)
      const owner = this.one(
        'SELECT characters.id, name FROM chapters JOIN characters ON characters.id = character_id WHERE chapters.id = ? AND characters.deleted_at IS NOT NULL',
        id,
      )
      if (!owner) return
      // Their character comes back too, unless there is a new one by that name: then the chapter is theirs.
      const now = this.namesake(owner.name)
      if (now) this.run('UPDATE chapters SET character_id = ? WHERE id = ?', now.id, id)
      else this.run('UPDATE characters SET deleted_at = NULL WHERE id = ?', owner.id)
    })
  }

  // -- older versions ------------------------------------------------------
  /** Copy the text as it is on disk right now into the version list. */
  keepVersion(id) {
    const now = this.now()
    const row = this.one('SELECT content, words FROM chapters WHERE id = ?', id)
    const last = this.one('SELECT content FROM versions WHERE chapter_id = ? ORDER BY created_at DESC, rowid DESC', id)
    if (row.content === last?.content || plainText(JSON.parse(row.content)).trim() === '') return
    this.run('INSERT INTO versions VALUES (?, ?, ?, ?, ?)', randomUUID(), id, row.content, row.words, now)
    this.thinVersions(id, now)
  }
  snapshot(id) {
    this.write(() => this.keepVersion(id))
  }

  /** Keep everything from the last day, then one an hour for a week, then one a day. */
  thinVersions(id, now) {
    const seen = new Set()
    for (const v of this.all(
      'SELECT id, created_at AS at FROM versions WHERE chapter_id = ? ORDER BY created_at DESC, rowid DESC',
      id,
    )) {
      const age = now - v.at
      if (age < DAY) continue
      const slot = age < 7 * DAY ? 'h' + Math.floor(v.at / HOUR) : 'd' + Math.floor(v.at / DAY)
      if (seen.has(slot)) this.run('DELETE FROM versions WHERE id = ?', v.id)
      seen.add(slot)
    }
  }

  versions(id) {
    return this.all(
      'SELECT id, words, created_at AS at FROM versions WHERE chapter_id = ? ORDER BY created_at DESC, rowid DESC',
      id,
    )
  }
  versionContent(id) {
    return JSON.parse(this.one('SELECT content FROM versions WHERE id = ?', id).content)
  }

  // -- comments ------------------------------------------------------------
  saveComment({ id, chapterId, body, author = '', at = this.now() }) {
    this.write(() =>
      this.run(
        `INSERT INTO comments (id, chapter_id, author, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
        id,
        chapterId,
        author,
        body,
        at,
        this.now(),
      ),
    )
  }
  resolveComment(id, resolved) {
    this.write(() => this.run('UPDATE comments SET resolved_at = ? WHERE id = ?', resolved ? this.now() : null, id))
  }
  deleteComment(id, deleted) {
    this.write(() => this.run('UPDATE comments SET deleted_at = ? WHERE id = ?', deleted ? this.now() : null, id))
  }

  // -- proofreading ----------------------------------------------------------
  /** Keeps the text as it is sent out, to compare with what comes back. */
  keepProof(name, chapters) {
    const id = randomUUID()
    this.write(() => this.run('INSERT INTO proofs VALUES (?, ?, ?, ?)', id, name, this.now(), JSON.stringify(chapters)))
    return id
  }
  /** For a sending that did not happen after all. */
  dropProof(id) {
    this.write(() => this.run('DELETE FROM proofs WHERE id = ?', id))
  }
  proof(id) {
    const row = this.one('SELECT id, sent_at AS sentAt, chapters FROM proofs WHERE id = ?', id)
    return row ? { ...row, chapters: JSON.parse(row.chapters) } : null
  }
  /** Rejected ones are kept too, so the same file cannot bring them back, but nobody needs to see them. */
  suggestions(rejected = false) {
    return this.all(
      `SELECT id, proof_id AS proofId, sent_as AS sentAs, chapter_id AS chapterId, block, start AS "from", until AS "to",
         old, runs, was, look, author, created_at AS at, decided
       FROM suggestions ${rejected ? '' : `WHERE decided IS NOT 'rejected'`} ORDER BY start, rowid`,
    ).map((s) => ({ ...s, runs: s.runs && JSON.parse(s.runs) }))
  }
  /** In which chapter each of these paragraphs is now. One that is in use goes before one in the bin. */
  homes(blocks) {
    const wanted = new Set(blocks),
      found = {}
    for (const c of this.all('SELECT id, content FROM chapters ORDER BY deleted_at IS NOT NULL, rank'))
      for (const block of blockIds(c.content)) if (wanted.has(block)) found[block] ??= c.id
    return found
  }
  /**
   * What came back from a proofreader: suggestions, comments, and the chapters again with the places of those
   * comments marked in them. Suggestions that are here already are left out, from the same file or someone else.
   */
  takeProof(proofId, { suggestions, comments, chapters }) {
    return this.write(() => {
      const key = (s) => JSON.stringify([s.sentAs, s.from, s.to, s.runs, s.look])
      const known = new Set(
        this.suggestions(true)
          .filter((s) => s.proofId === proofId)
          .map(key),
      )
      let added = 0
      for (const s of suggestions) {
        if (known.has(key(s))) continue
        known.add(key(s))
        added++
        this.run(
          'INSERT INTO suggestions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)',
          ...[randomUUID(), proofId, s.sentAs, s.chapterId, s.block, s.from, s.to, s.old],
          ...[s.runs && JSON.stringify(s.runs), s.was, s.look, s.author, s.at],
        )
      }
      for (const c of chapters) this.replaceContent(c.id, c.content)
      for (const c of comments) this.saveComment(c)
      return added
    })
  }
  replaceContent(id, content) {
    this.keepVersion(id)
    const words = countWords(plainText(content))
    this.run(
      'UPDATE chapters SET content = ?, words = ?, updated_at = ? WHERE id = ?',
      JSON.stringify(content),
      words,
      this.now(),
      id,
    )
  }
  /** Changes several texts, all or none. Answers with how they were, which is also what undoes it. */
  replaceTexts(chapters) {
    return this.write(() => {
      const before = chapters.map(({ id }) => ({ id, content: this.content(id) }))
      for (const c of chapters) this.replaceContent(c.id, c.content)
      return before
    })
  }
  /** `decided` is 'accepted', 'rejected', or null to open them again. */
  decide(ids, decided) {
    this.write(() => {
      for (const id of ids)
        this.run('UPDATE suggestions SET decided = ?, decided_at = ? WHERE id = ?', decided, decided && this.now(), id)
    })
  }
  /** Stores chapters with many suggestions put in at once. Answers with how it was, for `undoAccept`. */
  acceptIn(chapters, ids) {
    return this.write(() => {
      const before = this.replaceTexts(chapters)
      this.decide(ids, 'accepted')
      return { chapters: before, ids }
    })
  }
  undoAccept({ chapters, ids }) {
    this.write(() => {
      this.replaceTexts(chapters)
      this.decide(ids, null)
    })
  }

  // -- lines between chapters, drawn in the Characters tab -------------------
  /** Connects two chapters. If they already are, that line is returned. */
  createLink(one, other, note = '') {
    const [a, b] = [one, other].sort()
    const known = this.one('SELECT id FROM links WHERE a = ? AND b = ?', a, b)
    if (known) return known.id
    const id = randomUUID()
    this.write(() => this.run('INSERT INTO links (id, a, b, note) VALUES (?, ?, ?, ?)', id, a, b, note))
    return id
  }
  setLinkNote(id, note) {
    this.write(() => this.run('UPDATE links SET note = ? WHERE id = ?', note, id))
  }
  deleteLink(id) {
    this.write(() => this.run('DELETE FROM links WHERE id = ?', id))
  }

  // -- characters ----------------------------------------------------------
  createCharacter(name) {
    const id = randomUUID()
    this.write(() => {
      const rank = this.one('SELECT coalesce(max(rank), -1) + 1 AS r FROM characters').r
      this.run('INSERT INTO characters (id, name, colour, rank) VALUES (?, ?, ?, ?)', id, name, this.freeColour(), rank)
    })
    return id
  }
  /** Of the colours the fewest have, mostly nobody, the one that differs most from all that are in use. */
  freeColour() {
    const used = this.all('SELECT colour FROM characters WHERE deleted_at IS NULL').map((c) => c.colour)
    if (!used.length) return COLOURS[0]
    const times = (colour) => used.filter((u) => u === colour).length
    const fewest = Math.min(...COLOURS.map(times))
    const nearest = (colour) => Math.min(1, ...used.filter((u) => u !== colour).map((u) => difference(colour, u)))
    return COLOURS.filter((c) => times(c) === fewest).reduce((best, c) => (nearest(c) > nearest(best) ? c : best))
  }
  /** Characters from Braid 0.14.0 or older lose those colours. Any other was chosen, and stays. Called when a project opens. */
  renewColours() {
    const old = this.all('SELECT id, colour FROM characters ORDER BY rank').filter((c) => BEFORE.includes(c.colour))
    if (!old.length) return
    this.write(() => {
      const give = (id, colour) => this.run('UPDATE characters SET colour = ? WHERE id = ?', colour, id)
      for (const c of old) if (SUCCESSOR[c.colour]) give(c.id, SUCCESSOR[c.colour])
      for (const c of old) if (!SUCCESSOR[c.colour]) give(c.id, this.freeColour())
    })
  }
  renameCharacter(id, name) {
    this.updateCharacter(id, { name })
  }
  updateCharacter(id, { name, description, picture, colour }) {
    if (colour !== undefined && !/^#[0-9a-f]{6}$/.test(colour)) throw new Error('That is not a colour.')
    if (picture && !/^data:image\/jpeg;base64,[\w+/=]+$/.test(picture)) throw new Error('That is not a picture.')
    this.write(() => {
      if (name !== undefined) this.run('UPDATE characters SET name = ? WHERE id = ?', name, id)
      if (colour !== undefined) this.run('UPDATE characters SET colour = ? WHERE id = ?', colour, id)
      if (description !== undefined) this.run('UPDATE characters SET description = ? WHERE id = ?', description, id)
      if (picture !== undefined)
        this.run('UPDATE characters SET picture = ?, picture_at = ? WHERE id = ?', picture, picture ? this.now() : null, id)
    })
  }
  picture(id) {
    return this.one('SELECT picture FROM characters WHERE id = ?', id)?.picture ?? null
  }
  /** The character that goes by this name, if there is one. */
  namesake(name) {
    return this.all('SELECT id, name FROM characters WHERE deleted_at IS NULL').find(
      (c) => c.name.toLowerCase() === name.toLowerCase(),
    )
  }
  /** Their chapters go to the bin with them. Answers with those chapters, for undoing it. */
  deleteCharacter(id) {
    return this.write(() => {
      const theirs = this.all('SELECT id FROM chapters WHERE character_id = ? AND deleted_at IS NULL', id).map((c) => c.id)
      theirs.forEach((chapter) => this.deleteChapter(chapter))
      this.run('UPDATE characters SET deleted_at = ? WHERE id = ?', this.now(), id)
      return theirs
    })
  }
  undoDeleteCharacter(id, chapters) {
    this.write(() => {
      this.run('UPDATE characters SET deleted_at = NULL WHERE id = ?', id)
      chapters.forEach((chapter) => this.restoreChapter(chapter))
    })
  }

  // -- book orders ---------------------------------------------------------
  /** Includes chapters in the bin, so a restored chapter returns to its old place. */
  orderIds(orderId) {
    return this.all('SELECT chapter_id FROM order_items WHERE order_id = ? ORDER BY position', orderId).map((r) => r.chapter_id)
  }
  writeOrder(orderId, ids) {
    this.run('DELETE FROM order_items WHERE order_id = ?', orderId)
    ids.forEach((id, position) => this.run('INSERT INTO order_items VALUES (?, ?, ?)', orderId, id, position))
  }

  /**
   * Puts chapters in a book, together, before `beforeId` (null = last), or takes them out.
   * Their text is untouched. `beforeId` then sorts them among the others that are out.
   * They keep the order given. Answers with how it was before, or null when nothing changed.
   */
  arrange(orderId, ids, placed, beforeId = null) {
    const before = { placed: this.orderIds(orderId), all: this.all('SELECT id FROM chapters ORDER BY rank').map((r) => r.id) }
    const insert = (list) => {
      const rest = list.filter((id) => !ids.includes(id)),
        at = rest.indexOf(beforeId)
      rest.splice(at < 0 ? rest.length : at, 0, ...ids)
      return rest
    }
    const next = placed
      ? { placed: insert(before.placed), all: before.all }
      : { placed: before.placed.filter((id) => !ids.includes(id)), all: insert(before.all) }
    if (JSON.stringify(next) === JSON.stringify(before)) return null
    this.write(() => this.writeArrangement(orderId, next))
    return before
  }
  writeArrangement(orderId, { placed, all }) {
    this.writeOrder(orderId, placed)
    all.forEach((id, rank) => this.run('UPDATE chapters SET rank = ? WHERE id = ?', rank + 1, id))
  }
  /** Undoes `arrange`. What was added in the meantime stays, at the end. */
  undoArrange(orderId, was) {
    const known = new Set(was.all),
      all = this.all('SELECT id FROM chapters ORDER BY rank').map((r) => r.id)
    const added = (id) => !known.has(id)
    this.write(() =>
      this.writeArrangement(orderId, {
        placed: [...was.placed.filter((id) => all.includes(id)), ...this.orderIds(orderId).filter(added)],
        all: [...was.all.filter((id) => all.includes(id)), ...all.filter(added)],
      }),
    )
  }

  createOrder(name, copyFrom = null) {
    const id = randomUUID()
    this.write(() => {
      const rank = this.one('SELECT coalesce(max(rank), -1) + 1 AS r FROM orders').r
      this.run('INSERT INTO orders VALUES (?, ?, ?)', id, name, rank)
      if (copyFrom) this.writeOrder(id, this.orderIds(copyFrom))
    })
    return id
  }
  renameOrder(id, name) {
    this.write(() => this.run('UPDATE orders SET name = ? WHERE id = ?', name, id))
  }
  deleteOrder(id) {
    if (this.one('SELECT count(*) AS n FROM orders').n === 1) throw new Error('A book needs at least one order.')
    this.write(() => this.run('DELETE FROM orders WHERE id = ?', id))
  }
}

module.exports = { COLOURS, difference, Store, plainText, countWords, emptyDoc }
