// What you see after Ctrl+S. It takes no focus, so you can go on writing under it.
import { useEffect, useRef, useState } from 'react'
import { Icon } from './ui'

export type SavedNote = { ok: boolean; at: number }

export function Saved({ note, close }: { note: SavedNote; close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => {
    box.current?.showPopover()
  }, []) // above everything, also above an open dialog
  // Pressing Ctrl+S again only makes it stay longer.
  useEffect(() => {
    setLeaving(false)
    const stay = note.ok ? 4000 : 8000
    const leave = setTimeout(() => setLeaving(true), stay),
      gone = setTimeout(close, stay + 300)
    return () => {
      clearTimeout(leave)
      clearTimeout(gone)
    }
  }, [note])
  return (
    <div
      ref={box}
      popover="manual"
      className={`saved-note ${note.ok ? '' : 'failed'} ${leaving ? 'leaving' : ''}`}
      role={note.ok ? 'status' : 'alert'}
    >
      <span className="mark" aria-hidden="true">
        {note.ok ? <Icon name="check" /> : '!'}
      </span>
      <div>
        <strong>{note.ok ? 'Document saved!' : 'Not saved yet'}</strong>
        <small>
          {note.ok
            ? 'Braid actually saves your progress continuously, so no need to save manually.'
            : 'Braid could not write to the disk. It keeps trying, so please don’t close it yet.'}
        </small>
      </div>
    </div>
  )
}
