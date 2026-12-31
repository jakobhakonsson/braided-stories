// Proofreading: from "the text as it was sent" and "the file as it came back" to suggestions.
//
// Suggestions never touch the chapter. They are kept apart from it (the `suggestions` table), as places
// in the text AS IT WAS SENT, which never changes. To show one, `locate` compares that text with the
// chapter of now: words that are still the same have a place there. So you can write on in the meantime.
// Because the two texts are compared, it does not matter if the proofreader forgot Track Changes.
import type { JSONContent } from '@tiptap/core'
import { Fragment, Slice, type Node, type Schema } from '@tiptap/pm/model'
import type { Transform } from '@tiptap/pm/transform'
import {
  blockAt,
  BREAK,
  differences,
  flatten,
  lay,
  MARKS,
  runsBetween,
  type Block,
  type Change,
  type Flat,
  type Run,
} from './proofText'
import type { Returned, Trace } from './proofWord'

/** A chapter as it went out. */
export type SentChapter = { id: string; heading: string; content: JSONContent }
export type Sent = { id: string; sentAt: number; chapters: SentChapter[] }
export type Suggestion = {
  id: string
  /** Which sending it belongs to, and which chapter that was. */
  proofId: string
  sentAs: string
  /** The chapter it is in now: a split may have moved it. */
  chapterId: string
  /** The paragraph it starts in. */
  block: string | null
  /** Where, in the text that was sent. */
  from: number
  to: number
  old: string
  /** What to put there. Null when only the look changes, from `was` to `look`. */
  runs: Run[] | null
  was: string
  look: string
  author: string
  at: number
  decided: 'accepted' | 'rejected' | null
}
export type FoundComment = {
  sentAs: string
  from: number
  to: number
  block: string | null
  author: string
  body: string
  at: number
}
export type Findings = {
  suggestions: Omit<Suggestion, 'id' | 'proofId' | 'chapterId' | 'decided'>[]
  comments: FoundComment[]
  /** Sent, but not in the file that came back. */
  missing: string[]
  /** Things a suggestion cannot say. */
  notes: string[]
}

const plain = (runs: Run[]) => runs.map((r) => r.text).join('')
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

type Part = { from: number; to: number; heading: string | null }
/** Which paragraphs of the file belong to which chapter. Without a guess: what fits nowhere stays with the chapter before it. */
function parts(sent: { heading: string; flat: Flat }[], paragraphs: Returned['paragraphs']): (Part | null)[] {
  const heads = paragraphs.flatMap((p, i) => (p.chapter ? [i] : []))
  const cut = (starts: number[]) =>
    starts.map((s, i) => ({ from: s + 1, to: starts[i + 1] ?? paragraphs.length, heading: paragraphs[s].text }))
  if (heads.length === sent.length && heads.every((h, i) => same(paragraphs[h].text, sent[i].heading))) return cut(heads)

  // Otherwise by their paragraphs: how much of each chapter is in each part?
  const lines = sent.map((s) => new Set(s.flat.blocks.map((b) => b.text).filter((t) => t.length > 20)))
  const pieces: Part[] = cut(heads)
  if (heads[0] !== 0) pieces.unshift({ from: 0, to: heads[0] ?? paragraphs.length, heading: null })
  const score = (chapter: number, piece: Part) => {
    let hits = 0
    for (let i = piece.from; i < piece.to; i++) if (lines[chapter].has(paragraphs[i].text)) hits++
    return hits
  }
  const pairs = sent
    .flatMap((_s, c) =>
      pieces.map((piece, p) => ({ c, p, hits: score(c, piece), named: same(piece.heading ?? '', sent[c].heading) })),
    )
    .filter((x) => x.hits)
    .sort((x, y) => Number(y.named) - Number(x.named) || y.hits - x.hits || Math.abs(x.c - x.p) - Math.abs(y.c - y.p))
  const found: (Part | null)[] = sent.map(() => null)
  const owner = new Map<number, number>()
  for (const { c, p } of pairs)
    if (!found[c] && !owner.has(p)) {
      found[c] = { ...pieces[p] }
      owner.set(p, c)
    }
  // Its heading may be gone. Then it starts where its first known paragraph is.
  sent.forEach((_s, c) => {
    if (found[c]) return
    const host = found.findIndex((f) => f && score(c, f))
    if (host < 0) return
    const whole = found[host]!
    let at = whole.from
    while (!lines[c].has(paragraphs[at].text)) at++
    if (at === whole.from) return
    found[c] = { from: at, to: whole.to, heading: null }
    whole.to = at
  })
  // A new heading in the middle of a chapter: that is still the same chapter, with the heading as a paragraph.
  pieces.forEach((piece, p) => {
    if (owner.has(p) || piece.from === piece.to) return
    const before = found.find((f) => f && f.to === piece.from - (piece.heading === null ? 0 : 1))
    if (before) before.to = piece.to
  })
  return found
}

