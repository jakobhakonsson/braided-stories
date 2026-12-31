// One half (or all) of the writing area. Shows any view as one long document.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'
import type { Editor } from '@tiptap/react'
import type { Chapter } from './api'
import { Badge } from './Badge'
import { EmptyPage } from './EmptyPage'
import { Board } from './Board'
import { ChapterEditor, roughHeight } from './ChapterEditor'
import { CharactersTab, Profile } from './Characters'
import { useApp } from './context'
import { dragSource, useDropList } from './drag'
import { editorFor } from './hub'
import { Popover } from './Popover'
import { Icon, IconButton } from './ui'
import { chaptersIn, unplaced, viewName, type View } from './views'

export type PaneHandle = { root: HTMLElement | null; scrollTo: (id: string, focus?: boolean, hold?: Hold) => void }
/** Keeps the start of this block at this height in the window, instead of the chapter at the top. */
export type Hold = { block: number; y: number; offset: number }
type Props = {
  view: View
  split: boolean
  focused: boolean
  onFocus: () => void
  onClose: () => void
  onCurrent: (id: string) => void
  onEditor: (editor: Editor) => void
  onEditorGone: (editor: Editor) => void
  /** The chapter picked on the outline, and how to open one from there. */
  current: string | null
  openCharacter: (id: string, aside: boolean) => void
  openChapter: (id: string, aside: boolean) => void
  ref: Ref<PaneHandle>
}

export function Pane({
  view,
  split,
  focused,
  onFocus,
  onClose,
  onCurrent,
  onEditor,
  onEditorGone,
  current,
  openChapter,
  openCharacter,
  ref,
}: Props) {
  const { overview, order, place, unplace, createChapter } = useApp()
  const scroller = useRef<HTMLDivElement>(null)
  const chapters = chaptersIn(view, overview, order)
  const isDocument = view.kind === 'book' || view.kind === 'character'
  const character = view.kind === 'character' ? overview.characters.find((c) => c.id === view.id) : undefined
  const viewKey = JSON.stringify(view)
  const stopChasing = useRef(() => {})
  const aim = useRef<string | null>(null) // the chapter being scrolled to

  const section = (id: string) => scroller.current?.querySelector<HTMLElement>(`[data-section="${id}"]`)

  // Chapters above the target get their real height only as they load, so one jump
  // is not enough: hold the target in place briefly, unless the writer takes over.
  const scrollTo = (id: string, focus = false, hold?: Hold) => {
    stopChasing.current()
    const box = scroller.current
    if (!box) return
    let live = true
    aim.current = id
    const stop = () => {
      live = false
      if (aim.current === id) aim.current = null
      box.removeEventListener('wheel', stop)
      box.removeEventListener('pointerdown', stop)
      window.removeEventListener('keydown', stop)
    }
    stopChasing.current = stop
    box.addEventListener('wheel', stop, { passive: true })
    box.addEventListener('pointerdown', stop)
    window.addEventListener('keydown', stop)
    const until = performance.now() + 700
    let pending = focus
    const chase = () => {
      if (!live) return
      const target = section(id)
      if (target) {
        const block = hold && target.querySelector('.tiptap')?.children[hold.block]
        const gap = !hold
          ? target.getBoundingClientRect().top - box.getBoundingClientRect().top
          : block
            ? block.getBoundingClientRect().top - hold.y
            : target.getBoundingClientRect().top + hold.offset - hold.y
        if (Math.abs(gap) > 1) box.scrollTop += gap
        if (pending && editorFor(id, box)) {
          pending = false
          const title = target.querySelector<HTMLTextAreaElement>('.title:not(.private)')
          if (title) title.focus({ preventScroll: true })
          else editorFor(id, box)!.commands.focus('start', { scrollIntoView: false })
        }
      }
      if (performance.now() < until) requestAnimationFrame(chase)
      else stop()
    }
    const card = box.querySelector<HTMLElement>(`[data-card="${id}"]`)
    if (card) {
      card.scrollIntoView({ block: 'nearest' })
      if (focus) {
        if (!card.querySelector('.title')) card.click() // unfolds it
        requestAnimationFrame(() => card.querySelector<HTMLTextAreaElement>('.title')?.focus())
      }
      return stop()
    }
    chase()
  }
  useImperativeHandle(ref, () => ({ root: scroller.current, scrollTo }))

  useLayoutEffect(() => {
    scroller.current!.scrollTop = 0
    if (isDocument && current) scrollTo(current)
    return () => stopChasing.current()
  }, [viewKey])

  // The chapter you are reading is the last one whose top has passed the upper third.
  const report = useRef(() => {})
  report.current = () => {
    const box = scroller.current
    if (!box || !isDocument) return
    if (aim.current) return onCurrent(aim.current) // a short last chapter never reaches the top
    const line = box.getBoundingClientRect().top + box.clientHeight / 3
    let found = chapters[0]?.id
    for (const c of chapters) {
      const s = section(c.id)
      if (s && s.getBoundingClientRect().top <= line) found = c.id
    }
    if (found) onCurrent(found)
  }
  useEffect(() => {
    report.current()
  }, [viewKey, chapters.map((c) => c.id).join()])

  const step = (from: number, direction: 1 | -1) => {
    const next = chapters[from + direction]
    const editor = next && editorFor(next.id, scroller.current)
    if (!editor) return false
    editor.commands.focus(direction === 1 ? 'start' : 'end')
    return true
  }

  const tools = (c: Chapter) => {
    if (!isDocument) return null
    const at = order.chapterIds.indexOf(c.id)
    if (at < 0 || view.kind !== 'book') return null
    return (
      <div className="tools">
        <IconButton icon="up" label="Move up" disabled={at === 0} onClick={() => place([c.id], order.chapterIds[at - 1])} />
        <IconButton
          icon="down"
          label="Move down"
          disabled={at === order.chapterIds.length - 1}
          onClick={() => place([c.id], order.chapterIds[at + 2] ?? null)}
        />
        <IconButton icon="minus" label="Take out of the book" onClick={() => unplace([c.id])} />
        <span className="icon-button grip" title="Drag to move, for example onto the list on the left" {...dragSource(c.id)}>
          <Icon name="grip" />
        </span>
      </div>
    )
  }

  return (
    <section
      className={`pane ${focused ? 'focused' : ''}`}
      aria-label={viewName(view, overview, order)}
      onFocusCapture={onFocus}
      onPointerDownCapture={onFocus}
    >
      {split && (
        <header className="pane-head">
          <b>{viewName(view, overview, order)}</b>
          <IconButton icon="close" label="Close this side" onClick={onClose} />
        </header>
      )}
      <div className="scroll" ref={scroller} onScroll={() => report.current()}>
        {view.kind === 'book' && <Gap before={chapters[0]?.id ?? null} after={null} first />}
        {view.kind === 'characters' && <CharactersTab open={openCharacter} openChapter={openChapter} />}
        {character && <Profile key={character.id} character={character} />}
        {view.kind === 'board' && <Board current={current} onCurrent={onCurrent} open={openChapter} />}
        {view.kind !== 'board' &&
          chapters.map((c, i) => (
            <div key={c.id} data-section={c.id} className={isDocument ? 'section' : ''}>
              <Lazy words={c.words} root={scroller} eager={!isDocument}>
                <ChapterEditor
                  chapter={c}
                  autoFocus={!isDocument}
                  tools={tools(c)}
                  onStep={isDocument ? (d) => step(i, d) : undefined}
                  onGone={onEditorGone}
                  onActive={(id, editor) => {
                    onEditor(editor)
                    onCurrent(id)
                  }}
                />
              </Lazy>
              {view.kind === 'book' && <Gap before={chapters[i + 1]?.id ?? null} after={c.id} />}
            </div>
          ))}
        {!overview.chapters.length && view.kind === 'book' && (
          <EmptyPage art="book" title="No chapters yet" text="Write the first one, or import what you already have.">
            <button type="button" className="primary" onClick={() => createChapter({ placed: true })}>
              New chapter
            </button>
          </EmptyPage>
        )}
        {!chapters.length && isDocument && (overview.chapters.length > 0 || view.kind !== 'book') && (
          <div className="nothing">
            <p>{view.kind === 'character' ? 'No chapters for this character yet.' : 'No chapters in this book order yet.'}</p>
            <button
              type="button"
              className="primary"
              onClick={() =>
                createChapter(view.kind === 'character' ? { characterId: view.id, placed: false } : { placed: true })
              }
            >
              New chapter
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

/** Loads a chapter's editor only when it comes near the screen. A whole novel at once would be slow. */
function Lazy({
  words,
  root,
  eager,
  children,
}: {
  words: number
  root: React.RefObject<HTMLElement | null>
  eager: boolean
  children: React.ReactNode
}) {
  const [near, setNear] = useState(eager)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (near) return
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true)
      },
      { root: root.current, rootMargin: '1200px 0px' },
    )
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [near])
  return near ? (
    children
  ) : (
    <div ref={box} className="chapter">
      <div style={{ height: roughHeight(words) }} />
    </div>
  )
}

