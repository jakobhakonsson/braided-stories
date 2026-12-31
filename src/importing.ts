// Turning a file into chapters: first into plain web-page elements, then cut into
// pieces, then each piece into the editor's own format.
import { DOMParser as EditorParser } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/core'
import { commentIds } from './comments'
import { schema } from './editing'
import { announced, findChapters } from './splitting'

/** `plain`: all words of the file, found in a second, simpler way, to check that nothing was left out. */
export type ImportFile = { name: string; notes?: boolean; /** comments that stay behind */ left?: number; plain?: string } & (
  | { kind: 'html'; html: string; comments?: string; /** has suggested changes in it */ tracked?: boolean }
  | { kind: 'odt'; content: string; styles: string }
  | { kind: 'text'; text: string }
  | { kind: 'error'; error: string }
)
export type Split = 'headings' | 'chapterLines' | 'pageBreaks' | 'none'
export type Draft = {
  /** which part of the document it starts at, or -1 for its beginning */ at: number
  title: string
  content: JSONContent
  words: number
  start: string
  comments: ImportedComment[]
  /** the title and all of the text, to compare with the file */ all: string
}
export type ImportedComment = { id: string; author: string; body: string; at?: number }

const PAGE = 'page' // class of the <hr> that marks a page break

export function toElements(file: ImportFile): HTMLElement {
  const box = document.implementation.createHTMLDocument('').body
  if (file.kind === 'html') {
    box.innerHTML = file.html
    cutAtPages(box)
    readComments(file.comments ?? '', box)
  }
  if (file.kind === 'odt') readOdt(file.content, file.styles, box)
  if (file.kind === 'text') readText(file.text, box)
  for (const p of box.querySelectorAll('p')) {
    if (['center', 'right', 'justify'].includes(p.className)) p.style.textAlign = p.className
    // A line of asterisks, or a lone #, is how manuscripts mark a break in time.
    if (/^\s*(?:\*\s*){3,}$|^\s*#\s*$/.test(p.textContent!)) p.replaceWith(box.ownerDocument.createElement('hr'))
  }
  return box
}

/**
 * Word allows a page break in the middle of a paragraph. Here a page break stands between
 * paragraphs, so the paragraph becomes two, both with their bold and italics.
 */
function cutAtPages(box: HTMLElement) {
  for (const mark of box.querySelectorAll('br.page')) {
    let top: Element = mark
    while (top.parentElement !== box) top = top.parentElement!
    const page = box.ownerDocument.createElement('hr')
    page.className = PAGE
    if (top === mark) {
      mark.replaceWith(page)
      continue
    }
    if (!/^(P|H\d|[OU]L)$/.test(top.nodeName)) {
      mark.remove()
      continue
    } // in a table: the words matter, the page does not
    const rest = box.ownerDocument.createRange()
    rest.setStartAfter(mark)
    rest.setEndAfter(top.lastChild!)
    const second = top.cloneNode(false) as Element
    second.append(rest.extractContents())
    mark.remove()
    top.after(page, second)
    for (const part of [top, second]) if (!part.textContent) part.remove()
  }
}

/** Words of the file that are in none of the chapters. That should never happen, so the import says so. */
export function missingWords(file: ImportFile, drafts: Draft[]): string | null {
  const source = file.kind === 'text' ? file.text : file.plain
  if (!source) return null
  const letters = (text: string) => text.match(/[\p{L}\p{N}]/gu) ?? []
  const count = new Map<string, number>()
  for (const l of letters(source)) count.set(l, (count.get(l) ?? 0) + 1)
  for (const l of letters(drafts.map((d) => d.all).join('\n'))) count.set(l, (count.get(l) ?? 0) - 1)
  if (![...count.values()].some((n) => n > 0)) return null
  const found = new Set(drafts.flatMap((d) => d.all.match(/[\p{L}\p{N}]+/gu) ?? []))
  const words = source.match(/[\p{L}\p{N}]+/gu) ?? [],
    at = words.findIndex((w) => !found.has(w))
  return at < 0 ? '' : words.slice(at, at + 6).join(' ')
}

// -- Word comments ----------------------------------------------------------------
const commentsOf = new WeakMap<HTMLElement, Map<string, ImportedComment>>()

/** Turns the markers left by electron/importing.js into highlighted text. */
function readComments(xml: string, box: HTMLElement) {
  const found = new Map<string, ImportedComment>() // Word's number -> our comment
  for (const c of xml ? new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('w:comment') : []) {
    const body = [...c.getElementsByTagName('w:p')]
      .map((p) => [...p.getElementsByTagName('w:t')].map((t) => t.textContent).join(''))
      .join('\n')
      .trim()
    const at = Date.parse(c.getAttribute('w:date') ?? '')
    if (body)
      found.set(c.getAttribute('w:id')!, {
        id: crypto.randomUUID(),
        author: c.getAttribute('w:author') ?? '',
        body,
        at: at || undefined,
      })
  }
  const open = new Set<string>()
  const walker = box.ownerDocument.createTreeWalker(box, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) texts.push(walker.currentNode as Text)
  for (const text of texts) {
    if (!open.size && !/[\uE000\uE002]/.test(text.data)) continue
    const out = box.ownerDocument.createDocumentFragment()
    for (const part of text.data.split(/([\uE000\uE002]\d+\uE001)/)) {
      const marker = /^([\uE000\uE002])(\d+)\uE001$/.exec(part)
      if (marker) {
        if (marker[1] === '\uE000') open.add(marker[2])
        else open.delete(marker[2])
        continue
      }
      if (!part) continue
      out.append(
        wrap(
          box.ownerDocument.createTextNode(part),
          [...open].flatMap((n) => found.get(n)?.id ?? []),
        ),
      )
    }
    text.replaceWith(out)
  }
  commentsOf.set(box, new Map([...found.values()].map((c) => [c.id, c])))
}
function wrap(node: Node, ids: string[]) {
  for (const id of ids) {
    const span = node.ownerDocument!.createElement('span')
    span.dataset.comment = id
    span.append(node)
    node = span
  }
  return node
}

function readText(text: string, box: HTMLElement) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  const blank = lines.filter((l) => !l.trim()).length
  // Two habits exist: an empty line between all paragraphs, or only at real breaks.
  const spaced = blank > lines.length * 0.35
  let gap = 0
  for (const line of lines) {
    if (!line.trim()) {
      gap++
      continue
    }
    if (box.childNodes.length) for (let i = spaced ? 1 : 0; i < gap; i++) box.append(box.ownerDocument.createElement('p'))
    gap = 0
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    const p = box.ownerDocument.createElement(heading ? `h${heading[1].length}` : 'p')
    p.textContent = heading ? heading[2] : line.trim()
    box.append(p)
  }
}

