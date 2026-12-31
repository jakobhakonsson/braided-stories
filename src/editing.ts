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
import { matchesIn, type Search } from './searching'

const SmartPunctuation = Extension.create({
  name: 'smartPunctuation',
  addInputRules: () => [openDoubleQuote(), closeDoubleQuote(), openSingleQuote(), closeSingleQuote(), emDash(), ellipsis()],
})

// -- find --------------------------------------------------------------------
// What is searched for (searching.ts) is the same in all open chapters, and drawn in each.
const findKey = new PluginKey<DecorationSet>('find')
let search: Search | null = null
let whenTyped = () => {}
export const setSearch = (next: Search | null, onTyped = () => {}) => {
  search = next
  whenTyped = onTyped
}

const highlight = (doc: Node) =>
  search
    ? DecorationSet.create(
        doc,
        matchesIn(search, doc).map((m) => Decoration.inline(m.from, m.to, { class: 'found' })),
      )
    : DecorationSet.empty
export const refreshFind = findKey

const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins: () => [
    new Plugin({
      key: findKey,
      state: {
        init: (_config, state) => highlight(state.doc),
        apply: (tr, old) => {
          if (tr.docChanged) whenTyped()
          return tr.docChanged || tr.getMeta(findKey) ? highlight(tr.doc) : old
        },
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