/** The space between two chapters in the book: drop one here, or press + to put one in. */
function Gap({ before, after, first }: { before: string | null; after: string | null; first?: boolean }) {
  const { overview, order, places, place, createChapter } = useApp()
  const drop = useDropList((ids) => place(ids, before))
  const loose = unplaced(overview, order)
  const add = () => createChapter({ placed: true, afterId: after })
  if (first && !before) return null
  return (
    <div className={`gap ${first ? 'first' : ''} ${drop.mark(null)}`} {...drop.zone}>
      <Popover buttonClass="icon-button" label="Put a chapter here" button={<Icon name="plus" />}>
        {(close) => (
          <>
            {!first && (
              <div className="option">
                <button
                  type="button"
                  className="main"
                  onClick={() => {
                    close()
                    add()
                  }}
                >
                  <Icon name="plus" />
                  <span>New chapter</span>
                </button>
              </div>
            )}
            {loose.length > 0 && <h4>Not in the book</h4>}
            {loose.map((c) => (
              <div className="option" key={c.id}>
                <button
                  type="button"
                  className="main"
                  onClick={() => {
                    close()
                    place([c.id], before)
                  }}
                >
                  <Badge id={c.characterId} />
                  <span>{places.get(c.id)?.label}</span>
                </button>
              </div>
            ))}
            {first && !loose.length && <p className="hint">Every chapter is already in the book.</p>}
          </>
        )}
      </Popover>
    </div>
  )
}
