// Cutting one chapter into several, and joining two. A text is a list of blocks
// (paragraphs, headings, lists), so a cut is simply a place in that list.
import type { JSONContent } from '@tiptap/core'

/** `line` is the line in the text that announced this piece, if there was one. */
export type Piece = { title: string; line?: string; content: JSONContent }

const NUMBER = String.raw`(?:\d+|[ivxlc]+|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)`
// The whole line has to fit: "Chapter 4", "Chapter Four:", "Kapitel 4 – The inn". A sentence such
// as "Part of him wanted to leave" or "Chapter one of her life was over" does not.
const ALONE = new RegExp(
  String.raw`^(?:(?:chapter|kapitel|part|del|teil)\s+${NUMBER}|prolog(?:ue)?|epilog(?:ue)?)(?:\s*[.:–—-]?|\s*[.:–—-]\s+\S.*)$`,
  'i',
)
const TITLED = /^(?:chapter|kapitel)\s+\d+\s+\p{Lu}[^.!?…]*$/iu // "Chapter 4 The Inn"
const startsHigh = /^\S+\s+\d+\s+\p{Lu}/u
export function isChapterLine(text: string) {
  const line = text.trim()
  // "Part one. He left." is a sentence of the story, not the name of a chapter.
  if (/^\S+\s+\S+?\.\s+\S.*[.!?…]["'”’»]?$/.test(line)) return false
  return line.length < 80 && (ALONE.test(line) || (TITLED.test(line) && startsHigh.test(line)))
}

// -- lines that say less: "7", "7.", "VII", or only "Chapter" --
const ROMAN = /^(?=[CLXVI])C{0,3}(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/
const isWordAlone = (line: string) => /^(?:chapter|kapitel)\s*[.:–—-]?$/i.test(line)

/** The number in a line that holds nothing else, except perhaps a dot. */
function numberIn(line: string): { value: number; kind: 'digits' | 'roman' } | null {
  const text = line.trim().replace(/\s*\.$/, '')
  if (/^\d{1,4}$/.test(text)) return { value: Number(text), kind: 'digits' }
  if (!ROMAN.test(text)) return null
  const worth = [...text].map((c) => ({ I: 1, V: 5, X: 10, L: 50, C: 100 })[c]!)
  return { value: worth.reduce((sum, w, i) => sum + (w < (worth[i + 1] ?? 0) ? -w : w), 0), kind: 'roman' }
}

type Numbered = { at: number; value: number }
/** The longest row of numbers that goes up, so that a number in the story does not count. It may start again at 1, in a new part. */
function series(numbers: Numbered[], jump: number, strict: boolean): Numbered[] {
  const best = numbers.map((n) => ({ row: [n], leaps: 0 }))
  let longest = { row: [] as Numbered[], leaps: 0 }
  numbers.forEach((n, i) => {
    if (strict && n.value !== 1) best[i] = { row: [], leaps: 0 }
    for (let k = 0; k < i; k++) {
      const { row, leaps } = best[k],
        up = n.value - numbers[k].value
      const again = n.value === 1 && row.length > 1 && numbers.slice(i + 1).some((next) => next.value === 2)
      if (!row.length || !(again || (up > 0 && up <= (strict ? 1 : jump)))) continue
      const longer = { row: [...row, n], leaps: leaps + (again ? 0 : up) }
      if (longer.row.length > best[i].row.length || (longer.row.length === best[i].row.length && longer.leaps < best[i].leaps))
        best[i] = longer
    }
    if (best[i].row.length > longest.row.length) longest = best[i]
  })
  const { row } = longest
  if (row.at(-1)?.value === 1) row.pop()
  return row.length > 1 ? row : []
}

/**
 * Which of these lines start a chapter. Null stands for what cannot be one, such as a list.
 * `sure` is cut unless you say no, `maybe` only if you say so: numbers that are not part of a series,
 * or that look like the number of a page.
 */
export function findChapters(lines: (string | null)[]): { sure: number[]; maybe: number[] } {
  const text = lines.map((l) => l?.trim() ?? null)
  const found = new Set(text.flatMap((l, i) => (l && (isChapterLine(l) || isWordAlone(l)) ? [i] : [])))
  // In a book with "Chapter 1", numbers alone are scenes.
  const named = [...found].filter((i) => /^(?:chapter|kapitel)\s+\S/i.test(text[i]!)).length > 1
  const next = (i: number) => text.findIndex((l, k) => k > i && l !== '')
  const numbers = text.flatMap((l, i) => {
    const number = l ? numberIn(l) : null
    if (!number) return []
    const after = next(i)
    let above = i - 1
    while (text[above] === '') above--
    if (above >= 0 && text[above] && isWordAlone(text[above]!)) return [] // "Chapter" with its number below, see `announced`
    // A page can end in the middle of a sentence. A chapter does not.
    const page =
      (above >= 0 && !!text[above] && !found.has(above) && /[\p{L}\p{N},;]$/u.test(text[above]!) && text[above]!.length > 40) ||
      /^\p{Ll}/u.test(text[after] ?? '')
    // Numbers right below each other are a list or a countdown.
    const list = !!text[after] && !!numberIn(text[after]!)
    return [{ at: i, ...number, page, list }]
  })
  for (const [kind, jump] of [
    ['digits', 20],
    ['roman', 3],
  ] as const) {
    const all = named ? [] : numbers.filter((n) => n.kind === kind && !n.list && n.value > 0 && n.value < 1000)
    const pages = all.filter((n) => n.page)
    const numbered = pages.length > 1 && pages.length > all.length / 10
    for (const n of series(numbered ? all.filter((n) => !n.page) : all, jump, numbered)) found.add(n.at)
  }
  return {
    sure: [...found].sort((a, b) => a - b),
    maybe: numbers.map((n) => n.at).filter((at) => !found.has(at)),
  }
}

/** What announces the chapter at the start of these lines, and how many of them it takes: "Chapter" and "7" can be two. */
export function announced(lines: (string | null)[]): { line: string; count: number } {
  const line = (lines[0] ?? '').trim().replace(/\s+/g, ' ')
  const below = lines.findIndex((l, i) => i > 0 && l !== null && l.trim() !== '')
  if (isWordAlone(line) && below > 0 && lines.slice(1, below).every((l) => l !== null) && numberIn(lines[below]!.trim()))
    return { line: `${line} ${lines[below]!.trim()}`, count: below + 1 }
  return { line, count: 1 }
}

/** A title without what the numbering already says: "Chapter 4: The inn" is "The inn", "Chapter 4" and the character's own name are nothing. */
export function noteFrom(title: string, character: string) {
  const line = title.trim()
  if (line.toLowerCase() === character.trim().toLowerCase()) return ''
  if (isWordAlone(line) || numberIn(line)) return ''
  if (!isChapterLine(line) || /^(?:prolog|epilog)/i.test(line)) return line
  return line.replace(/^\S+\s+/, '').replace(new RegExp(`^${NUMBER}(?![\\p{L}\\p{N}])\\s*[.:–—-]?\\s*`, 'iu'), '')
}

export const textOf = (node: JSONContent): string =>
  node.text ?? (node.type === 'hardBreak' ? ' ' : (node.content ?? []).map(textOf).join(''))
const has = (node: JSONContent, mark: string): boolean =>
  !!node.marks?.some((m) => m.type === mark) || !!node.content?.some((n) => has(n, mark))
const isEmpty = (node: JSONContent) => node.type === 'paragraph' && !textOf(node).trim()

/** Where in this text a chapter seems to start. */
export const chapterLines = (doc: JSONContent) => findChapters(linesOf(doc.content ?? [])).sure
/** Those, and the numbers that only might be one. */
export const allChapterLines = (doc: JSONContent) => {
  const { sure, maybe } = findChapters(linesOf(doc.content ?? []))
  return { places: [...sure, ...maybe].sort((a, b) => a - b), maybe }
}
const linesOf = (blocks: JSONContent[]) =>
  blocks.map((block) => (['paragraph', 'heading'].includes(block.type!) ? textOf(block) : null))

/** Cuts before each of these blocks. A line like "Chapter 4" becomes the title of what follows it. */
export function cut(doc: JSONContent, places: number[], title: string, character?: string): Piece[] {
  const blocks = doc.content ?? []
  const lines = new Set(allChapterLines(doc).places)
  const starts = [0, ...places.filter((p) => p > 0)]
  return starts.flatMap((start, i) => {
    let part = blocks.slice(start, starts[i + 1])
    let name = i ? '' : title
    let line: string | undefined
    if ((i || places.includes(0)) && (lines.has(start) || isChapterLine(textOf(part[0])))) {
      const first = announced(linesOf(part))
      line = first.line
      name = character ? noteFrom(line, character) : line
      // A comment needs its words, so then the line stays.
      if (!part.slice(0, first.count).some((b) => has(b, 'comment'))) part = part.slice(first.count)
    }
    while (part.length && isEmpty(part[0])) part = part.slice(1)
    while (part.length && isEmpty(part.at(-1)!)) part = part.slice(0, -1)
    if (!part.length) part = [{ type: 'paragraph', attrs: { id: crypto.randomUUID() } }]
    return [{ title: name, line, content: { type: 'doc', content: part } }]
  })
}

/** The second text after the first. Its title becomes a line, so no words are lost. */
export function join(first: JSONContent, second: JSONContent, title: string): JSONContent {
  const line: JSONContent[] = title.trim()
    ? [{ type: 'paragraph', attrs: { id: crypto.randomUUID() }, content: [{ type: 'text', text: title.trim() }] }]
    : []
  const all = [...(first.content ?? []), ...line, ...(second.content ?? [])]
  const seen = new Set<string>()
  const fresh = (node: JSONContent): JSONContent => {
    const id = node.attrs?.id
    const attrs = id && seen.has(id) ? { ...node.attrs, id: crypto.randomUUID() } : node.attrs
    if (id) seen.add(id)
    return { ...node, ...(attrs ? { attrs } : {}), ...(node.content ? { content: node.content.map(fresh) } : {}) }
  }
  return { type: 'doc', content: all.map(fresh) }
}
