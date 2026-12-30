import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Editor, EditorContent, useEditorState } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { store, type Chapter } from './api'
import { cleanPaste, extensions } from './editing'
import { load, register } from './hub'
import { CharacterPicker } from './CharacterPicker'
import { useApp } from './context'

/** A guess at how tall a text will be, for chapters that are not loaded yet. */
export const roughHeight = (words: number) => words * 3.1

/** One chapter: whose it is, its title, its text. Every view is built from these. */
export function ChapterEditor({ chapter, onActive, autoFocus, tools, onStep }: { chapter: Chapter; onActive: (id: string, editor: Editor) => void; autoFocus?: boolean; tools?: ReactNode; /** The cursor leaves the text at the bottom (1) or top (-1). */ onStep?: (direction: 1 | -1) => boolean }) {
  const { overview, act } = useApp()
  const [editor, setEditor] = useState<Editor | null>(null)
  const [error, setError] = useState('')
  const title = useRef<HTMLTextAreaElement>(null)
  const colour = overview.characters.find((c) => c.id === chapter.characterId)?.colour
  const activate = useRef(onActive)
  activate.current = onActive
  const leave = useRef(onStep)
  leave.current = onStep

  useEffect(() => {
    let cancelled = false
    let close = () => {}
    load(chapter.id).then((content) => {
      if (cancelled) return
      const made = new Editor({
        extensions, content,
        // If the text ever contains something this version can't show, stop. Showing
        // half of it would lead to saving half of it.
        enableContentCheck: true,
        onContentError: ({ error: problem }) => { throw problem },
        editorProps: {
          handleKeyDown: (view, e) => {
            const direction = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
            if (!direction || e.shiftKey || e.ctrlKey || e.altKey || !leave.current || !view.state.selection.empty) return false
            const { $head } = view.state.selection
            const atEdge = direction === 1 ? $head.after(1) === view.state.doc.content.size : $head.before(1) === 0
            return atEdge && view.endOfTextblock(direction === 1 ? 'down' : 'up') && leave.current(direction)
          },
          transformPastedHTML: cleanPaste, attributes: { spellcheck: 'true', 'aria-label': 'Chapter text' } },
        onFocus: ({ editor: focused }) => activate.current(chapter.id, focused as Editor),
      })
      const unregister = register(chapter.id, made)
      close = () => { unregister(); made.destroy() }
      setEditor(made)
      if (autoFocus) activate.current(chapter.id, made)
      if (autoFocus) requestAnimationFrame(() => { if (!made.isDestroyed) (chapter.title || !made.isEmpty ? made.commands.focus() : title.current?.focus()) })
    }).catch((problem) => setError(String(problem.message ?? problem)))
    return () => { cancelled = true; close(); setEditor(null) }
  }, [chapter.id])

  return (
    <article className="chapter" data-chapter={chapter.id} style={{ '--accent': colour } as any}>
      <header>
        <CharacterPicker value={chapter.characterId} onChange={(characterId) => void act(() => store.updateChapter(chapter.id, { characterId }))} />
        {tools}
        <TitleField ref={title} chapter={chapter} onEnter={() => { editor?.view.focus(); editor?.commands.setTextSelection(1) }} />
      </header>
      {error && <p className="problem">This chapter could not be opened, so it is locked to protect it. {error}</p>}
      {/* Hold the space until the text is here. Otherwise the next chapter slides into view, loads too, and so on through the whole book. */}
      {!editor && !error && <div style={{ height: roughHeight(chapter.words) }} />}
      {editor && <><FormatMenu editor={editor} /><EditorContent editor={editor} className="text" /></>}
    </article>
  )
}

export function TitleField({ chapter, onEnter, ref }: { chapter: Chapter; onEnter: () => void; ref?: React.Ref<HTMLTextAreaElement> }) {
  const { act } = useApp()
  const [value, setValue] = useState(chapter.title)
  const [editing, setEditing] = useState(false)
  // While you type, this field is the truth. Otherwise it follows the chapter.
  useEffect(() => { if (!editing) setValue(chapter.title) }, [chapter.title, editing])
  return (
    <textarea ref={ref} className="title" rows={1} value={value} placeholder="Untitled" aria-label="Chapter title"
      onFocus={() => setEditing(true)} onBlur={() => setEditing(false)}
      onChange={(e) => {
        const next = e.target.value.replace(/\n/g, ' ')
        setValue(next)
        void act(() => store.updateChapter(chapter.id, { title: next }))
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter() } }} />
  )
}

/** Appears when text is selected. */
function FormatMenu({ editor }: { editor: Editor }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), heading: e.isActive('heading'), quote: e.isActive('blockquote') }),
  })
  const button = (label: string, title: string, active: boolean, run: () => void) => (
    <button type="button" title={title} aria-label={title} aria-pressed={active} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>
  )
  return (
    <BubbleMenu editor={editor} className="format" options={{ placement: 'top' }}>
      <span className="b">{button('B', 'Bold (Ctrl+B)', on.bold, () => editor.chain().focus().toggleBold().run())}</span>
      <span className="i">{button('I', 'Italic (Ctrl+I)', on.italic, () => editor.chain().focus().toggleItalic().run())}</span>
      <span className="u">{button('U', 'Underline (Ctrl+U)', on.underline, () => editor.chain().focus().toggleUnderline().run())}</span>
      <hr />
      {button('Heading', 'Heading', on.heading, () => editor.chain().focus().toggleHeading({ level: 2 }).run())}
      {button('Quote', 'Quote', on.quote, () => editor.chain().focus().toggleBlockquote().run())}
    </BubbleMenu>
  )
}
