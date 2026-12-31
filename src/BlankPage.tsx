// The Book tab when there are no chapters at all: an empty page you can type on straight away.
// Opening it changes nothing. The first letter makes the first chapter. That takes a moment, so you
// go on typing here until the chapter's own editor is ready, which then takes over text and cursor.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Editor, EditorContent } from '@tiptap/react'
import { store } from './api'
import { useApp } from './context'
import { cleanPaste, extensions } from './editing'
import { blanks, editorFor } from './hub'

export function BlankPage({
  scroller,
  focus,
  onBusy,
}: {
  scroller: RefObject<HTMLElement | null>
  focus: boolean
  /** True from the first letter until the chapter has taken over. This page has to stay until then. */
  onBusy: (busy: boolean) => void
}) {
  const { overview, order, act } = useApp()
  const [editor, setEditor] = useState<Editor | null>(null)
  const orderId = useRef(order.id)
  orderId.current = order.id
  const run = useRef(act)
  run.current = act

  useEffect(() => {
    let gone = false
    let making: Promise<boolean> | null = null
    let id: string | null = null
    let sent = '' // the text the chapter was made with

    /** Resolves once the text is safe with its chapter, or with false if that could not be made. */
    const start = () => (making ??= made.isDestroyed || made.isEmpty ? null : make()) ?? Promise.resolve(true)
    const make = async () => {
      onBusy(true)
      const content = made.getJSON()
      sent = JSON.stringify(content)
      await run.current(async () => {
        id = await store.createChapter({ orderId: orderId.current, content })
      })
      if (!id) {
        // It could not be made, and you have been told. The text stays here, and the next letter tries again.
        making = null
        if (!gone) onBusy(false)
        return false
      }
      if (!gone) await new Promise<void>((done) => handOver(done))
      else if (JSON.stringify(last) !== sent) await store.saveContent(id, last)
      return true
    }
    const handOver = (done: () => void) => {
      if (gone) return done()
      const chapter = editorFor(id!, scroller.current)
      if (!chapter || made.view.composing) return void setTimeout(() => handOver(done), 10)
      const { from, to } = made.state.selection
      const focused = made.isFocused
      const text = made.getJSON()
      if (JSON.stringify(text) !== sent) chapter.commands.setContent(text)
      sent = JSON.stringify(text)
      chapter.commands.setTextSelection({ from, to })
      if (focused) chapter.view.focus()
      onBusy(false)
      done()
    }

    const made = new Editor({
      extensions,
      editorProps: { transformPastedHTML: cleanPaste, attributes: { spellcheck: 'false', 'aria-label': 'Chapter text' } },
      onUpdate: () => void start(),
    })
    let last = made.getJSON()
    blanks.add(start) // closing Braid waits for it
    setEditor(made)
    return () => {
      gone = true
      last = made.getJSON()
      // You left before the chapter took over: what you typed since goes along.
      if (id && JSON.stringify(last) !== sent) {
        const chapter = editorFor(id)
        if (chapter) chapter.commands.setContent(last)
        else void store.saveContent(id, last)
      }
      made.destroy()
      onBusy(false)
      void Promise.resolve(making).finally(() => blanks.delete(start))
    }
  }, [])

  // Only once it is on the page: before that, the cursor would go nowhere.
  useEffect(() => {
    if (focus) editor?.view.focus()
  }, [editor])

  return (
    <div className={`section blank-page ${overview.chapters.length ? 'leaving' : ''}`}>
      <article className="chapter">
        {/* Holds the place of the title, so that the text stays where it is when the chapter appears. */}
        <textarea className="title" rows={1} disabled aria-hidden="true" />
        {editor && <EditorContent editor={editor} className="text" />}
      </article>
    </div>
  )
}