// -- OpenOffice / LibreOffice --------------------------------------------------
type Look = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  breakBefore?: boolean
  title?: boolean
  strike?: boolean
  align?: string
}

function readOdt(content: string, stylesXml: string, box: HTMLElement) {
  const xml = new DOMParser().parseFromString(content, 'application/xml')
  if (xml.querySelector('parsererror')) throw new Error('The document could not be read.')
  const doc = box.ownerDocument

  // Bold and italic are not written in the text but in named styles, which can build on each other.
  const raw = new Map<string, { look: Look; parent: string | null }>()
  const sources = [...(stylesXml ? [new DOMParser().parseFromString(stylesXml, 'application/xml')] : []), xml]
  for (const source of sources) {
    for (const style of source.getElementsByTagName('style:style') ?? []) {
      const look: Look = {}
      const t = style.getElementsByTagName('style:text-properties')[0]
      const p = style.getElementsByTagName('style:paragraph-properties')[0]
      const weight = t?.getAttribute('fo:font-weight')
      if (weight) look.bold = weight === 'bold' || Number(weight) >= 600
      const slant = t?.getAttribute('fo:font-style')
      if (slant) look.italic = slant !== 'normal'
      const line = t?.getAttribute('style:text-underline-style')
      if (line) look.underline = line !== 'none'
      const through = t?.getAttribute('style:text-line-through-style')
      if (through) look.strike = through !== 'none'
      const align = p?.getAttribute('fo:text-align')
      if (align) look.align = align === 'end' ? 'right' : align
      const breakBefore = p?.getAttribute('fo:break-before')
      if (breakBefore) look.breakBefore = breakBefore === 'page'
      const name = style.getAttribute('style:name')!
      if (name === 'Title') look.title = true
      raw.set(`${style.getAttribute('style:family')}/${name}`, { look, parent: style.getAttribute('style:parent-style-name') })
    }
  }
  const lookOf = (family: string, name: string | null, depth = 0): Look => {
    const style = name ? raw.get(`${family}/${name}`) : undefined
    return style && depth < 20 ? { ...lookOf(family, style.parent, depth + 1), ...style.look } : {}
  }

  const notes: Element[] = [],
    boxes: Element[] = [] // met inside a paragraph, and written after it
  const inline = (node: Element, into: Node, look: Look) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        let piece: Node = doc.createTextNode(child.nodeValue!.replace(/[ \t\r\n]+/g, ' '))
        for (const [on, tag] of [
          [look.strike, 's'],
          [look.underline, 'u'],
          [look.italic, 'em'],
          [look.bold, 'strong'],
        ] as const) {
          if (on) {
            const wrap = doc.createElement(tag)
            wrap.append(piece)
            piece = wrap
          }
        }
        into.appendChild(piece)
      } else if (child.nodeType === 1) {
        const e = child as Element
        if (e.nodeName === 'text:span') inline(e, into, { ...look, ...lookOf('text', e.getAttribute('text:style-name')) })
        else if (e.nodeName === 'text:s')
          into.appendChild(doc.createTextNode(' '.repeat(Math.min(100, Number(e.getAttribute('text:c')) || 1))))
        else if (e.nodeName === 'text:tab') into.appendChild(doc.createTextNode(' '))
        else if (e.nodeName === 'text:line-break') into.appendChild(doc.createElement('br'))
        else if (e.nodeName === 'text:note') {
          // the mark stays here, the note itself goes to the end, as with Word files
          const body = e.getElementsByTagName('text:note-body')[0]
          if (body) {
            notes.push(body)
            into.appendChild(doc.createTextNode(`[${notes.length}]`))
          }
        } else if (e.nodeName === 'draw:text-box') boxes.push(e)
        else if (!/^(office:annotation|svg:)/.test(e.nodeName)) inline(e, into, look)
      }
    }
  }
  const numbered = new Set<string>()
  for (const source of sources)
    for (const l of source.getElementsByTagName('text:list-style')) {
      if ([...l.children].find((c) => c.getAttribute('text:level') === '1')?.nodeName === 'text:list-level-style-number')
        numbered.add(l.getAttribute('style:name')!)
    }
  const blocks = (node: Element, box: Element, ordered = false) => {
    for (const e of node.children) {
      if (e.nodeName === 'text:h' || e.nodeName === 'text:p') {
        const look = lookOf('paragraph', e.getAttribute('text:style-name'))
        const level =
          e.nodeName === 'text:h' ? Math.min(3, Number(e.getAttribute('text:outline-level') ?? 1)) : look.title ? 1 : 0
        if (look.breakBefore) {
          const hr = doc.createElement('hr')
          hr.className = PAGE
          box.append(hr)
        }
        const out = doc.createElement(level ? `h${level}` : 'p')
        inline(e, out, level ? {} : look)
        if (['center', 'right', 'justify'].includes(look.align ?? '')) out.style.textAlign = look.align!
        box.append(out)
        for (const inside of boxes.splice(0)) blocks(inside, box)
      } else if (e.nodeName === 'text:list') {
        const name = e.getAttribute('text:style-name')
        const isOrdered = name ? numbered.has(name) : ordered // inner lists follow the outer one
        const tag = isOrdered ? 'ol' : 'ul'
        const last = box.lastElementChild
        const continues = e.getAttribute('text:continue-numbering') === 'true' && last?.localName === tag
        const list = continues ? last : doc.createElement(tag)
        for (const item of e.children) {
          const li = doc.createElement('li')
          blocks(item, li, isOrdered)
          if (li.childNodes.length) list.append(li)
        }
        // Some documents wrap headings in lists just to number them. Those are not lists.
        if (list.querySelector('h1,h2,h3')) box.append(...[...list.children].flatMap((li) => [...li.children]))
        else if (!continues) box.append(list)
      } else if (!/^(text:tracked-changes|text:sequence-decls|office:annotation)$/.test(e.nodeName)) blocks(e, box)
    }
  }
  const body = xml.getElementsByTagName('office:text')[0]
  if (!body) throw new Error('This is not a text document.')
  blocks(body, box)
  if (notes.length) {
    const list = doc.createElement('ol')
    for (const note of notes) {
      const li = doc.createElement('li')
      blocks(note, li)
      list.append(li)
    } // a note cannot hold a note
    box.append(list)
  }
}

