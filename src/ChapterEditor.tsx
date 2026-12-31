// One chapter as you write in it: whose it is, its title, and the text in a Tiptap editor. The book,
// a character's document and a single chapter are all made of these, stacked under each other.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { accent } from './colours'
import { Editor, EditorContent } from '@tiptap/react'
import { store, type Chapter } from './api'
import { cleanPaste, extensions } from './editing'
import { load, register } from './hub'
import { CommentLayer } from './CommentLayer'
import { CommentHighlights } from './comments'
import { Spelling } from './spelling'
import { Suggestions } from './suggestions'
import { SuggestionBubble } from './SuggestionBar'
import { CharacterPicker } from './CharacterPicker'
import { chapterLines, textOf } from './splitting'
import { useApp } from './context'
import { withChapter } from './views'

/** A guess at how tall a text will be, for chapters that are not loaded yet. */
export const roughHeight = (words: number) => `calc(var(--z) * ${Math.round(words * 1.5)}px)`

/** One chapter: whose it is, its title, its text. Every view is built from these. */
export function ChapterEditor({
  chapter,
  onActive,
  onGone,
  autoFocus,
  tools,
  onStep,
}: {
  chapter: Chapter
  onActive: (id: string, editor: Editor) => void
  onGone: (editor: Editor) => void
  autoFocus?: boolean
  tools?: ReactNode
  /** The cursor leaves the text at the bottom (1) or top (-1). */ onStep?: (direction: 1 | -1) => boolean
}) {
  const { overview, act, commenting, suggesting, places, splitHere } = useApp()
  const { own, book, owner } = places.get(chapter.id)!
  const [editor, setEditor] = useState<Editor | null>(null)
  const [error, setError] = useState('')
  const title = useRef<HTMLTextAreaElement>(null)
  const colour = overview.characters.find((c) => c.id === chapter.characterId)?.colour
  const activate = useRef(onActive)
  activate.current = onActive
  const clicked = useRef(commenting.setActive)
  clicked.current = commenting.setActive
  const pick = useRef(suggesting.setActive)
  pick.current = suggesting.setActive
  const gone = useRef(onGone)
  gone.current = onGone
  const leave = useRef(onStep)
  leave.current = onStep
  const splitting = useRef(splitHere)
  splitting.current = splitHere

  useEffect(() => {
    let cancelled = false
    let close = () => {}
    load(chapter.id)
      .then((content) => {
        if (cancelled) return
        const made = new Editor({
          extensions: [
            ...extensions,
            Spelling,
            CommentHighlights.configure({ onClick: (id) => clicked.current(id) }),
            Suggestions.configure({ chapterId: chapter.id, onClick: (id) => pick.current(id) }),
          ],
          content,
          // If the text ever contains something this version can't show, stop. Showing
          // half of it would lead to saving half of it.
          enableContentCheck: true,
          onContentError: ({ error: problem }) => {
            throw problem
          },
          editorProps: {
            handleKeyDown: (view, e) => {
              if (e.key === 'Enter' && e.ctrlKey && !e.shiftKey && !e.altKey) {
                splitting.current(made as Editor)
                return true
              }
              const direction = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
              if (!direction || e.shiftKey || e.ctrlKey || e.altKey || !leave.current || !view.state.selection.empty) return false
              const { $head } = view.state.selection
              const atEdge = direction === 1 ? $head.after(1) === view.state.doc.content.size : $head.before(1) === 0
              return atEdge && view.endOfTextblock(direction === 1 ? 'down' : 'up') && leave.current(direction)
            },
            transformPastedHTML: cleanPaste,
            attributes: { spellcheck: 'false', 'aria-label': 'Chapter text' },
          },
          onFocus: ({ editor: focused }) => activate.current(chapter.id, focused as Editor),
        })
        const unregister = register(chapter.id, made)
        close = () => {
          unregister()
          gone.current(made)
          made.destroy()
        }
        setEditor(made)
        if (autoFocus) activate.current(chapter.id, made)
        if (autoFocus)
          requestAnimationFrame(() => {
            if (!made.isDestroyed)
              chapter.characterId || chapter.title || !made.isEmpty ? made.commands.focus() : title.current?.focus()
          })
      })
      .catch((problem) => setError(String(problem.message ?? problem)))
    return () => {
      cancelled = true
      close()
      setEditor(null)
    }
  }, [chapter.id])

  return (
    <article className={`chapter ${chapter.characterId ? 'owned' : ''}`} data-chapter={chapter.id} style={accent(colour)}>
      <header>
        <CharacterPicker
          value={chapter.characterId}
          onChange={(characterId) => void act(() => store.updateChapter(chapter.id, { characterId }))}
        />
        <small className="where">
          {[book ? `Chapter ${book} in the book` : 'Not in the book', own && `${owner}’s chapter ${own}`]
            .filter(Boolean)
            .join(' · ')}
        </small>
        {tools}
        <TitleField
          ref={title}
          chapter={chapter}
          onEnter={() => {
            editor?.view.focus()
            editor?.commands.setTextSelection(1)
          }}
        />
      </header>
      {editor && <SplitHint editor={editor} id={chapter.id} />}
      {error && <p className="problem">This chapter could not be opened, so it is locked to protect it. {error}</p>}
      {/* Hold the space until the text is here. Otherwise the next chapter slides into view, loads too, and so on through the whole book. */}
      {!editor && !error && <div style={{ height: roughHeight(chapter.words) }} />}
      {editor && <EditorContent editor={editor} className="text" />}
      {editor && <CommentLayer editor={editor} chapterId={chapter.id} />}
      {editor && <SuggestionBubble editor={editor} chapterId={chapter.id} />}
    </article>
  )
}