/** How much of what was sent is in this file, from 0 to 1. Tells which sending a file belongs to when it does not say so itself. */
export function likeness(sent: Sent, returned: Returned, schema: Schema) {
  const lines = new Set(returned.paragraphs.map((p) => p.text).filter((t) => t.length > 20))
  const all = sent.chapters
    .flatMap((c) => flatten(schema.nodeFromJSON(c.content)).blocks.map((b) => b.text))
    .filter((t) => t.length > 20)
  return all.length ? all.filter((t) => lines.has(t)).length / Math.min(all.length, lines.size || 1) : 0
}

export function findSuggestions(sent: Sent, returned: Returned, schema: Schema, now: number): Findings {
  const result: Findings = { suggestions: [], comments: [], missing: [], notes: [] }
  const chapters = sent.chapters.map((c) => ({ ...c, flat: flatten(schema.nodeFromJSON(c.content)) }))
  const starts = [0]
  for (const p of returned.paragraphs) starts.push(starts.at(-1)! + p.text.length + 1)
  const placed = new Set<unknown>()

  parts(chapters, returned.paragraphs).forEach((part, i) => {
    const { id, heading, flat } = chapters[i]
    if (!part) return result.missing.push(id)
    if (part.heading !== null && !same(part.heading, heading))
      result.notes.push(`The heading “${heading}” was changed to “${part.heading}”. You can change it in Braid yourself.`)
    const lines = returned.paragraphs.slice(part.from, part.to)
    while (lines.length > flat.blocks.length && !lines.at(-1)!.text.trim()) lines.pop() // Google Docs likes to add one
    const final = lay(lines.map((p) => ({ id: null, text: p.text, runs: p.runs, pos: 0, kind: 'text' as const })))
    const base = starts[part.from]
    const changes = differences(flat.text, final.text, true)
    const own: Findings['suggestions'] = []

    const hand = (from: number, to: number): Trace | undefined =>
      returned.traces.find(
        (t) => t.from <= base + to && t.to >= base + from && (t.from < base + to || t.to > base + from || from === to),
      )
    const suggest = (
      c: { from: number; to: number },
      by: Trace | undefined,
      rest: { runs: Run[] | null; was?: string; look?: string },
    ) =>
      own.push({
        sentAs: id,
        block: blockAt(flat, c.from).id,
        from: c.from,
        to: c.to,
        old: flat.text.slice(c.from, c.to),
        was: '',
        look: '',
        ...rest,
        author: by?.who || returned.author,
        at: by?.when ?? now,
      })
    for (const c of changes) suggest(c, hand(c.at, c.until), { runs: runsBetween(final, c.at, c.until) })
    for (const c of looksChanged(flat, final, changes)) suggest(c, hand(c.at, c.until), { runs: null, was: c.was, look: c.look })

    result.suggestions.push(...own.sort((a, b) => a.from - b.from))

    // Comments: from a place in the file back to one in the text that was sent
    const back = (at: number, end: boolean) => {
      let shift = 0
      for (const c of changes) {
        if (c.at > at || (c.at === at && end)) break
        if (at <= c.until) return end ? c.to : c.from
        shift = c.to - c.until
      }
      return at + shift
    }
    for (const c of returned.comments) {
      const inside = c.from >= base && c.from <= base + final.text.length
      if (!inside || placed.has(c)) continue
      placed.add(c)
      // On words that were deleted: then there is nothing left between its start and end
      const deleted = c.from === c.to && changes.find((x) => x.at === x.until && x.at === c.from - base)
      const from = deleted ? deleted.from : back(c.from - base, false)
      const to = deleted ? deleted.to : Math.max(from, back(Math.min(c.to - base, final.text.length), true))
      result.comments.push({
        sentAs: id,
        from,
        to,
        block: blockAt(flat, from).id,
        author: c.author || returned.author,
        body: c.body,
        at: c.at ?? now,
      })
    }
  })
  // A comment on a heading, or on something that is not there, is still worth reading
  const first = chapters.find((c) => !result.missing.includes(c.id))
  for (const c of returned.comments)
    if (!placed.has(c) && first) {
      let i = 0
      while (starts[i + 1] <= c.from) i++
      const next =
        chapters.find((x) => same(x.heading, returned.paragraphs[i]?.text ?? '') && !result.missing.includes(x.id)) ?? first
      result.comments.push({
        sentAs: next.id,
        from: 0,
        to: 0,
        block: next.flat.blocks[0]?.id ?? null,
        author: c.author || returned.author,
        body: c.body,
        at: c.at ?? now,
      })
    }
  if (returned.footnotes) result.notes.push('The file has footnotes, which Braid cannot show. Look at them in Word.')
  return result
}

