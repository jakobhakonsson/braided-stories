// What you do with a proofreader's suggestions: the small bubble at the selected one, the bar at the
// bottom that leads from one to the next, and the list of those that no longer fit.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { useApp } from './context'
import { Popover } from './Popover'
import type { Placed } from './proofreading'
import { around } from './suggestions'
import { Icon, IconButton, Modal } from './ui'

const day = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })
const LOOKS: Record<string, string> = { b: 'bold', i: 'italic', u: 'underlined', s: 'struck out' }
/** What cannot be seen in the text itself. */
function inWords({ suggestion: { runs, was, look } }: Placed) {
  if (runs) return ''
  const names = (letters: string[]) => letters.map((l) => LOOKS[l]).join(' and ')
  const more = [...look].filter((l) => !was.includes(l)),
    less = [...was].filter((l) => !look.includes(l))
  return [more.length && `Make this ${names(more)}`, less.length && `No longer ${names(less)}`].filter(Boolean).join('. ')
}

export function SuggestionBubble({ editor, chapterId }: { editor: Editor; chapterId: string }) {
  const { suggesting } = useApp()
  const placed = suggesting.shown
    ? suggesting.open.find((p) => p.suggestion.id === suggesting.active && p.suggestion.chapterId === chapterId)
    : undefined
  const box = useRef<HTMLDivElement>(null)
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!placed) return
    const again = () => redraw((n) => n + 1)
    const watch = new ResizeObserver(again)
    watch.observe(editor.view.dom)
    editor.on('transaction', again)
    return () => {
      watch.disconnect()
      editor.off('transaction', again)
    }
  }, [editor, placed?.suggestion.id])
  // Right below the last line of it, inside the page
  useLayoutEffect(() => {
    const bubble = box.current
    if (!bubble || !placed) return
    const parts = [...editor.view.dom.querySelectorAll(`[data-suggestion="${placed.suggestion.id}"]`)]
    const rects = parts.flatMap((p) => [...p.getClientRects()]).filter((r) => r.width)
    bubble.hidden = !rects.length
    if (!rects.length) return
    const sheet = bubble.parentElement!.getBoundingClientRect()
    const last = rects.reduce((a, b) => (b.bottom > a.bottom ? b : a))
    bubble.style.top = `${last.bottom - sheet.top + 6}px`
    bubble.style.left = `${Math.max(8, Math.min(last.left - sheet.left, sheet.width - bubble.offsetWidth - 8))}px`
  })
  if (!placed) return null
  const { suggestion } = placed
  const words = inWords(placed)
  return (
    // The buttons leave the cursor where it is
    <div
      className="suggestion"
      ref={box}
      role="group"
      aria-label={`Suggestion by ${suggestion.author}`}
      onMouseDown={(e) => e.preventDefault()}
    >
      <span>
        {words && <b>{words}</b>}
        <small>
          {suggestion.author} · {day(suggestion.at)}
        </small>
      </span>
      <button type="button" onClick={() => suggesting.accept(suggestion.id, editor)}>
        <Icon name="check" />
        Accept
      </button>
      <button type="button" onClick={() => suggesting.reject([suggestion.id])}>
        <Icon name="close" />
        Reject
      </button>
    </div>
  )
}

export function SuggestionBar({ chapterId }: { chapterId: string | null }) {
  const { suggesting, places } = useApp()
  const { open, lost, active, step } = suggesting
  const [listing, setListing] = useState(false)
  if (!suggesting.shown || (!open.length && !lost.length)) return null
  const at = open.findIndex((p) => p.suggestion.id === active)
  const here = open.filter((p) => p.suggestion.chapterId === chapterId).map((p) => p.suggestion.id)
  const all = open.map((p) => p.suggestion.id)
  const entry = (close: () => void, label: string, count: number, onClick: () => void) =>
    count > 0 && (
      <div className="option">
        <button
          type="button"
          className="main"
          onClick={() => {
            close()
            onClick()
          }}
        >
          <span>{label}</span>
          <small>{count}</small>
        </button>
      </div>
    )
  const others = all.length > here.length
  return (
    <>
      <div className="selection-bar suggestion-bar" role="toolbar" aria-label="Suggestions">
        <b role="status">
          {at >= 0 ? `${at + 1} of ` : ''}
          {open.length} {open.length === 1 ? 'suggestion' : 'suggestions'}
        </b>
        {open.length > 0 && (
          <>
            <IconButton icon="up" label="Previous suggestion" onClick={() => step(-1)} />
            <IconButton icon="down" label="Next suggestion" onClick={() => step(1)} />
          </>
        )}
        {lost.length > 0 && (
          <button type="button" onClick={() => setListing(true)}>
            {lost.length} no longer {lost.length === 1 ? 'fits' : 'fit'}…
          </button>
        )}
        {open.length > 0 && (
          <Popover buttonClass="icon-button" label="Accept or reject several" button={<Icon name="menu" />}>
            {(close) => (
              <>
                {entry(close, 'Accept all in this chapter', here.length, () => suggesting.acceptMany(here))}
                {entry(close, 'Reject all in this chapter', here.length, () => suggesting.reject(here))}
                {others && here.length > 0 && <hr />}
                {others && entry(close, 'Accept all in every chapter', all.length, () => suggesting.acceptMany(all))}
                {others && entry(close, 'Reject all in every chapter', all.length, () => suggesting.reject(all))}
              </>
            )}
          </Popover>
        )}
        <IconButton icon="close" label="Hide suggestions" onClick={() => suggesting.setShown(false)} />
      </div>
      {listing && lost.length > 0 && (
        <Modal title="Suggestions that no longer fit" onClose={() => setListing(false)} className="wide">
          <div className="body lost">
            <p className="hint">
              You have changed these words since you sent the text. This is how it was, so you can see for yourself what still
              applies.
            </p>
            <ul>
              {lost.map((p) => (
                <li key={p.suggestion.id}>
                  <div>
                    <small>
                      {places.get(p.suggestion.chapterId)?.label} · {p.suggestion.author}
                    </small>
                    <p>
                      {around(p.suggestion)[0]}
                      {p.suggestion.old && <s>{p.suggestion.old}</s>}
                      {p.suggestion.runs && <ins>{p.suggestion.runs.map((r) => r.text).join('')}</ins>}
                      {around(p.suggestion)[1]}
                      {!p.suggestion.runs && <small> ({inWords(p)})</small>}
                    </p>
                  </div>
                  <button type="button" onClick={() => suggesting.reject([p.suggestion.id])}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Modal>
      )}
    </>
  )
}
