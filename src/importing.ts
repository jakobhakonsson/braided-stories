// Turning a file into chapters: first into plain web-page elements, then cut into
// pieces, then each piece into the editor's own format.
import { DOMParser as EditorParser } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/core'
import { commentIds } from './comments'
import { schema } from './editing'

export type ImportFile = { name: string; notes?: boolean } & (
  | { kind: 'html'; html: string; comments?: string } | { kind: 'odt'; content: string; styles: string } | { kind: 'text'; text: string } | { kind: 'error'; error: string })
export type Split = 'headings' | 'chapterLines' | 'pageBreaks' | 'none'
export type Draft = { title: string; content: JSONContent; words: number; start: string; comments: ImportedComment[] }
export type ImportedComment = { id: string; author: string; body: string; at?: number }

const PAGE = 'page' // class of the <hr> that marks a page break

export function toElements(file: ImportFile): HTMLElement {
  const box = document.implementation.createHTMLDocument('').body
  if (file.kind === 'html') { box.innerHTML = file.html; readComments(file.comments ?? '', box) }
  if (file.kind === 'odt') readOdt(file.content, file.styles, box)
  if (file.kind === 'text') readText(file.text, box)
  for (const p of box.querySelectorAll('p')) {
    if (['center', 'right', 'justify'].includes(p.className)) p.style.textAlign = p.className
    // A line of asterisks, or a lone #, is how manuscripts mark a break in time.
    if (/^\s*(?:\*\s*){3,}$|^\s*#\s*$/.test(p.textContent!)) p.replaceWith(box.ownerDocument.createElement('hr'))
  }
  return box
}

// -- Word comments ----------------------------------------------------------------
const commentsOf = new WeakMap<HTMLElement, Map<string, ImportedComment>>()

/** Turns the markers left by electron/importing.js into highlighted text. */
function readComments(xml: string, box: HTMLElement) {
  const found = new Map<string, ImportedComment>() // Word's number -> our comment
  for (const c of xml ? new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('w:comment') : []) {
    const body = [...c.getElementsByTagName('w:p')].map((p) => [...p.getElementsByTagName('w:t')].map((t) => t.textContent).join('')).join('\n').trim()
    const at = Date.parse(c.getAttribute('w:date') ?? '')
    if (body) found.set(c.getAttribute('w:id')!, { id: crypto.randomUUID(), author: c.getAttribute('w:author') ?? '', body, at: at || undefined })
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
      if (marker) { if (marker[1] === '\uE000') open.add(marker[2]); else open.delete(marker[2]); continue }
      if (!part) continue
      out.append(wrap(box.ownerDocument.createTextNode(part), [...open].flatMap((n) => found.get(n)?.id ?? [])))
    }
    text.replaceWith(out)
  }
  commentsOf.set(box, new Map([...found.values()].map((c) => [c.id, c])))
}
function wrap(node: Node, ids: string[]) {
  for (const id of ids) { const span = node.ownerDocument!.createElement('span'); span.dataset.comment = id; span.append(node); node = span }
  return node
}

function readText(text: string, box: HTMLElement) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const blank = lines.filter((l) => !l.trim()).length
  // Two habits exist: an empty line between all paragraphs, or only at real breaks.
  const spaced = blank > lines.length * 0.35
  let gap = 0
  for (const line of lines) {
    if (!line.trim()) { gap++; continue }
    if (box.childNodes.length) for (let i = spaced ? 1 : 0; i < gap; i++) box.append(box.ownerDocument.createElement('p'))
    gap = 0
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    const p = box.ownerDocument.createElement(heading ? `h${heading[1].length}` : 'p')
    p.textContent = heading ? heading[2] : line.trim()
    box.append(p)
  }
}

// -- OpenOffice / LibreOffice --------------------------------------------------
type Look = { bold?: boolean; italic?: boolean; underline?: boolean; breakBefore?: boolean; title?: boolean; strike?: boolean; align?: string }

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

  const inline = (node: Element, into: Node, look: Look) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        let piece: Node = doc.createTextNode(child.nodeValue!)
        for (const [on, tag] of [[look.strike, 's'], [look.underline, 'u'], [look.italic, 'em'], [look.bold, 'strong']] as const) {
          if (on) { const wrap = doc.createElement(tag); wrap.append(piece); piece = wrap }
        }
        into.appendChild(piece)
      } else if (child.nodeType === 1) {
        const e = child as Element
        if (e.nodeName === 'text:span') inline(e, into, { ...look, ...lookOf('text', e.getAttribute('text:style-name')) })
        else if (e.nodeName === 'text:s') into.appendChild(doc.createTextNode(' '))
        else if (e.nodeName === 'text:tab') into.appendChild(doc.createTextNode(' '))
        else if (e.nodeName === 'text:line-break') into.appendChild(doc.createElement('br'))
        else if (!/^(text:note|office:annotation|draw:)/.test(e.nodeName)) inline(e, into, look)
      }
    }
  }
  const numbered = new Set<string>()
  for (const source of sources) for (const l of source.getElementsByTagName('text:list-style')) {
    if ([...l.children].find((c) => c.getAttribute('text:level') === '1')?.nodeName === 'text:list-level-style-number') numbered.add(l.getAttribute('style:name')!)
  }
  const blocks = (node: Element, box: Element, ordered = false) => {
    for (const e of node.children) {
      if (e.nodeName === 'text:h' || e.nodeName === 'text:p') {
        const look = lookOf('paragraph', e.getAttribute('text:style-name'))
        const level = e.nodeName === 'text:h' ? Math.min(3, Number(e.getAttribute('text:outline-level') ?? 1)) : look.title ? 1 : 0
        if (look.breakBefore) { const hr = doc.createElement('hr'); hr.className = PAGE; box.append(hr) }
        const out = doc.createElement(level ? `h${level}` : 'p')
        inline(e, out, level ? {} : look)
        if (['center', 'right', 'justify'].includes(look.align ?? '')) out.style.textAlign = look.align!
        box.append(out)
      } else if (e.nodeName === 'text:list') {
        const name = e.getAttribute('text:style-name')
        const isOrdered = name ? numbered.has(name) : ordered // inner lists follow the outer one
        const tag = isOrdered ? 'ol' : 'ul'
        const last = box.lastElementChild
        const continues = e.getAttribute('text:continue-numbering') === 'true' && last?.localName === tag
        const list = continues ? last : doc.createElement(tag)
        for (const item of e.children) { const li = doc.createElement('li'); blocks(item, li, isOrdered); if (li.childNodes.length) list.append(li) }
        // Some documents wrap headings in lists just to number them. Those are not lists.
        if (list.querySelector('h1,h2,h3')) box.append(...[...list.children].flatMap((li) => [...li.children])); else if (!continues) box.append(list)
      } else if (e.nodeName !== 'text:tracked-changes' && e.nodeName !== 'text:sequence-decls') blocks(e, box)
    }
  }
  const body = xml.getElementsByTagName('office:text')[0]
  if (!body) throw new Error('This is not a text document.')
  blocks(body, box)
}

