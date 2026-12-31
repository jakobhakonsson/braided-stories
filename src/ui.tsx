// Small shared pieces.
import type React from 'react'
import { useEffect, useRef, type ReactNode } from 'react'

const paths: Record<string, string> = {
  sidebar: 'M2.5 3.5h11v9h-11zM6.5 3.5v9',
  menu: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  plus: 'M8 3.5v9M3.5 8h9',
  minus: 'M3.5 8h9',
  close: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
  back: 'M9.5 4.5L6 8l3.5 3.5',
  up: 'M4.5 9.5L8 6l3.5 3.5',
  down: 'M4.5 6.5L8 10l3.5-3.5',
  full: 'M6 2.5H2.5V6M10 2.5h3.5V6M6 13.5H2.5V10M10 13.5h3.5V10',
  bin: 'M3.5 4.5h9M6.5 4.5v-1.5h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5',
  pencil: 'M10.5 3.5l2 2-7 7H3.5v-2z',
  check: 'M3.5 8.5l3 3 6-7',
  undo: 'M5.5 3L2.5 6l3 3M2.5 6h7a4 4 0 0 1 0 8H6',
  redo: 'M10.5 3l3 3-3 3M13.5 6h-7a4 4 0 0 0 0 8H10',
  left: 'M2.5 3.5h11M2.5 6.5h7M2.5 9.5h11M2.5 12.5h7',
  center: 'M2.5 3.5h11M4.5 6.5h7M2.5 9.5h11M4.5 12.5h7',
  right: 'M2.5 3.5h11M6.5 6.5h7M2.5 9.5h11M6.5 12.5h7',
  justify: 'M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h11',
  bullets: 'M6 4h7.5M6 8h7.5M6 12h7.5M2.75 4h.01M2.75 8h.01M2.75 12h.01',
  numbers: 'M6.5 4h7M6.5 8h7M6.5 12h7M2.3 3l1-.5v3.2M2.2 10.2c.3-.8 1.9-.7 1.7.3-.1.6-1.7 1.6-1.7 2.2h1.9',
  sort: 'M3 3v10M7 5.5V13M11 8v5M15 10.5V13',
  steps: 'M4 2.5v1.8c0 4 8 3.4 8 7.4v1.8M4 2.5h.01M12 13.5h.01',
  sun: 'M8 5.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 0 0 0-5.6M8 1.5v1.2M8 13.3v1.2M1.5 8h1.2M13.3 8h1.2M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9',
  moon: 'M13 9.6A5.6 5.6 0 0 1 6.4 3a5.6 5.6 0 1 0 6.6 6.6z',
  import: 'M8 2.5V10M5 7.3l3 2.9 3-2.9M3 9v4.5h10V9',
  export: 'M8 10V2.5M5 5.2l3-2.9 3 2.9M3 9v4.5h10V9',
  comment: 'M2.5 3h11v8h-6l-3 2.5V11h-2z',
  open: 'M9.5 2.5h4v4M13.5 2.5l-6 6M11.5 9.5v4h-9v-9h4',
  grip: 'M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01',
  split: 'M2.5 3.5h11v9h-11zM8 3.5v9',
  scissors: 'M5.5 4a2 2 0 1 1-4 0a2 2 0 0 1 4 0M5.5 12a2 2 0 1 1-4 0a2 2 0 0 1 4 0M13.5 2.7L5.1 10.6M9.9 9.9l3.6 3.4M5.1 5.4L8 8',
  book: 'M8 4.2C6.6 3 4.6 2.7 2.5 2.9v9.6c2.1-.2 4.1.1 5.5 1.3 1.4-1.2 3.4-1.5 5.5-1.3V2.9C11.4 2.7 9.4 3 8 4.2zM8 4.2v9.6',
  people:
    'M6 7.6a2.4 2.4 0 1 0 0-4.8a2.4 2.4 0 0 0 0 4.8M1.8 13.2c0-2.4 1.8-3.9 4.2-3.9s4.2 1.5 4.2 3.9M10.6 3.1a2.3 2.3 0 0 1 0 4.4M12 9.6c1.4.5 2.2 1.8 2.2 3.6',
  board: 'M2.5 2.5h4.5v4.5h-4.5zM9 2.5h4.5v4.5h-4.5zM2.5 9h4.5v4.5h-4.5zM9 9h4.5v4.5h-4.5z',
}
export function Icon({ name }: { name: string }) {
  const dots = name === 'menu' || name === 'grip'
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={dots ? 1.8 : 1.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}

export function IconButton({
  icon,
  label,
  onClick,
  className = '',
  disabled,
}: {
  icon: string
  label: string
  onClick: (e?: React.MouseEvent) => void
  className?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} />
    </button>
  )
}

export function Modal({
  title,
  onClose,
  children,
  className = '',
}: {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // The dialog itself gets the focus, not its first button, which would light up as if chosen.
  useEffect(() => {
    ref.current?.showModal()
    ref.current?.focus()
  }, [])
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`modal ${className}`}
      aria-label={title}
      onClose={onClose}
      onMouseDown={(e) => {
        if (e.target === ref.current) ref.current?.close()
      }}
    >
      <header>
        <h2>{title}</h2>
        <IconButton icon="close" label="Close" onClick={() => ref.current?.close()} />
      </header>
      {children}
    </dialog>
  )
}

export const number = (n: number) => n.toLocaleString()
export const words = (n: number) => `${number(n)} ${n === 1 ? 'word' : 'words'}`