/** The words that stayed, but became bold, italic, underlined or struck out, or no longer are. */
function looksChanged(old: Flat, now: Flat, changes: Change[]) {
  const spread = (flat: Flat) => {
    const all: string[] = []
    for (const b of flat.blocks) {
      for (const r of b.runs) for (let i = 0; i < r.text.length; i++) all.push(r.marks)
      all.push('')
    }
    return all
  }
  const a = spread(old),
    b = spread(now)
  const found: (Change & { was: string; look: string })[] = []
  const walk = (from: number, to: number, at: number) => {
    let open: (typeof found)[number] | null = null
    for (let i = from; i < to; i++) {
      const j = at + i - from
      if (old.text[i] === '\n') open = null
      if (!old.text[i].trim()) continue // nobody sees that a space is italic
      if (a[i] === b[j] || blockAt(old, i).kind !== 'text') {
        open = null
        continue
      }
      if (open && open.was === a[i] && open.look === b[j]) {
        open.to = i + 1
        open.until = j + 1
      } else found.push((open = { from: i, to: i + 1, at: j, until: j + 1, was: a[i], look: b[j] }))
    }
  }
  let from = 0,
    at = 0
  for (const c of changes) {
    walk(from, c.from, at)
    from = c.to
    at = c.until
  }
  walk(from, old.text.length, at)
  return found
}

/** Marks the words a comment is about. When those are gone, or it was about none, the word beside that place. */
export function markComment(tr: Transform, sent: Flat, comment: FoundComment, id: string) {
  const now = flatten(tr.doc)
  const place = follow(differences(sent.text, now.text, false))
  let from = Math.min(place(comment.from, false), now.text.length),
    to = Math.min(Math.max(from, place(comment.to, true)), now.text.length)
  if (!now.text.slice(from, to).trim()) {
    const letter = (i: number) => /[\p{L}\p{N}]/u.test(now.text[i] ?? '')
    while (from < now.text.length && !letter(from)) from++
    while (from > 0 && !letter(from)) from--
    to = from
    while (letter(from - 1)) from--
    while (letter(to)) to++
  }
  const type = tr.doc.type.schema.marks.comment
  let marked = false
  for (const b of now.blocks) {
    const start = Math.max(from, b.from),
      end = Math.min(to, b.from + b.text.length)
    if (start >= end || b.kind === 'rule') continue
    tr.addMark(b.pos + start - b.from, b.pos + end - b.from, type.create({ id }))
    marked = true
  }
  return marked
}

// -- where a suggestion is in the chapter of now ------------------------------
export type Placed = {
  suggestion: Suggestion
  /** open: it fits. done: the chapter already says this. lost: you changed these words yourself. */
  state: 'open' | 'done' | 'lost'
  /** Where it is, or for `lost` about where, in the chapter as one long string. */
  from: number
  to: number
}

/** Where places in the old text are in the new one. */
function follow(changes: Change[]) {
  return (at: number, end: boolean) => {
    let shift = 0
    for (const c of changes) {
      if (c.from > at || (end && c.from === at)) break
      if (at < c.to) return end ? c.until : c.at
      shift = c.until - c.to
    }
    return at + shift
  }
}

/**
 * Accepted suggestions are first put into the text that was sent. So what is left to compare is only
 * what you wrote yourself, which keeps repeated words from being mistaken for each other.
 */