export function TitleField({
  chapter,
  onEnter,
  ref,
}: {
  chapter: Chapter
  onEnter: () => void
  ref?: React.Ref<HTMLTextAreaElement>
}) {
  const { keep } = useApp()
  const [value, setValue] = useState(chapter.title)
  const [editing, setEditing] = useState(false)
  // While you type, this field is the truth. Otherwise it follows the chapter.
  useEffect(() => {
    if (!editing) setValue(chapter.title)
  }, [chapter.title, editing])
  return (
    <textarea
      ref={ref}
      className={`title ${chapter.characterId ? 'private' : ''}`}
      rows={1}
      value={value}
      placeholder={chapter.characterId ? 'Working title, only for you' : 'Untitled'}
      aria-label={chapter.characterId ? 'Working title' : 'Chapter title'}
      onFocus={() => setEditing(true)}
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        const next = e.target.value.replace(/\n/g, ' ')
        setValue(next)
        keep(
          `title ${chapter.id}`,
          () => store.updateChapter(chapter.id, { title: next }),
          withChapter(chapter.id, { title: next }),
        )
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          onEnter()
        }
      }}
    />
  )
}

/** Offers to cut a text that has several chapters in it. Say no once and it stays away. */
function SplitHint({ editor, id }: { editor: Editor; id: string }) {
  const { suggestSplit } = useApp()
  const key = 'no-split/' + id
  const [no, setNo] = useState(() => !!localStorage.getItem(key))
  const [lines, setLines] = useState<string[]>([])
  useEffect(() => {
    if (no) return
    let timer: ReturnType<typeof setTimeout>
    const look = () => {
      const doc = editor.getJSON()
      const at = chapterLines(doc)
      setLines(at.some((p) => p > 0) ? at.map((p) => textOf(doc.content![p]).trim()) : [])
    }
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(look, 400)
    }
    look()
    editor.on('transaction', later)
    return () => {
      clearTimeout(timer)
      editor.off('transaction', later)
    }
  }, [editor, no])
  if (no || !lines.length) return null
  return (
    <div className="split-hint" role="status">
      <span>
        {lines.length === 1
          ? `“${lines[0]}” looks like the start of a chapter.`
          : `This text seems to hold ${lines.length} chapters.`}
      </span>
      <button type="button" onClick={() => suggestSplit(id)}>
        Split…
      </button>
      <button
        type="button"
        onClick={() => {
          localStorage.setItem(key, '1')
          setNo(true)
        }}
      >
        No
      </button>
    </div>
  )
}
