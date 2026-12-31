// The comments beside a page, each level with the words it is about.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { store, type Comment } from './api'
import { commentIds } from './comments'
import { useApp } from './context'
import { dropField, saveField } from './hub'
import { Icon, IconButton } from './ui'

const GAP = 8
const when = (at: number) =>
  new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function CommentLayer({ editor, chapterId }: { editor: Editor; chapterId: string }) {
  const { overview, commenting } = useApp()
  const { draft, active, shown: visible, showResolved } = commenting
  const box = useRef<HTMLDivElement>(null)
  const [present, setPresent] = useState<string[]>(() => commentIds(editor.state.doc))
  const [, redraw] = useState(0)

  useEffect(() => {
    const look = () =>
      setPresent((old) => {
        const now = commentIds(editor.state.doc)
        return now.join() === old.join() ? old : now
      })
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) {
        look()
        redraw((n) => n + 1)
      }
    }
    look()
    editor.on('transaction', changed)
    return () => {
      editor.off('transaction', changed)
    }
  }, [editor])
  useEffect(() => {
    // zoom, font and window changes move the text too
    const watch = new ResizeObserver(() => redraw((n) => n + 1))
    watch.observe(editor.view.dom)
    return () => watch.disconnect()
  }, [editor])

  const byId = new Map(overview.comments.map((c) => [c.id, c]))
  const shown = present.filter(
    (id) =>
      (draft?.id === id && draft.editor === editor) || (visible && byId.has(id) && (showResolved || !byId.get(id)!.resolvedAt)),
  )

  // Put every card level with its text. Where they would overlap, the selected one
  // keeps its place and the others make room above and below it.
  useLayoutEffect(() => {
    const layer = box.current
    if (!layer) return
    const top = layer.getBoundingClientRect().top
    const cards = [...layer.children] as HTMLElement[]
    const want = cards.map(
      (card) =>
        (editor.view.dom.querySelector(`[data-comment="${card.dataset.id}"]`)?.getBoundingClientRect().top ?? top) - top - 6,
    )
    const pinned = Math.max(
      0,
      cards.findIndex((c) => c.dataset.id === (draft?.id ?? active)),
    )
    const at: number[] = []
    for (let i = pinned; i < cards.length; i++)
      at[i] = i === pinned ? want[i] : Math.max(want[i], at[i - 1] + cards[i - 1].offsetHeight + GAP)
    for (let i = pinned - 1; i >= 0; i--) at[i] = Math.min(want[i], at[i + 1] - cards[i].offsetHeight - GAP)
    cards.forEach((card, i) => {
      card.style.top = `${at[i]}px`
    })
  })

  return (
    <>
      <div className="comments" ref={box}>
        {shown.map((id) => (
          <Card key={id} id={id} chapterId={chapterId} comment={byId.get(id)} editor={editor} />
        ))}
      </div>
      {!draft && <AddButton editor={editor} add={commenting.add} />}
    </>
  )
}

/** In the margin of the page, level with the text you have selected. */
function AddButton({ editor, add }: { editor: Editor; add: () => void }) {
  const [top, setTop] = useState<number | null>(null)
  useEffect(() => {
    const look = () => {
      const { from, to } = editor.state.selection
      const sheet = editor.view.dom.closest('.chapter')
      if (!sheet || !editor.isFocused || !editor.state.doc.textBetween(from, to, ' ').trim()) return setTop(null)
      setTop((editor.view.coordsAtPos(from).top + editor.view.coordsAtPos(from).bottom) / 2 - sheet.getBoundingClientRect().top)
    }
    const watch = new ResizeObserver(look) // zoom, font and window changes move the text
    watch.observe(editor.view.dom)
    editor.on('selectionUpdate', look)
    editor.on('update', look)
    editor.on('focus', look)
    editor.on('blur', look)
    return () => {
      watch.disconnect()
      editor.off('selectionUpdate', look)
      editor.off('update', look)
      editor.off('focus', look)
      editor.off('blur', look)
    }
  }, [editor])
  if (top === null) return null
  return (
    <button
      type="button"
      className="add-comment"
      style={{ top }}
      title="Comment on the selected text (Ctrl+Shift+M)"
      aria-label="Comment on the selected text"
      onMouseDown={(e) => e.preventDefault()}
      onClick={add}
    >
      <Icon name="comment" />
    </button>
  )
}

function Card({ id, chapterId, comment, editor }: { id: string; chapterId: string; comment?: Comment; editor: Editor }) {
  const { act, refresh, toast, commenting } = useApp()
  const { active, setActive, setDraft } = commenting
  const [editing, setEditing] = useState(!comment)
  const [text, setText] = useState(comment?.body ?? '')
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (editing) {
      field.current?.focus({ preventScroll: true })
      field.current?.select()
    }
  }, [editing])

  const done = () => {
    setEditing(false)
    if (!comment) setDraft(null)
  }
  const save = () => {
    const body = text.trim()
    if (!body) return cancel()
    saveField(
      `comment ${id}`,
      () => store.saveComment({ id, chapterId, body }),
      () => {
        void refresh()
        done()
      },
    ) // until it is stored, the field stays open with your words in it
  }
  const cancel = () => {
    dropField(`comment ${id}`)
    setText(comment?.body ?? '')
    done()
    if (!comment) setActive(null)
    editor.commands.focus()
  }
  const remove = () =>
    void act(async () => {
      await store.deleteComment(id, true)
      toast('Comment deleted', () => void act(() => store.deleteComment(id, false)))
    })

  return (
    <div
      className={`comment ${active === id || !comment ? 'active' : ''} ${comment?.resolvedAt ? 'resolved' : ''}`}
      data-id={id}
      onMouseDown={() => setActive(id)}
    >
      <div className="meta">
        <small>{comment ? [comment.author, when(comment.createdAt)].filter(Boolean).join(' · ') : 'New comment'}</small>
        {comment && !editing && (
          <>
            <IconButton icon="pencil" label="Edit comment" onClick={() => setEditing(true)} />
            <IconButton
              icon={comment.resolvedAt ? 'undo' : 'check'}
              label={comment.resolvedAt ? 'Reopen comment' : 'Resolve comment'}
              onClick={() => void act(() => store.resolveComment(id, !comment.resolvedAt))}
            />
            <IconButton icon="bin" label="Delete comment" onClick={remove} />
          </>
        )}
      </div>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <textarea
            ref={field}
            value={text}
            aria-label="Comment"
            placeholder="Write a comment"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                cancel()
              }
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                save()
              }
            }}
          />
          <div className="buttons">
            <button type="button" onClick={cancel}>
              Cancel
            </button>
            <button type="submit" className="primary" title="Ctrl+Enter" disabled={!text.trim()}>
              <Icon name="check" />
              Save
            </button>
          </div>
        </form>
      ) : (
        <p>{comment?.body}</p>
      )}
    </div>
  )
}
