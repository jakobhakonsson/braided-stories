// The red lines under misspelled words in a chapter. The browser can draw those too, but it only looks at
// what you have just typed: words you make italic lose their line, and a chapter you open has none at all.
// So Braid asks its own spell checker (electron/speller.js) about every word, and draws the lines itself.
import { Extension, type Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { bridge } from './api'
import { isMirrored } from './hub'

type Word = { from: number; to: number; word: string }
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu

// Asking takes a moment, so answers are kept: for every word, and for every paragraph as long as it is unchanged.
let wrong = new Map<string, boolean>()
let checked = new WeakMap<Node, Word[]>()
let added = new Set<string>()
const views = new Set<EditorView>()

/** Draws again in every open chapter. */
function redraw() {
  for (const v of views) if (!v.isDestroyed) v.dispatch(v.state.tr.setMeta(key, true).setMeta('addToHistory', false))
}
const unknown = new Set<string>()
async function ask() {
  const words = [...unknown]
  const answers = wrong
  unknown.clear()
  const bad = new Set(await bridge.misspelled(words).catch(() => []))
  if (answers !== wrong) return // the languages have changed since
  for (const w of words) answers.set(w, bad.has(w) && !added.has(w))
  redraw()
}
/** The misspelled words in a paragraph, counted from its start. Words it does not know yet, it asks about. */
function check(block: Node) {
  const known = checked.get(block)
  if (known) return known
  const text = block.textBetween(0, block.content.size, undefined, '\ufffc')
  const words = [...text.matchAll(WORD)]
    .filter((m) => !/\p{N}/u.test(m[0]))
    .map((m) => ({ from: m.index, to: m.index + m[0].length, word: m[0].replaceAll('’', "'") }))
  // "Anna's" is right when "Anna" is
  const bare = (word: string) => word.replace(/'s$/i, '')
  const fresh = words.flatMap((w) => [w.word, bare(w.word)]).filter((w) => !wrong.has(w))
  if (fresh.length && !unknown.size) queueMicrotask(ask)
  for (const w of fresh) unknown.add(w)
  const found = words.filter((w) => wrong.get(w.word) && wrong.get(bare(w.word)))
  if (!fresh.length) checked.set(block, found)
  return found
}
function misspelledIn(doc: Node) {
  const found: Word[] = []
  doc.descendants((node, pos) => {
    if (node.isTextblock) for (const w of check(node)) found.push({ ...w, from: pos + 1 + w.from, to: pos + 1 + w.to })
    return !node.isTextblock
  })
  return found
}

type State = { typing: boolean; set: DecorationSet }
const key = new PluginKey<State>('spelling')
const draw = ({ doc, selection }: EditorState, typing: boolean): State => ({
  typing,
  // Not while you are still writing the word
  set: DecorationSet.create(
    doc,
    misspelledIn(doc)
      .filter((w) => !(typing && selection.empty && selection.from > w.from && selection.from <= w.to))
      .map((w) => Decoration.inline(w.from, w.to, { class: 'misspelled' })),
  ),
})

export const Spelling = Extension.create({
  name: 'spelling',
  addProseMirrorPlugins: () => [
    new Plugin<State>({
      key,
      state: {
        init: (_config, state) => draw(state, false),
        apply: (tr, old, _before, state) => {
          if (tr.docChanged) return draw(state, !isMirrored(tr))
          if (tr.getMeta(key) || (old.typing && tr.selectionSet)) return draw(state, old.typing && !tr.selectionSet)
          return old
        },
      },
      props: { decorations: (state) => key.getState(state)?.set },
      view: (view) => {
        views.add(view)
        return { destroy: () => void views.delete(view) }
      },
    }),
  ],
})

/** At the start, for another language, and for a word that was added. */
export async function spellingChanged() {
  added = new Set((await bridge.addedWords()).map((w) => w.replaceAll('’', "'")))
  wrong = new Map()
  checked = new WeakMap()
  redraw()
}

/** The misspelled word at a place in the text. */
export const wordAt = (editor: Editor, pos: number) => misspelledIn(editor.state.doc).find((w) => w.from <= pos && pos <= w.to)
/** Puts the right word in, which looks like the wrong one did. */
export function correct(editor: Editor, { from, to, word }: Word, by: string) {
  if (editor.isDestroyed || editor.state.doc.textBetween(from, to).replaceAll('’', "'") !== word) return // changed since
  const curly = editor.state.doc.textBetween(from, to).includes('’')
  editor.view.dispatch(editor.state.tr.insertText(curly ? by.replaceAll("'", '’') : by, from, to))
  editor.view.focus()
}
