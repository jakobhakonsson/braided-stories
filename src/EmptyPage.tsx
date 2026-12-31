// What an empty page shows: a drawing, what the page is for, and the first thing to do.
// The drawings are Open Doodles by Pablo Stanley (CC0), see build/notices.js. Their colours follow light and dark.
// A page shows another one each time Braid starts or a project opens. Those in
// art/doodles/characters are for the Characters tab, and those in art/doodles/writing for the other pages.
import type { ReactNode } from 'react'
import { bridge } from './api'

type Page = 'start' | 'book' | 'outline' | 'characters'
const DRAWINGS: Record<string, string> = import.meta.glob('./art/doodles/*/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** What each page shows in this window. It stays while you go from tab to tab; a new project loads the window again. */
const shown = new Map<Page, string>()
function drawingFor(page: Page) {
  if (!shown.has(page)) {
    // Not what this page had the last time, and not what another page has now.
    const last = localStorage.getItem(`drawing ${page}`)
    const folder = `/${page === 'characters' ? 'characters' : 'writing'}/`
    const free = Object.keys(DRAWINGS).filter(
      (name) => name.includes(folder) && name !== last && ![...shown.values()].includes(name),
    )
    const name = free[Math.floor(Math.random() * free.length)]
    shown.set(page, name)
    localStorage.setItem(`drawing ${page}`, name)
  }
  return DRAWINGS[shown.get(page)!]
}

export function EmptyPage({
  page,
  title,
  text,
  children,
}: {
  page: Page
  title: string
  text: string
  /** The button. */
  children: ReactNode
}) {
  return (
    <div className="empty-page">
      <div className="art" aria-hidden="true" dangerouslySetInnerHTML={{ __html: drawingFor(page) }} />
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