export function locate(sent: Flat, now: Flat, suggestions: Suggestion[]): Placed[] {
  const accepted: Suggestion[] = []
  for (const s of suggestions.filter((s) => s.decided === 'accepted' && s.runs).sort((a, b) => a.from - b.from || a.to - b.to))
    if (!accepted.length || accepted.at(-1)!.to <= s.from) accepted.push(s)
  const base = withThese(sent.text, accepted)
  const changes = differences(base.text, now.text, false)
  return suggestions.map((suggestion) => {
    const others = accepted.filter((s) => s !== suggestion)
    if (others.length === accepted.length) return find(suggestion, base, changes, now, others)
    // This one was accepted. If it is no longer there, it may have been undone: then it is open again.
    const from = base.move(suggestion.from, true),
      to = base.move(suggestion.to, false)
    // Only a change close by can have undone it. The paragraphs beside count, as it may be a paragraph itself.
    const start = base.text.lastIndexOf('\n', base.text.lastIndexOf('\n', from - 1) - 1),
      end = base.text.indexOf('\n', base.text.indexOf('\n', to) + 1)
    const touched = changes.some((c) => c.to >= start && (end < to || c.from <= end))
    const place = follow(changes)
    const done: Placed = {
      suggestion,
      state: 'done',
      from: place(from, false),
      to: Math.max(place(from, false), place(to, true)),
    }
    if (!touched) return done
    const without = withThese(sent.text, others)
    const instead = differences(without.text, now.text, false)
    // An undo is a difference of just its size. Anything less is you, writing on.
    const size = amount(differences(base.text, without.text, false))
    if (amount(changes) - amount(instead) < size) return done
    const found = find(suggestion, without, instead, now, others)
    return found.state === 'open' ? found : done
  })
}

const amount = (changes: Change[]) => changes.reduce((n, c) => n + c.to - c.from + c.until - c.at, 0)

/** The text that was sent with these in it, and where its places have gone. */
function withThese(text: string, accepted: Suggestion[]) {
  let result = '',
    at = 0
  for (const s of accepted) {
    result += text.slice(at, s.from) + plain(s.runs!)
    at = s.to
  }
  const move = (place: number, before: boolean) => {
    let shift = 0
    for (const s of accepted) {
      if (s.from > place || (s.from === place && before) || s.to > place) break
      shift += plain(s.runs!).length - (s.to - s.from)
    }
    return place + shift
  }
  return { text: result + text.slice(at), move }
}

function find(
  suggestion: Suggestion,
  base: ReturnType<typeof withThese>,
  changes: Change[],
  now: Flat,
  accepted: Suggestion[],
): Placed {
  const { runs } = suggestion
  const empty = suggestion.from === suggestion.to
  // Beside an accepted one, this stays on its own side of it
  const after = accepted.some((s) => s.to === suggestion.from)
  const from = base.move(suggestion.from, !after),
    to = empty ? from : base.move(suggestion.to, true)
  const place = follow(changes)
  const spot = { from: place(from, false), to: Math.max(place(from, false), place(to, !empty)) }
  const clash = accepted.some((s) => s.from < suggestion.to && s.to > suggestion.from)
  if (clash) return { suggestion, state: 'lost', ...spot }
  const near = changes.filter((c) => {
    if (c.from !== c.to) return c.from < to && c.to > from
    return empty ? c.from === from : c.from > from && c.from < to
  })
  if (!near.length) {
    if (runs) return { suggestion, state: 'open', ...spot }
    const looks = runsBetween(now, spot.from, spot.to).filter((r) => r.text.trim())
    if (looks.every((r) => r.marks === suggestion.look)) return { suggestion, state: 'done', ...spot }
    return { suggestion, state: looks.every((r) => r.marks === suggestion.was) ? 'open' : 'lost', ...spot }
  }
  const done = runs && says(base.text, now.text, { from, to }, plain(runs), near)
  return { suggestion, state: done ? 'done' : 'lost', ...spot }
}
/** Whether the text around there already is what was suggested. */
function says(sent: string, now: string, { from, to }: { from: number; to: number }, text: string, near: Change[]) {
  const start = Math.min(from, near[0].from),
    end = Math.max(to, near.at(-1)!.to)
  const at = near[0].at - (near[0].from - start),
    until = near.at(-1)!.until + (end - near.at(-1)!.to)
  return sent.slice(start, from) + text + sent.slice(to, end) === now.slice(at, until)
}

