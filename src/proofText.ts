// Comparing two texts, for proofreading. Everything here works on plain characters: a chapter becomes
// one long string, with a line end between paragraphs, so "a paragraph was split" is simply one more
// character. Each block remembers where it is in the chapter, to find the way back.
import type { Node } from '@tiptap/pm/model'

/** Words that look the same. `marks` is any of b, i, u and s (bold, italic, underlined, struck out), in that order. */
export type Run = { text: string; marks: string }
export type Block = {
  id: string | null
  /** Where it starts in the long string. */
  from: number
  text: string
  runs: Run[]
  /** Where its text starts in the chapter. */
  pos: number
  kind: 'text' | 'heading' | 'rule'
}
export type Flat = { text: string; blocks: Block[] }

/** A line end inside a paragraph, which is not a new paragraph. */
export const BREAK = '\u2028'
/** How a scene break is written in Word. */
export const RULE = '* * *'

const LETTERS: Record<string, string> = { bold: 'b', italic: 'i', underline: 'u', strike: 's' }
export const MARKS = Object.entries(LETTERS)
const looks = (node: Node) =>
  MARKS.filter(([name]) => node.marks.some((m) => m.type.name === name))
    .map(([, letter]) => letter)
    .join('')

/** Puts blocks behind each other. */
export function lay(blocks: Omit<Block, 'from'>[]): Flat {
  let at = 0
  const placed = blocks.map((b) => {
    const from = at
    at += b.text.length + 1
    return { ...b, from }
  })
  return { text: blocks.map((b) => b.text).join('\n'), blocks: placed }
}

export function flatten(doc: Node): Flat {
  const blocks: Omit<Block, 'from'>[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'horizontalRule')
      blocks.push({ id: null, text: RULE, runs: [{ text: RULE, marks: '' }], pos, kind: 'rule' })
    if (!node.isTextblock) return
    const runs: Run[] = []
    node.forEach((n) => runs.push({ text: n.isText ? n.text! : BREAK, marks: looks(n) }))
    blocks.push({
      id: node.attrs.id ?? null,
      text: runs.map((r) => r.text).join(''),
      runs,
      pos: pos + 1,
      kind: node.type.name === 'heading' ? 'heading' : 'text',
    })
    return false
  })
  return lay(blocks)
}

/** The block that holds this place. The line end after a block still belongs to it. */
export function blockAt({ blocks }: Flat, at: number) {
  let low = 0,
    high = blocks.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (blocks[middle].from <= at) low = middle
    else high = middle - 1
  }
  return blocks[low]
}

/** The runs between two places, with line ends between the blocks. */
export function runsBetween({ blocks }: Flat, from: number, to: number): Run[] {
  const found: Run[] = []
  const add = (text: string, marks: string) => {
    if (!text) return
    const last = found.at(-1)
    if (last?.marks === marks) last.text += text
    else found.push({ text, marks })
  }
  for (const b of blocks) {
    if (b.from > to || b.from + b.text.length < from) continue
    let at = b.from
    for (const r of b.runs) {
      add(r.text.slice(Math.max(0, from - at), Math.max(0, to - at)), r.marks)
      at += r.text.length
    }
    if (at >= from && at < to) add('\n', '')
  }
  return found
}

/** From `from` to `to` in the first text became `at` to `until` in the second. */
export type Change = { from: number; to: number; at: number; until: number }

/** What differs between two lists, with as few changes as possible (Myers). Null when it would take too long. */
function compare(a: string[], b: string[], limit = 2500): Change[] | null {
  let start = 0,
    endA = a.length,
    endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const n = endA - start,
    m = endB - start
  if (!n && !m) return []
  if (!n || !m) return [{ from: start, to: endA, at: start, until: endB }]
  const most = Math.min(n + m, limit)
  const reach = new Int32Array(2 * most + 3)
  const trace: Int32Array[] = []
  const middle = most + 1
  let steps = -1
  search: for (let d = 0; d <= most; d++) {
    trace.push(reach.slice(middle - d - 1, middle + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && reach[middle + k - 1] < reach[middle + k + 1]) ? reach[middle + k + 1] : reach[middle + k - 1] + 1
      while (x < n && x - k < m && a[start + x] === b[start + x - k]) x++
      reach[middle + k] = x
      if (x >= n && x - k >= m) {
        steps = d
        break search
      }
    }
  }
  if (steps < 0) return null
  const changes: Change[] = []
  let x = n,
    y = m
  for (let d = steps; d > 0; d--) {
    const before = trace[d] // before[i] is the reach on diagonal i - d - 1
    const k = x - y
    const down = k === -d || (k !== d && before[k - 1 + d + 1] < before[k + 1 + d + 1])
    const from = down ? before[k + 1 + d + 1] : before[k - 1 + d + 1]
    const other = from - (down ? k + 1 : k - 1)
    const step = {
      from: start + from,
      to: start + from + (down ? 0 : 1),
      at: start + other,
      until: start + other + (down ? 1 : 0),
    }
    const last = changes[0]
    if (last && last.from === step.to && last.at === step.until) {
      last.from = step.from
      last.at = step.at
    } else changes.unshift(step)
    x = from
    y = other
  }
  return changes
}

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|[^\p{L}\p{N}\s]/gu
const count = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).length

