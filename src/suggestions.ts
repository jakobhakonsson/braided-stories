// Drawing a proofreader's suggestions in the text. They are only drawn there: the text itself does not
// have them until you accept one, so counts, exports and Word files never see them. What a suggestion is
// and where it belongs is worked out in proofreading.ts.
import { Extension, type Editor, type JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Transform } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node } from '@tiptap/pm/model'
import { store } from './api'
import { schema } from './editing'
import { acceptAll, locate, type Placed, type Suggestion } from './proofreading'
import { blockAt, BREAK, flatten, type Flat } from './proofText'

// The texts that were sent never change, so each is asked for once.
const sentTexts = new Map<string, Flat>()
const sentKey = (s: Suggestion) => `${s.proofId}/${s.sentAs}`
async function getSent(list: Suggestion[]) {
  for (const id of new Set(list.filter((s) => !sentTexts.has(sentKey(s))).map((s) => s.proofId)))
    for (const c of (await store.proof(id))?.chapters ?? [])
      sentTexts.set(`${id}/${c.id}`, flatten(schema.nodeFromJSON(c.content)))
}

/** The words around it in the text that was sent, to know what it was about. */
export function around(s: Suggestion) {
  const text = sentTexts.get(sentKey(s))?.text ?? ''
  const before = /[^\n]{0,60}$/.exec(text.slice(Math.max(0, s.from - 60), s.from))![0]
  const after = /^[^\n]{0,60}/.exec(text.slice(s.to, s.to + 60))![0]
  return [
    before.length === 60 ? '…' + before.replace(/^\S*\s/, '') : before,
    after.length === 60 ? after.replace(/\s\S*$/, '') + '…' : after,
  ]
}

/** Where these are in this text, in reading order. */
function place(doc: Node, list: Suggestion[]): Placed[] {
  if (!list.length) return []
  const now = flatten(doc)
  const groups = new Map<string, Suggestion[]>()
  for (const s of list) groups.set(sentKey(s), [...(groups.get(sentKey(s)) ?? []), s])
  return [...groups]
    .flatMap(([key, group]) => (sentTexts.has(key) ? locate(sentTexts.get(key)!, now, group) : []))
    .sort((a, b) => a.from - b.from || a.to - b.to)
}
export async function placeIn(content: JSONContent, list: Suggestion[]) {
  await getSent(list)
  return place(schema.nodeFromJSON(content), list)
}

/** What is drawn. Shared by all open editors. */
const drawn = { byChapter: new Map<string, Suggestion[]>(), active: null as string | null, shown: true }
let whenChanged: (chapterId: string) => void = () => {}
/** Hears when the text of a chapter with suggestions has changed, because then some may not fit any more. */
export const setPlacesListener = (fn: typeof whenChanged) => {
  whenChanged = fn
}

type State = { placed: Placed[]; set: DecorationSet }
const key = new PluginKey<State>('suggestions')
export const refreshSuggestions = (editor: Editor) =>
  !editor.isDestroyed && editor.view.dispatch(editor.state.tr.setMeta(key, true).setMeta('addToHistory', false))
export async function drawSuggestions(editors: () => Editor[], list: Suggestion[], active: string | null, shown: boolean) {
  await getSent(list)
  drawn.byChapter = new Map()
  for (const s of list) drawn.byChapter.set(s.chapterId, [...(drawn.byChapter.get(s.chapterId) ?? []), s])
  drawn.active = active
  drawn.shown = shown
  editors().forEach(refreshSuggestions)
}

/** The new words, with a sign where a new paragraph starts. */
function newWords({ suggestion }: Placed, blocks: boolean) {
  return () => {
    const box = document.createElement(blocks ? 'div' : 'span')
    box.className = `suggested sug-new ${suggestion.id === drawn.active ? 'active' : ''}`
    box.dataset.suggestion = suggestion.id
    box.contentEditable = 'false'
    const parts = suggestion.runs!.flatMap((r) => r.text.split('\n').map((text, i) => ({ text, marks: r.marks, fresh: i > 0 })))
    if (blocks) while (parts.length && !parts.at(-1)!.text) parts.pop()
    let line: HTMLElement = box
    let started = false
    for (const { text, marks, fresh } of parts) {
      if (blocks) {
        if (fresh || !started) line = box.appendChild(document.createElement('p'))
        if (fresh && !started && !text) continue
      } else if (fresh) box.append('¶', document.createElement('br'))
      started = true
      if (!text) continue
      const words = line.appendChild(document.createElement('span'))
      words.className = [...marks].map((m) => `look-${m}`).join(' ')
      words.textContent = text.replaceAll(BREAK, '\n')
    }
    if (blocks) for (const p of [...box.children]) if (!p.textContent) p.remove()
    return box
  }
}

