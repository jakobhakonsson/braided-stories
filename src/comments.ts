// Comments. The text carries only an invisible mark with an id ("comment 7 is here"),
// so a comment follows its words through edits, moves and copies between views. What
// the comment says is stored separately, in the database.
import { Extension, Mark, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node } from '@tiptap/pm/model'

export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false, // typing at the end of a commented passage does not extend it
  excludes: '', // comments may overlap
  addAttributes: () => ({
    id: { default: null, parseHTML: (e) => e.getAttribute('data-comment'), renderHTML: (a) => ({ 'data-comment': a.id }) },
  }),
  parseHTML: () => [{ tag: 'span[data-comment]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
})

/** Which comments are drawn, and which one is selected. Shared by all open editors. */
const drawn = { ids: new Set<string>(), active: null as string | null }
const key = new PluginKey<DecorationSet>('comments')
export function drawComments(editors: Iterable<Editor>, ids: Set<string>, active: string | null) {
  drawn.ids = ids
  drawn.active = active
  for (const editor of editors)
    if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(key, true).setMeta('addToHistory', false))
}

const paint = (doc: Node) => {
  const found: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isText) return
    const ids = node.marks.filter((m) => m.type.name === 'comment' && drawn.ids.has(m.attrs.id)).map((m) => m.attrs.id)
    if (ids.length)
      found.push(
        Decoration.inline(pos, pos + node.nodeSize, { class: ids.includes(drawn.active) ? 'commented active' : 'commented' }),
      )
  })
  return DecorationSet.create(doc, found)
}

export const CommentHighlights = Extension.create<{ onClick: (id: string | null) => void }>({
  name: 'commentHighlights',
  addOptions: () => ({ onClick: () => {} }),
  addProseMirrorPlugins() {
    const { onClick } = this.options
    return [
      new Plugin({
        key,
        state: {
          init: (_c, state) => paint(state.doc),
          apply: (tr, old) => (tr.docChanged || tr.getMeta(key) ? paint(tr.doc) : old),
        },
        props: {
          decorations: (state) => key.getState(state),
          handleClick: (view, pos) => {
            const marks = view.state.doc
              .resolve(pos)
              .marks()
              .concat(view.state.doc.nodeAt(pos)?.marks ?? [])
            onClick(marks.find((m) => m.type.name === 'comment' && drawn.ids.has(m.attrs.id))?.attrs.id ?? null)
            return false
          },
        },
      }),
    ]
  },
})

/** Ids of the comments in a text, in reading order. */
export function commentIds(doc: Node) {
  const ids = new Set<string>()
  doc.descendants((node) => {
    for (const m of node.marks) if (m.type.name === 'comment') ids.add(m.attrs.id)
  })
  return [...ids]
}

/** Marks the selection, or the word at the cursor. Returns the new comment's id, or null if there is no text there. */
export function markForComment(editor: Editor) {
  let { from, to } = editor.state.selection
  if (from === to) {
    const { $from } = editor.state.selection
    const text = $from.parent.textBetween(0, $from.parent.content.size, undefined, '\ufffc')
    const before = /[\p{L}\p{N}'’-]*$/u.exec(text.slice(0, $from.parentOffset))![0].length
    const after = /^[\p{L}\p{N}'’-]*/u.exec(text.slice($from.parentOffset))![0].length
    from -= before
    to += after
  }
  if (from === to || !editor.state.doc.textBetween(from, to).trim()) return null
  const id = crypto.randomUUID()
  editor.view.dispatch(editor.state.tr.addMark(from, to, editor.schema.marks.comment.create({ id })))
  return id
}
