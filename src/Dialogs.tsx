// Two ways back: older versions of a chapter, and the chapters you deleted.
import { useEffect, useState } from 'react'
import { Editor, EditorContent } from '@tiptap/react'
import { store, type Chapter, type Version } from './api'
import { readOnlyExtensions } from './editing'
import { editorFor, saveAll } from './hub'
import { Modal, words } from './ui'
import { useApp } from './context'

const when = (at: number) =>
  new Date(at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export function VersionsDialog({ chapter, onClose }: { chapter: Chapter; onClose: () => void }) {
  const { act, toast, places } = useApp()
  const [versions, setVersions] = useState<Version[] | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)

  useEffect(() => {
    void saveAll()
      .then(() => store.versions(chapter.id))
      .then((list) => {
        setVersions(list)
        setChosen(list[0]?.id ?? null)
      })
  }, [chapter.id])
  useEffect(() => {
    if (!chosen) return
    let made: Editor | null = null
    let cancelled = false
    void store.versionContent(chosen).then((content) => {
      if (cancelled) return
      made = new Editor({ extensions: readOnlyExtensions, content, editable: false })
      setEditor(made)
    })
    return () => {
      cancelled = true
      setEditor(null)
      made?.destroy()
    }
  }, [chosen])

  const restore = () =>
    act(async () => {
      const content = await store.versionContent(chosen!)
      await saveAll()
      await store.snapshot(chapter.id) // the text being replaced becomes a version too
      const live = editorFor(chapter.id)
      if (live) live.commands.setContent(content)
      else await store.saveContent(chapter.id, content)
      toast('Older version restored')
      onClose()
    })

  return (
    <Modal
      title={`Older versions of ${chapter.title ? `“${chapter.title}”` : places.get(chapter.id)?.label}`}
      onClose={onClose}
      className="versions"
    >
      {versions?.length === 0 && (
        <p className="hint">
          None yet. While you write, Braid keeps a version every five minutes, and always before a large deletion.
        </p>
      )}
      {!!versions?.length && (
        <div className="split">
          <ul>
            {versions.map((v) => (
              <li key={v.id}>
                <button type="button" aria-current={v.id === chosen} onClick={() => setChosen(v.id)}>
                  {when(v.at)}
                  <small>{words(v.words)}</small>
                </button>
              </li>
            ))}
          </ul>
          <div className="preview">
            <div className="scroll">{editor && <EditorContent editor={editor} className="text" />}</div>
            <footer>
              <span className="hint">The current text is kept as a version too.</span>
              <button type="button" className="primary" onClick={() => void restore()}>
                Restore this version
              </button>
            </footer>
          </div>
        </div>
      )}
    </Modal>
  )
}

export function BinDialog({ onClose, onRestored }: { onClose: () => void; onRestored: (id: string) => void }) {
  const { overview, act, places } = useApp()
  return (
    <Modal title="Deleted chapters" onClose={onClose}>
      {overview.bin.length === 0 ? (
        <p className="hint">Nothing here. Deleted chapters are kept here until you want them back.</p>
      ) : (
        <ul className="bin">
          {overview.bin.map((c) => (
            <li key={c.id}>
              <span>
                {[places.get(c.id)?.label, places.get(c.id)?.note].filter(Boolean).join(' · ')}
                <small>{words(c.words)}</small>
              </span>
              <button
                type="button"
                onClick={() =>
                  void act(async () => {
                    await store.restoreChapter(c.id)
                    onRestored(c.id)
                  })
                }
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