const paint = (doc: Node, placed: Placed[]) => {
  if (!drawn.shown) return DecorationSet.empty
  const now = flatten(doc)
  const found: Decoration[] = []
  for (const p of placed) {
    if (p.state !== 'open') continue
    const { suggestion, from, to } = p
    const active = suggestion.id === drawn.active ? ' active' : ''
    const attrs = { class: `suggested ${suggestion.runs ? 'sug-old' : 'sug-look'}${active}`, 'data-suggestion': suggestion.id }
    const text = suggestion.runs?.map((r) => r.text).join('') ?? ''
    for (const b of now.blocks) {
      const start = Math.max(from, b.from),
        end = Math.min(to, b.from + b.text.length)
      if (start > to || end < from) continue
      if (b.kind === 'rule') {
        if (start < end) found.push(Decoration.node(b.pos, b.pos + 1, attrs))
      } else if (start < end) found.push(Decoration.inline(b.pos + start - b.from, b.pos + end - b.from, attrs))
      // The end of the paragraph goes too. Of a paragraph that goes as a whole, that needs no telling.
      if (to > end && end >= from && end === b.from + b.text.length && b.kind !== 'rule' && !(start === b.from && b.text))
        found.push(
          Decoration.widget(
            b.pos + b.text.length,
            () => {
              const sign = document.createElement('span')
              sign.className = attrs.class
              sign.dataset.suggestion = suggestion.id
              sign.textContent = '¶'
              return sign
            },
            { side: 1, key: `${suggestion.id}/end${active}`, ignoreSelection: true },
          ),
        )
    }
    if (!text) continue
    const first = blockAt(now, from),
      last = blockAt(now, to)
    const options = { key: suggestion.id + active, ignoreSelection: true }
    const edge = (b: typeof first) => b.pos - (b.kind === 'rule' ? 0 : 1)
    if (from === first.from && to === last.from && text.endsWith('\n'))
      found.push(Decoration.widget(edge(last), newWords(p, true), { ...options, side: -1 }))
    else if (from === first.from + first.text.length && to === last.from + last.text.length && text.startsWith('\n'))
      found.push(
        Decoration.widget(edge(last) + (last.kind === 'rule' ? 1 : last.text.length + 2), newWords(p, true), {
          ...options,
          side: 1,
        }),
      )
    else found.push(Decoration.widget(last.pos + to - last.from, newWords(p, false), { ...options, side: 1 }))
  }
  return DecorationSet.create(doc, found)
}

export const Suggestions = Extension.create<{ chapterId: string; onClick: (id: string | null) => void }>({
  name: 'suggestions',
  addOptions: () => ({ chapterId: '', onClick: () => {} }),
  addProseMirrorPlugins() {
    const { chapterId, onClick } = this.options
    const look = (doc: Node): State => {
      const list = drawn.byChapter.get(chapterId)
      if (!list) return { placed: [], set: DecorationSet.empty }
      const placed = place(doc, list)
      return { placed, set: paint(doc, placed) }
    }
    return [
      new Plugin<State>({
        key,
        state: {
          init: (_c, state) => look(state.doc),
          apply: (tr, old) => {
            if (!tr.docChanged && !tr.getMeta(key)) return old
            if (tr.docChanged && drawn.byChapter.has(chapterId)) whenChanged(chapterId)
            return look(tr.doc)
          },
        },
        props: {
          decorations: (state) => key.getState(state)?.set,
          handleDOMEvents: {
            click: (_view, e) => {
              onClick((e.target as Element).closest<HTMLElement>('[data-suggestion]')?.dataset.suggestion ?? null)
              return false
            },
          },
        },
      }),
    ]
  },
})

/** Puts one into the text, as a step that Ctrl+Z takes back. */
export function acceptHere(editor: Editor, id: string) {
  const found = key.getState(editor.state)?.placed.find((p) => p.suggestion.id === id && p.state === 'open')
  if (!found) return false
  const tr = closeHistory(editor.state.tr)
  if (acceptAll(tr, [found]).length) return false
  editor.view.dispatch(tr)
  return true
}

/** Puts these into a text that need not be on screen. Two that are about the same words cannot both go in: `ids` are those that did. */
export async function acceptIn(content: JSONContent, list: Suggestion[], wanted: Set<string>) {
  const open = (await placeIn(content, list)).filter((p) => p.state === 'open' && wanted.has(p.suggestion.id))
  const tr = new Transform(schema.nodeFromJSON(content))
  const refused = new Set(acceptAll(tr, open))
  return { content: withIds(tr.doc.toJSON()), ids: open.filter((p) => !refused.has(p)).map((p) => p.suggestion.id) }
}
/** In an editor new paragraphs get their permanent id by themselves. Here they need help. */
function withIds(doc: JSONContent) {
  const seen = new Set<string>()
  const visit = (node: JSONContent) => {
    if (['paragraph', 'heading', 'blockquote'].includes(node.type!)) {
      if (!node.attrs?.id || seen.has(node.attrs.id)) node.attrs = { ...node.attrs, id: crypto.randomUUID() }
      seen.add(node.attrs!.id)
    }
    node.content?.forEach(visit)
  }
  visit(doc)
  return doc
}
