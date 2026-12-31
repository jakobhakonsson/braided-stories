// Find and replace: what matches, and what comes in its place. It works paragraph by paragraph, on the
// chapter as the editor knows it, so that looks (bold, italic) and comments stay with the words around.
//
// Your own regular expressions run in a worker (searching.worker.ts), because a clumsy one can take
// hours. There it cannot freeze Braid, and is stopped after a few seconds.
import type { Mark, Node } from '@tiptap/pm/model'
import type { Transform } from '@tiptap/pm/transform'

export type Options = {
  text: string
  /** "Anna" is not "anna". */
  matchCase: boolean
  /** "her" is not in "there". */
  whole: boolean
  /** ä is the same as a, é the same as e. */
  ignoreAccents: boolean
  regex: boolean
}
export const PLAIN = { matchCase: false, whole: false, ignoreAccents: false, regex: false }

/** A place in the text of one paragraph. `groups`: what the ( ) of a regular expression found. */
export type Hit = { from: number; to: number; groups?: (string | undefined)[] }
type Search = { pattern: RegExp; options: Options; known: Map<string, Hit[]> }

/** Letters that Unicode does not see as a letter with an accent, though they look like one. */
const LOOKS_LIKE: Record<string, string> = { ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i' }
/** The text without accents, and for every character of it where that was in the text. */
export function withoutAccents(text: string) {
  let plain = ''
  const at: number[] = []
  let i = 0
  for (const char of text) {
    const bare = LOOKS_LIKE[char] ?? char.normalize('NFD').replace(/\p{M}/gu, '')
    for (let k = 0; k < bare.length; k++) at.push(i)
    plain += bare
    i += char.length
  }
  at.push(text.length)
  return { plain, at }
}

/** Throws when a regular expression is not one. */
export function compile(options: Options): Search | null {
  if (!options.text) return null
  const wanted = options.ignoreAccents ? withoutAccents(options.text).plain : options.text
  if (!wanted) return null
  let source = options.regex
    ? wanted
    : wanted
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/['‘’]/g, "['‘’]")
        .replace(/["“”]/g, '["“”]')
  if (options.regex) new RegExp(source, 'u') // by itself first, or a stray ")" could hide in what is added below
  if (options.whole) source = `(?<![\\p{L}\\p{N}\\p{M}_])(?:${source})(?![\\p{L}\\p{N}\\p{M}_])`
  return { pattern: new RegExp(source, options.matchCase ? 'gu' : 'giu'), options, known: new Map() }
}

/** All places where it matches. Also what the worker runs. */
export function matchAll(pattern: RegExp, text: string, groups: boolean): Hit[] {
  const hits: Hit[] = []
  for (const m of text.matchAll(pattern))
    if (m[0]) hits.push({ from: m.index, to: m.index + m[0].length, ...(groups && { groups: [...m] }) })
  return hits
}
const read = (search: Search, text: string) => (search.options.ignoreAccents ? withoutAccents(text).plain : text)
/** Back from the text without accents to the real one. */
function original(search: Search, text: string, hits: Hit[]) {
  if (!search.options.ignoreAccents) return hits
  const { at } = withoutAccents(text)
  return hits.map((h) => ({ ...h, from: at[h.from], to: at[h.to] }))
}

/** What the editor's text says to a search: a line break inside a paragraph is \n. */
export const textOf = (block: Node) =>
  block.textBetween(0, block.content.size, undefined, (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : '\ufffc'))
export function paragraphs(doc: Node) {
  const found: { text: string; pos: number }[] = []
  doc.descendants((node, pos) => {
    if (node.isTextblock) found.push({ text: textOf(node), pos: pos + 1 })
  })
  return found
}

let worker: Worker | null = null
let asked = 0
const PATIENCE = 4000
/** Lets the worker look at these texts. Throws when it takes too long. */
function ask(search: Search, texts: string[]): Promise<Hit[][]> {
  worker ??= new Worker(new URL('./searching.worker.ts', import.meta.url))
  const mine = worker,
    id = ++asked
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      mine.removeEventListener('message', answer)
      mine.removeEventListener('error', broken)
    }
    const stop = (why: string) => {
      done()
      mine.terminate()
      if (worker === mine) worker = null
      reject(new Error(why))
    }
    const answer = (e: MessageEvent) => {
      if (e.data.id !== id) return
      done()
      resolve(e.data.hits)
    }
    const broken = () => stop('The search stopped working')
    const timer = setTimeout(() => stop('This takes too long'), PATIENCE)
    mine.addEventListener('message', answer)
    mine.addEventListener('error', broken)
    mine.postMessage({ id, source: search.pattern.source, flags: search.pattern.flags, texts })
  })
}

