// The bar at the bottom: how many words, whether everything is saved, and the size of the page.
import { useSyncExternalStore } from 'react'
import { bridge, type Chapter } from './api'
import { useApp } from './context'
import { stepZoom, ZOOMS } from './format'
import { saveState } from './hub'
import { Popover } from './Popover'
import { Icon, IconButton, number, words } from './ui'
import { UpdateButton } from './UpdateButton'
import type { View } from './views'

type Props = {
  chapter?: Chapter
  view: View
  /** The chapters in this view. */
  shown: Chapter[]
  writing: boolean
  fullScreen: boolean
  zoom: number
  setZoom: (zoom: number) => void
  fitWidth: () => void
}

const sum = (chapters: Chapter[]) => chapters.reduce((n, c) => n + c.words, 0)

/** This chapter, this document, everything. Only the first says "words"; after that it is clear. */
function counts({ chapter, view, shown }: Props, all: Chapter[]) {
  const list: [number, string][] = []
  if (chapter) list.push([chapter.words, ''])
  if (view.kind === 'character') list.push([sum(shown), ' in this document'])
  if (view.kind === 'book' || view.kind === 'board') list.push([sum(shown), ' in this book'])
  list.push([sum(all), ' in total'])
  return list.map(([n, where], i) => (i ? number(n) : words(n)) + where)
}

export function StatusBar(props: Props) {
  const { writing, fullScreen, zoom, setZoom, fitWidth } = props
  const { overview } = useApp()
  const saving = useSyncExternalStore(saveState.subscribe, saveState.get)
  const size = (close: () => void, name: string, choose: () => void, chosen = false) => (
    <div className="option" key={name}>
      <button
        type="button"
        className="main"
        onClick={() => {
          close()
          choose()
        }}
      >
        <span>{name}</span>
        {chosen && <Icon name="check" />}
      </button>
    </div>
  )
  return (
    <footer className="status">
      <UpdateButton />
      {saving === 'failed' ? (
        <strong role="alert">Not saved. Braid keeps trying; don’t close it yet.</strong>
      ) : (
        <>
          {counts(props, overview.chapters).map((text, i) => (
            <span key={i}>{text}</span>
          ))}
          <span className="saved">{saving === 'saved' ? 'Saved' : 'Saving…'}</span>
        </>
      )}
      {writing && (
        <span className="zoom">
          <IconButton icon="minus" label="Smaller page (Ctrl+-)" onClick={() => setZoom(stepZoom(zoom, -1))} />
          <Popover buttonClass="percent" label="Zoom" button={`${Math.round(zoom * 100)}%`}>
            {(close) => (
              <>
                {size(close, 'Fit page width', fitWidth)}
                {ZOOMS.map((z) => size(close, `${Math.round(z * 100)}%`, () => setZoom(z), z === zoom))}
              </>
            )}
          </Popover>
          <IconButton icon="plus" label="Larger page (Ctrl++)" onClick={() => setZoom(stepZoom(zoom, 1))} />
        </span>
      )}
      <IconButton
        icon="full"
        label={fullScreen ? 'Leave full screen (Esc)' : 'Full screen (F11)'}
        onClick={() => bridge.toggleFullScreen()}
      />
    </footer>
  )
}