// -- cutting it into chapters ----------------------------------------------------
const isPage = (e: Element) => e.nodeName === 'HR' && e.className === PAGE
const CHAPTER_LINE = /^(chapter|kapitel|part|del|prologue|epilogue|prolog|epilog)\b/i
const isChapterLine = (e: Element) => /^(P|H\d)$/.test(e.nodeName) && e.textContent!.trim().length < 80 && CHAPTER_LINE.test(e.textContent!.trim())

/** The heading size used for chapters: the largest one that appears more than once. */
function chapterLevel(box: HTMLElement) {
  const count = (n: number) => [...box.children].filter((e) => e.nodeName === `H${n}` && e.textContent!.trim()).length
  return [1, 2, 3].find((n) => count(n) > 1) ?? [1, 2, 3].find((n) => count(n) === 1) ?? 0
}

const idsIn = (e: Element) => [...new Set([...e.querySelectorAll<HTMLElement>('[data-comment]')].map((s) => s.dataset.comment!))]

export function splitDocument(box: HTMLElement, how: Split, fallbackTitle: string): Draft[] {
  const level = chapterLevel(box)
  const starts = (e: Element) => how === 'headings' ? e.nodeName === `H${level}` && !!e.textContent!.trim() : how === 'chapterLines' ? isChapterLine(e) : how === 'pageBreaks' ? isPage(e) : false
  const pieces: { title: string; elements: Element[]; titleComments?: string[] }[] = [{ title: '', elements: [] }]
  for (const e of box.children) {
    if (starts(e)) pieces.push({ title: isPage(e) ? '' : e.textContent!.trim().replace(/\s+/g, ' '), elements: [], titleComments: idsIn(e) })
    else if (!isPage(e)) pieces.at(-1)!.elements.push(e)
  }
  const drafts = pieces.map(({ title, elements, titleComments = [] }) => {
    const holder = box.ownerDocument.createElement('div')
    const empty = (e?: Element) => !!e && e.nodeName === 'P' && !e.textContent!.trim()
    while (empty(elements[0])) elements.shift()
    while (empty(elements.at(-1))) elements.pop()
    // After a page break the first heading is the chapter's title.
    if (!title && how === 'pageBreaks' && /^H\d$/.test(elements[0]?.nodeName ?? '')) title = elements.shift()!.textContent!.trim()
    holder.append(...elements.map((e) => e.cloneNode(true)))
    // Titles are plain. A comment on one moves to the chapter's first paragraph.
    const first = [...holder.children].find((e) => e.textContent!.trim() && !/^[OU]L$/.test(e.nodeName))
    if (titleComments.length && first) { const all = box.ownerDocument.createDocumentFragment(); all.append(...first.childNodes); first.append(wrap(all.childNodes.length === 1 ? all.firstChild! : all, titleComments)) }
    const doc = EditorParser.fromSchema(schema).parse(holder)
    const text = doc.textBetween(0, doc.content.size, ' ').trim()
    const content = doc.toJSON() as JSONContent
    giveIds(content)
    return { title, content, words: text.match(/[\p{L}\p{N}]+(?:['’\-.,][\p{L}\p{N}]+)*/gu)?.length ?? 0, start: text.slice(0, 90), comments: commentIds(doc).flatMap((id) => commentsOf.get(box)?.get(id) ?? []) }
  }).filter((d, i) => d.words || (d.title && i > 0))
  if (drafts.length === 1 && !drafts[0].title) drafts[0].title = fallbackTitle
  return drafts
}

function giveIds(node: JSONContent) {
  if (['paragraph', 'heading', 'blockquote'].includes(node.type!)) node.attrs = { ...node.attrs, id: crypto.randomUUID() }
  node.content?.forEach(giveIds)
}

export function bestSplit(box: HTMLElement): Split {
  const elements = [...box.children]
  const level = chapterLevel(box)
  if (level && elements.filter((e) => e.nodeName === `H${level}`).length > 1) return 'headings'
  if (elements.filter(isChapterLine).length > 1) return 'chapterLines'
  if (elements.some(isPage)) return 'pageBreaks'
  return 'none'
}
