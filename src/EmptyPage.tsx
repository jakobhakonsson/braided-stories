// What an empty page shows: a drawing, what the page is for, and the first thing to do.
// The drawings are Open Doodles by Pablo Stanley (CC0), see build/notices.js. Their colours follow light and dark.
import type { ReactNode } from 'react'
import start from './art/start.svg?raw'
import book from './art/book.svg?raw'
import outline from './art/outline.svg?raw'
import characters from './art/characters.svg?raw'
import { bridge } from './api'

const ART = { start, book, outline, characters }

export function EmptyPage({
  art,
  title,
  text,
  children,
}: {
  art: keyof typeof ART
  title: string
  text: string
  /** The button. */
  children: ReactNode
}) {
  return (
    <div className="empty-page">
      <div className="art" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ART[art] }} />
      <p className="credit">
        Illustration by{' '}
        <button type="button" title="Opens opendoodles.com in your browser" onClick={() => bridge.showArtist()}>
          Pablo Stanley
        </button>
      </p>
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  )
}

/** The two ways to fill a book without chapters. */
export function FirstChapter({ write }: { write: () => void }) {
  return (
    <div className="first-chapter">
      <button type="button" className="primary" onClick={write}>
        Write new chapter
      </button>
      <button type="button" className="outlined" onClick={() => bridge.importFiles(true)}>
        Import document
      </button>
    </div>
  )
}