// -- accepting ----------------------------------------------------------------
/** Puts one suggestion into the text. `now` is the text before this transform. False when that is not possible. */
export function accept(tr: Transform, now: Flat, { suggestion, from, to }: Placed): boolean {
  const { schema } = tr.doc.type
  const first = blockAt(now, from),
    last = blockAt(now, to)
  const start = first.pos + from - first.from,
    end = last.pos + to - last.from

  if (!suggestion.runs) {
    for (const [name, letter] of MARKS) {
      const mark = schema.marks[name]
      if (suggestion.look.includes(letter) && !suggestion.was.includes(letter)) tr.addMark(start, end, mark.create())
      if (!suggestion.look.includes(letter) && suggestion.was.includes(letter)) tr.removeMark(start, end, mark)
    }
    return true
  }

  const text = plain(suggestion.runs)
  const lines = [[]] as Run[][]
  for (const run of suggestion.runs)
    run.text.split('\n').forEach((piece, i) => {
      if (i) lines.push([])
      if (piece) lines.at(-1)!.push({ ...run, text: piece })
    })
  // A comment on these words goes on being about the new ones
  const kept = (tr.doc.nodeAt(start)?.marks ?? []).filter(
    (m) =>
      m.type.name === 'comment' &&
      (from < to ||
        tr.doc
          .resolve(start)
          .marks()
          .some((other) => other.eq(m))),
  )
  const inline = (line: Run[]) =>
    line.flatMap((run) => {
      const marks = [
        ...MARKS.filter(([, letter]) => run.marks.includes(letter)).map(([name]) => schema.marks[name].create()),
        ...kept,
      ]
      return run.text
        .split(BREAK)
        .flatMap((piece, i) => [...(i ? [schema.nodes.hardBreak.create()] : []), ...(piece ? [schema.text(piece, marks)] : [])])
    })
  const paragraph = (line: Run[], like: Node | null = null) =>
    (like?.type ?? schema.nodes.paragraph).create(like ? { ...like.attrs, id: null } : null, inline(line))
  const edge = (b: Block) => (b.kind === 'rule' ? b.pos : b.pos - 1)
  const size = (b: Block) => (b.kind === 'rule' ? 1 : tr.doc.nodeAt(b.pos - 1)!.nodeSize)
  const between = (from: number, to: number) => now.blocks.filter((b) => b.from >= from && b.from <= to)
  const remove = (blocks: Block[]) => {
    for (const b of blocks.reverse()) tr.deleteRange(edge(b), edge(b) + size(b)) // with the list or quote around it, if nothing else is in there
  }

  const whole = from === first.from && to === last.from
  if (whole && (text ? text.endsWith('\n') : first !== last)) {
    // Whole paragraphs, before `last`
    tr.insert(
      edge(last),
      lines.slice(0, -1).map((line) => paragraph(line)),
    )
    remove(between(from, to - 1))
    return true
  }
  const ends = from === first.from + first.text.length && to === last.from + last.text.length
  if (ends && (text ? text.startsWith('\n') : first !== last)) {
    // Whole paragraphs, after `first`
    remove(between(from, to).filter((b) => b !== first))
    tr.insert(
      edge(first) + size(first),
      lines.slice(1).map((line) => paragraph(line)),
    )
    return true
  }
  if (first.kind === 'rule' || last.kind === 'rule') return false
  if (lines.length === 1) {
    if (start < end) tr.delete(start, end)
    tr.insert(start, inline(lines[0]))
  } else {
    const like = tr.doc.resolve(start).parent
    tr.replace(start, end, new Slice(Fragment.from(lines.map((line) => paragraph(line, like))), 1, 1))
  }
  return true
}

/** Puts several in, and makes sure that nothing else changed. Answers with those that could not be. */
export function acceptAll(tr: Transform, placed: Placed[]): Placed[] {
  const now = flatten(tr.doc)
  const refused: Placed[] = []
  let expected = now.text
  let edge = Infinity,
    sameSpot = false
  // From the end to the start, so the places before stay right
  for (const p of [...placed].sort((a, b) => b.from - a.from || b.to - a.to)) {
    const again = p.from === p.to && p.to === edge && sameSpot // two different things to put in at one place
    if (p.to > edge || again || !accept(tr, now, p)) {
      refused.push(p)
      continue
    }
    edge = p.from
    sameSpot = p.from === p.to
    if (p.suggestion.runs) expected = expected.slice(0, p.from) + plain(p.suggestion.runs) + expected.slice(p.to)
  }
  tr.doc.check()
  if (flatten(tr.doc).text !== expected) throw new Error('The text would not come out right, so nothing was changed.')
  return refused
}
