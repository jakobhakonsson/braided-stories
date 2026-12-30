// Small shared pieces.
import type React from 'react'
import { useEffect, useRef, type ReactNode } from 'react'
import type { Chapter } from './api'

const paths: Record<string, string> = {
  sidebar: 'M2.5 3.5h11v9h-11zM6.5 3.5v9',
  menu: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  plus: 'M8 3.5v9M3.5 8h9',
  minus: 'M3.5 8h9',
  close: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
  up: 'M4.5 9.5L8 6l3.5 3.5',
  down: 'M4.5 6.5L8 10l3.5-3.5',
  full: 'M6 2.5H2.5V6M10 2.5h3.5V6M6 13.5H2.5V10M10 13.5h3.5V10',
  bin: 'M3.5 4.5h9M6.5 4.5v-1.5h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5',
  pencil: 'M10.5 3.5l2 2-7 7H3.5v-2z',
  check: 'M3.5 8.5l3 3 6-7',
  open: 'M9.5 2.5h4v4M13.5 2.5l-6 6M11.5 9.5v4h-9v-9h4',
  grip: 'M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01',
  split: 'M2.5 3.5h11v9h-11zM8 3.5v9',
  board: 'M2.5 2.5h4.5v4.5h-4.5zM9 2.5h4.5v4.5h-4.5zM2.5 9h4.5v4.5h-4.5zM9 9h4.5v4.5h-4.5z',
}
export function Icon({ name }: { name: string }) {
  const dots = name === 'menu' || name === 'grip'
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={dots ? 1.8 : 1.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}

export function IconButton({ icon, label, onClick, className = '', disabled }: { icon: string; label: string; onClick: (e?: React.MouseEvent) => void; className?: string; disabled?: boolean }) {
  return (
    <button type="button" className={`icon-button ${className}`} title={label} aria-label={label} onClick={onClick} disabled={disabled}>
      <Icon name={icon} />
    </button>
  )
}

export function Modal({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className={`modal ${className}`} aria-label={title} onClose={onClose} onMouseDown={(e) => { if (e.target === ref.current) ref.current?.close() }}>
      <header><h2>{title}</h2><IconButton icon="close" label="Close" onClick={() => ref.current?.close()} /></header>
      {children}
    </dialog>
  )
}

export const titleOf = (chapter?: Chapter) => chapter?.title.trim() || 'Untitled'
export const number = (n: number) => n.toLocaleString()
export const words = (n: number) => `${number(n)} ${n === 1 ? 'word' : 'words'}`