/** Looks at these texts beforehand, where that has to happen in the worker. After it, `hitsIn` knows them. */
export async function prepare(search: Search, texts: string[]) {
  if (!search.options.regex) return
  const fresh = [...new Set(texts)].filter((t) => t && !search.known.has(t))
  if (!fresh.length) return
  const hits = await ask(
    search,
    fresh.map((t) => read(search, t)),
  )
  fresh.forEach((t, i) => search.known.set(t, original(search, t, hits[i])))
}
/** Where it is in the text of a paragraph. For a regular expression: as far as that is known already. */
export function hitsIn(search: Search, text: string): Hit[] {
  if (search.options.regex) return search.known.get(text) ?? []
  return original(search, text, matchAll(search.pattern, read(search, text), false))
}

export type Match = Hit & { text: string }
/** Every match in a chapter, as places in the document. */
export const matchesIn = (search: Search, doc: Node): Match[] =>
  paragraphs(doc).flatMap(({ text, pos }) =>
    hitsIn(search, text).map((h) => ({ ...h, from: pos + h.from, to: pos + h.to, text: text.slice(h.from, h.to) })),
  )
export type { Search }

/** What comes in the place of a match. In a regular expression $1 is what the first ( ) found, and $& all of it. */
export function replacementFor(options: Options, hit: Match, by: string) {
  if (!options.regex) return by
  return by.replace(/\\([nt\\])|\$(?:([$&])|([1-9]\d?))/g, (all, escape, sign, number) => {
    if (escape) return { n: '\n', t: '\t', '\\': '\\' }[escape as 'n' | 't' | '\\']
    if (sign) return sign === '$' ? '$' : hit.text
    const n = Number(number)
    return n < (hit.groups?.length ?? 0) ? (hit.groups![n] ?? '') : all
  })
}

/**
 * Puts the new words in. Only what really differs is touched: in "colour" to "color" that is one letter.
 * New words look like the first one they replace, and keep the comments of all.
 */
export function replaceMatches(tr: Transform, options: Options, matches: Match[], by: string) {
  for (const hit of [...matches].reverse()) {
    const now = replacementFor(options, hit, by)
    const was = hit.text
    if (now === was) continue
    let start = 0
    while (start < was.length && start < now.length && was[start] === now[start]) start++
    if (/[\ud800-\udbff]/.test(was[start - 1] ?? '')) start-- // never through the middle of an emoji
    let end = 0
    while (end < was.length - start && end < now.length - start && was.at(-1 - end) === now.at(-1 - end)) end++
    if (/[\udc00-\udfff]/.test(was[was.length - end] ?? '')) end--
    const from = hit.from + start,
      to = hit.to - end
    const comments: Mark[] = []
    tr.doc.nodesBetween(hit.from, hit.to, (node) => {
      if (node.isText) comments.push(...node.marks.filter((m) => m.type.name === 'comment'))
    })
    let marks = (from < to ? tr.doc.nodeAt(from) : tr.doc.nodeAt(Math.max(hit.from, from - 1)))?.marks ?? []
    if (from < to) for (const m of comments) marks = m.addToSet(marks)
    const { schema } = tr.doc.type
    const words = now.slice(start, now.length - end)
    const nodes = words
      .split('\n')
      .flatMap((line, i) => [...(i ? [schema.nodes.hardBreak.create()] : []), ...(line ? [schema.text(line, marks)] : [])])
    tr.replaceWith(from, to, nodes)
  }
}
