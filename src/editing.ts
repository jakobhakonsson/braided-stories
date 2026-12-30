// What a chapter may contain, and the search highlighting.
import { Extension, getSchema } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { TextAlign } from '@tiptap/extension-text-align'
import { UniqueID } from '@tiptap/extension-unique-id'
import {
  closeDoubleQuote,
  closeSingleQuote,
  ellipsis,
  emDash,
  openDoubleQuote,
  openSingleQuote,
} from '@tiptap/extension-typography'
import { CommentMark } from './comments'
import { isMirrored } from './hub'

const SmartPunctuation = Extension.create({
  name: 'smartPunctuation',
  addInputRules: () => [openDoubleQuote(), closeDoubleQuote(), openSingleQuote(), closeSingleQuote(), emDash(), ellipsis()],
})

// -- find --------------------------------------------------------------------
const findKey = new PluginKey<DecorationSet>('find')
let pattern: RegExp | null = null

export function setQuery(query: string) {
  const source = query
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/['‘’]/g, "['‘’]")
    .replace(/["“”]/g, '["“”]')
  pattern = query ? new RegExp(source, 'giu') : null
}

export function findMatches(doc: Node) {
  const found: { from: number; to: number }[] = []
  if (!pattern) return found
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    const text = node.textBetween(0, node.content.size, undefined, '\ufffc')
    for (const match of text.matchAll(pattern!))
      found.push({ from: pos + 1 + match.index, to: pos + 1 + match.index + match[0].length })
  })
  return found
}

const highlight = (doc: Node) =>
  DecorationSet.create(
    doc,
    findMatches(doc).map((m) => Decoration.inline(m.from, m.to, { class: 'found' })),
  )
export const refreshFind = findKey

const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins: () => [
    new Plugin({
      key: findKey,
      state: {
        init: (_config, state) => highlight(state.doc),
        apply: (tr, old) => (tr.docChanged || tr.getMeta(findKey) ? highlight(tr.doc) : old),
      },
      props: { decorations: (state) => findKey.getState(state) },
    }),
  ],
})

// -- the editor's vocabulary -------------------------------------------------
const base = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    // Not useful in a novel. Pasted code and links keep their words, as plain text.
    code: false,
    codeBlock: false,
    link: false,
    trailingNode: false,
    dropcursor: { width: 2, color: 'var(--accent)' },
  }),
  CommentMark,
  TextAlign.configure({ types: ['paragraph', 'heading'] }),
  // A permanent id on every paragraph, so a later comment can find its way back.
  UniqueID.configure({ types: ['paragraph', 'heading', 'blockquote'], filterTransaction: (tr) => !isMirrored(tr) }),
]
export const extensions = [
  ...base,
  SmartPunctuation,
  Find,
  Placeholder.configure({ placeholder: ({ editor }) => (editor.isEmpty ? 'Start writing…' : '') }),
]
export const readOnlyExtensions = base
export const schema = getSchema(base)

/** Word wraps its clipboard in private markup, including fake blank paragraphs. */
export const cleanPaste = (html: string) => html.replace(/<o:p>[\s\S]*?<\/o:p>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