/** Almost the same word: more than half of it, seen from both ends. */
const similar = (a: string, b: string) => {
  let start = 0,
    end = 0
  const least = Math.min(a.length, b.length)
  while (start < least && a[start] === b[start]) start++
  while (end < least - start && a.at(-1 - end) === b.at(-1 - end)) end++
  return (start + end) * 2 > Math.max(a.length, b.length)
}

/**
 * Everything that differs, in whole words. First the paragraphs that are the same are matched, which
 * keeps the rest small and in its place. `readable` joins changes with hardly anything between them,
 * so that a rewritten sentence is one suggestion and not seven.
 */
export function differences(old: string, now: string, readable: boolean): Change[] {
  if (old === now) return []
  const a = old.split('\n'),
    b = now.split('\n')
  const starts = (lines: string[]) => {
    const at = [0]
    for (const l of lines) at.push(at.at(-1)! + l.length + 1)
    return at
  }
  const A = starts(a),
    B = starts(b)
  const found: Change[] = []
  for (const gap of compare(a, b, 4000) ?? [{ from: 0, to: a.length, at: 0, until: b.length }]) {
    if (gap.from === gap.to || gap.at === gap.until) {
      // Whole paragraphs, together with one of the line ends beside them
      const last = gap.to === a.length && gap.until === b.length ? 1 : 0
      const back = last && gap.from && gap.at ? 1 : 0
      found.push({ from: A[gap.from] - back, to: A[gap.to] - last, at: B[gap.at] - back, until: B[gap.until] - last })
      continue
    }
    const from = A[gap.from],
      at = B[gap.at]
    const one = old.slice(from, A[gap.to] - 1),
      two = now.slice(at, B[gap.until] - 1)
    let inside = inWords(one, two).map((c) => ({ from: from + c.from, to: from + c.to, at: at + c.at, until: at + c.until }))
    if (readable) inside = tidy(inside, old, now)
    found.push(...inside)
  }
  return found.filter((c) => c.to > c.from || c.until > c.at).map((c) => whole(c, old, now))
}

/** Finds the words that stayed. Whatever is between two of those, spaces too, changed or did not. */
function inWords(one: string, two: string): Change[] {
  const x = [...one.matchAll(WORD)],
    y = [...two.matchAll(WORD)]
  const changes = compare(
    x.map((m) => m[0]),
    y.map((m) => m[0]),
  ) ?? [{ from: 0, to: x.length, at: 0, until: y.length }]
  const found: Change[] = []
  let from = 0,
    at = 0
  const upTo = (to: number, until: number) => {
    // Spaces at either side that are the same did not change
    while (from < to && at < until && one[from] === two[at] && !one[from].trim()) {
      from++
      at++
    }
    while (to > from && until > at && one[to - 1] === two[until - 1] && !one[to - 1].trim()) {
      to--
      until--
    }
    if (to > from || until > at) found.push({ from, to, at, until })
  }
  let i = 0,
    j = 0
  for (const c of [...changes, { from: x.length, to: x.length, at: y.length, until: y.length }]) {
    for (; i < c.from; i++, j++) {
      upTo(x[i].index, y[j].index)
      from = x[i].index + x[i][0].length
      at = y[j].index + y[j][0].length
    }
    i = c.to
    j = c.until
  }
  upTo(one.length, two.length)
  return found
}

function tidy(changes: Change[], old: string, now: string) {
  const size = (c: Change) => Math.max(count(old.slice(c.from, c.to)), count(now.slice(c.at, c.until)))
  const typo = (c: Change) => size(c) === 1 && similar(old.slice(c.from, c.to), now.slice(c.at, c.until))
  const result: Change[] = []
  for (const c of changes) {
    const last = result.at(-1)
    const between = last && old.slice(last.to, c.from)
    if (last && !between!.includes('\n') && count(between!) < Math.min(size(last), size(c)) && !(typo(last) && typo(c))) {
      last.to = c.to
      last.until = c.until
    } else result.push({ ...c })
  }
  return result
}

/** "End of line, new paragraph" and "new paragraph, end of line" come to the same. The second is a whole paragraph, so use that. */
function whole(c: Change, old: string, now: string): Change {
  const { from, to, at, until } = c
  if (from === to && now[at] === '\n' && old[from] === '\n') return { from: from + 1, to: to + 1, at: at + 1, until: until + 1 }
  if (at === until && old[from] === '\n' && old[to] === '\n') return { from: from + 1, to: to + 1, at: at + 1, until: until + 1 }
  return c
}