// -- cutting it into chapters ----------------------------------------------------
const isPage = (e: Element) => e.nodeName === 'HR' && e.className === PAGE
const linesOf = (elements: Element[]) =>
  elements.map((e) => (/^(P|H\d)$/.test(e.nodeName) ? e.textContent! : isPage(e) ? '' : null))

/** The heading size used for chapters: the largest one that appears more than once. */
function chapterLevel(box: HTMLElement) {
  const count = (n: number) => [...box.children].filter((e) => e.nodeName === `H${n}` && e.textContent!.trim()).length
  return [1, 2, 3].find((n) => count(n) > 1) ?? [1, 2, 3].find((n) => count(n) === 1) ?? 0
}

const idsIn = (e: Element) => [...new Set([...e.querySelectorAll<HTMLElement>('[data-comment]')].map((s) => s.dataset.comment!))]

/** Numbers on a line of their own that do not seem to start a chapter. They are not cut at unless you say so. */
export const doubtful = (box: HTMLElement, how: Split) =>
  how === 'chapterLines' ? findChapters(linesOf([...box.children])).maybe : []

/** `whole`: where not to cut after all, as the `at` of a draft. */
export function splitDocument(box: HTMLElement, how: Split, fallbackTitle: string, whole = new Set<number>()): Draft[] {
  const level = chapterLevel(box)
  const children = [...box.children]
  const { sure, maybe } = findChapters(linesOf(children))
  const lines = new Set([...sure, ...maybe])
  const starts = (e: Element, i: number) =>
    how === 'headings'
      ? e.nodeName === `H${level}` && !!e.textContent!.trim()
      : how === 'chapterLines'
        ? lines.has(i)
        : how === 'pageBreaks'
          ? isPage(e)
          : false
  const pieces: { at: number; title: string; elements: Element[]; titleComments?: string[] }[] = [
    { at: -1, title: '', elements: [] },
  ]
  for (let i = 0; i < children.length; i++) {
    const e = children[i]
    if (starts(e, i) && !whole.has(i)) {
      const { line, count } =
        how === 'chapterLines'
          ? announced(linesOf(children.slice(i, i + 9)))
          : { line: e.textContent!.trim().replace(/\s+/g, ' '), count: 1 }
      const titled = children.slice(i, i + count)
      pieces.push({ at: i, title: isPage(e) ? '' : line, elements: [], titleComments: titled.flatMap(idsIn) })
      i += count - 1
    } else if (!isPage(e)) pieces.at(-1)!.elements.push(e)
  }
  const drafts = pieces
    .map(({ at, title, elements, titleComments = [] }) => {
      const holder = box.ownerDocument.createElement('div')
      const empty = (e?: Element) => !!e && e.nodeName === 'P' && !e.textContent!.trim()
      while (empty(elements[0])) elements.shift()
      while (empty(elements.at(-1))) elements.pop()
      // After a page break the first heading is the chapter's title.
      if (!title && how === 'pageBreaks' && /^H\d$/.test(elements[0]?.nodeName ?? ''))
        title = elements.shift()!.textContent!.trim()
      holder.append(...elements.map((e) => e.cloneNode(true)))
      // Titles are plain. A comment on one moves to the chapter's first paragraph.
      const first = [...holder.children].find((e) => e.textContent!.trim() && !/^[OU]L$/.test(e.nodeName))
      if (titleComments.length && first) {
        const all = box.ownerDocument.createDocumentFragment()
        all.append(...first.childNodes)
        first.append(wrap(all.childNodes.length === 1 ? all.firstChild! : all, titleComments))
      }
      tidySpaces(holder)
      const doc = EditorParser.fromSchema(schema).parse(holder, { preserveWhitespace: true })
      const text = doc.textBetween(0, doc.content.size, ' ').trim()
      const content = doc.toJSON() as JSONContent
      giveIds(content)
      return {
        at,
        title,
        content,
        all: `${title}\n${text}`,
        words: text.match(/[\p{L}\p{N}]+(?:['’\-.,][\p{L}\p{N}]+)*/gu)?.length ?? 0,
        start: text.slice(0, 90),
        comments: commentIds(doc).flatMap((id) => commentsOf.get(box)?.get(id) ?? []),
      }
    })
    .filter((d, i) => d.start || d.content.content?.some((n) => n.type === 'horizontalRule') || (d.title && i > 0))
  if (drafts.length === 1 && !drafts[0].title) drafts[0].title = fallbackTitle
  return drafts
}

/** Spaces inside a line stay as they were typed. Those at its start go, because the page indents by itself, and a tab becomes a space. */
function tidySpaces(holder: HTMLElement) {
  for (const line of holder.querySelectorAll('p, h1, h2, h3, h4, h5, h6')) {
    const walker = holder.ownerDocument.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    let start = true
    while (walker.nextNode()) {
      const text = walker.currentNode as Text
      text.data = text.data.replace(/[\t\n\r]+/g, ' ')
      if (start) {
        text.data = text.data.replace(/^ +/, '')
        start = !text.data
      }
    }
    const last = holder.ownerDocument.createTreeWalker(line, NodeFilter.SHOW_TEXT)
    let end: Text | null = null
    while (last.nextNode()) if ((last.currentNode as Text).data) end = last.currentNode as Text
    if (end) end.data = end.data.replace(/ +$/, '')
  }
}

function giveIds(node: JSONContent) {
  if (['paragraph', 'heading', 'blockquote'].includes(node.type!)) node.attrs = { ...node.attrs, id: crypto.randomUUID() }
  node.content?.forEach(giveIds)
}

export function bestSplit(box: HTMLElement): Split {
  const elements = [...box.children]
  const level = chapterLevel(box)
  if (level && elements.filter((e) => e.nodeName === `H${level}`).length > 1) return 'headings'
  if (findChapters(linesOf(elements)).sure.length > 1) return 'chapterLines'
  if (elements.some(isPage)) return 'pageBreaks'
  return 'none'
}
