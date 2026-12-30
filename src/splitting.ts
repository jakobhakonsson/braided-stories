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

/** A title without what the numbering already says: "Chapter 4: The inn" is "The inn", "Chapter 4" and the character's own name are nothing. */
export function noteFrom(title: string, character: string) {
  const line = title.trim()
  if (line.toLowerCase() === character.trim().toLowerCase()) return ''
  if (!isChapterLine(line) || /^(?:prolog|epilog)/i.test(line)) return line
  return line.replace(/^\S+\s+/, '').replace(new RegExp(`^${NUMBER}(?![\\p{L}\\p{N}])\\s*[.:–—-]?\\s*`, 'iu'), '')
}

export const textOf = (node: JSONContent): string =>
  node.text ?? (node.type === 'hardBreak' ? ' ' : (node.content ?? []).map(textOf).join(''))
const has = (node: JSONContent, mark: string): boolean =>
  !!node.marks?.some((m) => m.type === mark) || !!node.content?.some((n) => has(n, mark))
const isEmpty = (node: JSONContent) => node.type === 'paragraph' && !textOf(node).trim()

/** Where in this text a chapter seems to start. */
export const chapterLines = (doc: JSONContent) =>
  (doc.content ?? []).flatMap((block, i) =>
    ['paragraph', 'heading'].includes(block.type!) && isChapterLine(textOf(block)) ? [i] : [],
  )

/** Cuts before each of these blocks. A line like "Chapter 4" becomes the title of what follows it. */
export function cut(doc: JSONContent, places: number[], title: string, character?: string): Piece[] {
  const blocks = doc.content ?? []
  const starts = [0, ...places.filter((p) => p > 0)]
  return starts.flatMap((start, i) => {
    let part = blocks.slice(start, starts[i + 1])
    let name = i ? '' : title
    let line: string | undefined
    if ((i || places.includes(0)) && isChapterLine(textOf(part[0]))) {
      line = textOf(part[0]).trim().replace(/\s+/g, ' ')
      name = character ? noteFrom(line, character) : line
      if (!has(part[0], 'comment')) part = part.slice(1) // a comment needs its words, so then the line stays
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
