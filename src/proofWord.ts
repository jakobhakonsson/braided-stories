// Reads a Word file that comes back from a proofreader. The ordinary import (importing.ts) wants a
// clean text; here the changes themselves matter: what was added and deleted, by whom, and the comments.
import { BREAK, type Run } from './proofText'

/** What the main process takes out of the file: a few of the XML files inside it. */
export type ProofFile = { name: string; document: string; comments: string; core: string; proof: string | null }
/** A paragraph as it is once every change is accepted. */
export type Paragraph = { runs: Run[]; text: string; chapter: boolean }
/** Someone's hand in the text, at a place counted from the start of the file. Deleted words take up no room. */
export type Trace = { from: number; to: number; who: string; when: number | null }
export type ProofComment = { from: number; to: number; author: string; body: string; at: number | null }
export type Returned = { paragraphs: Paragraph[]; traces: Trace[]; comments: ProofComment[]; author: string; footnotes: number }

type Parse = (xml: string) => Document
const inWindow: Parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml')

const kids = (e: Element) => Array.from(e.childNodes).filter((n): n is Element => n.nodeType === 1)
const child = (e: Element | undefined, name: string) => e && kids(e).find((k) => k.nodeName === name)
const value = (e: Element, name = 'w:val') => e.getAttribute(name)
/** <w:b/> is bold, <w:b w:val="0"/> says it is not. */
const isOn = (e?: Element) => !!e && !['0', 'false', 'none', 'off'].includes(value(e) ?? '')

const DELETED = ['w:del', 'w:moveFrom']
const ADDED = ['w:ins', 'w:moveTo']

export function readReturned(file: ProofFile, parse: Parse = inWindow): Returned {
  const root = parse(file.document).documentElement
  const body = root && child(root, 'w:body')
  if (!body) throw new Error('This file could not be read. It may be damaged.')

  const paragraphs: Paragraph[] = []
  const traces: Trace[] = []
  const ranges = new Map<string, { from: number; to: number }>()
  let at = 0, // where we are in the final text
    footnotes = 0
  let runs: Run[] = []
  const hand = (e: Element, from: number, to: number) => {
    const when = Date.parse(value(e, 'w:date') ?? '')
    traces.push({ from, to, who: value(e, 'w:author')?.trim() ?? '', when: Number.isNaN(when) ? null : when })
  }
  const add = (text: string, marks: string) => {
    if (!text) return
    const last = runs.at(-1)
    if (last?.marks === marks) last.text += text
    else runs.push({ text, marks })
    at += text.length
  }

  const readRun = (run: Element) => {
    const look = child(run, 'w:rPr')
    const marks = (
      [
        ['b', 'w:b'],
        ['i', 'w:i'],
        ['u', 'w:u'],
        ['s', 'w:strike'],
      ] as const
    )
      .filter(([, name]) => isOn(child(look, name)))
      .map(([letter]) => letter)
      .join('')
    for (const part of kids(run)) {
      if (part.nodeName === 'w:t') add((part.textContent ?? '').replace(/[\r\n]+/g, ' '), marks)
      else if (part.nodeName === 'w:tab') add('\t', marks)
      else if (part.nodeName === 'w:noBreakHyphen') add('\u2011', marks)
      else if (
        part.nodeName === 'w:cr' ||
        (part.nodeName === 'w:br' && !['page', 'column'].includes(value(part, 'w:type') ?? ''))
      )
        add(BREAK, '')
      else if (['w:footnoteReference', 'w:endnoteReference'].includes(part.nodeName)) footnotes++
      else if (part.nodeName === 'w:commentReference') {
        const id = value(part, 'w:id')!
        if (!ranges.has(id)) ranges.set(id, { from: at, to: at })
      }
    }
  }
  const readInside = (e: Element) => {
    for (const part of kids(e)) {
      const name = part.nodeName
      if (name === 'w:r') readRun(part)
      else if (DELETED.includes(name)) {
        hand(part, at, at)
        // A comment may start or end inside what was deleted
        for (const mark of Array.from(part.getElementsByTagName('*'))) readRange(mark)
      } else if (ADDED.includes(name)) {
        const from = at
        readInside(part)
        hand(part, from, at)
      } else if (!readRange(part) && !['w:pPr', 'mc:Fallback', 'w:sdtPr'].includes(name)) readInside(part) // links and such hold runs too
    }
  }
  const readRange = (e: Element) => {
    const id = value(e, 'w:id')
    if (e.nodeName === 'w:commentRangeStart') ranges.set(id!, { from: at, to: at })
    else if (e.nodeName === 'w:commentRangeEnd') ranges.set(id!, { from: ranges.get(id!)?.from ?? at, to: at })
    else return false
    return true
  }

  let chapter: boolean | null = null // of the paragraph being read, which can be put together from several
  const readParagraph = (p: Element) => {
    const look = child(p, 'w:pPr')
    const style = child(look, 'w:pStyle')
    chapter ??= /^(heading|berschrift|überschrift|rubrik|overskrift|titre)[ _-]*1$/i.test((style && value(style)) ?? '')
    readInside(p)
    const end = child(look, 'w:rPr')
    const gone = end && kids(end).find((k) => DELETED.includes(k.nodeName))
    if (gone) return hand(gone, at, at) // the end of this paragraph was deleted, so the next one goes on here
    const fresh = end && kids(end).find((k) => ADDED.includes(k.nodeName))
    if (fresh) hand(fresh, at, at + 1)
    close()
  }
  const close = () => {
    paragraphs.push({ runs, text: runs.map((r) => r.text).join(''), chapter: !!chapter })
    runs = []
    chapter = null
    at++
  }
  const readBlocks = (e: Element) => {
    for (const part of kids(e)) {
      if (part.nodeName === 'w:p') readParagraph(part)
      else if (part.nodeName.startsWith('w:comment')) readRange(part)
      else if (part.nodeName !== 'w:sectPr') readBlocks(part) // tables and such
    }
  }
  readBlocks(body)
  if (runs.length) close()

  const core = file.core ? parse(file.core).documentElement : undefined
  const last = core && child(core, 'cp:lastModifiedBy')?.textContent?.trim()
  const names = traces.map((t) => t.who).filter(Boolean)
  return {
    paragraphs,
    traces,
    footnotes,
    comments: readComments(file.comments, ranges, parse),
    author: names[0] ?? (last && !['Un-named', 'Braid'].includes(last) ? last : 'Proofreader'),
  }
}

function readComments(xml: string, ranges: Map<string, { from: number; to: number }>, parse: Parse): ProofComment[] {
  if (!xml) return []
  return Array.from(parse(xml).getElementsByTagName('w:comment')).flatMap((c) => {
    const range = ranges.get(value(c, 'w:id') ?? '')
    const body = Array.from(c.getElementsByTagName('w:p'))
      .map((p) =>
        Array.from(p.getElementsByTagName('w:t'))
          .map((t) => t.textContent)
          .join(''),
      )
      .join('\n')
      .trim()
    if (!body) return []
    const at = Date.parse(value(c, 'w:date') ?? '')
    return [
      { ...(range ?? { from: 0, to: 0 }), author: value(c, 'w:author')?.trim() ?? '', body, at: Number.isNaN(at) ? null : at },
    ]
  })
}
