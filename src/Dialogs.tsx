// Two ways back: older versions of a chapter, and the chapters you deleted. And the question before a character goes.
import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { Editor, EditorContent } from '@tiptap/react'
import { store, type Chapter, type Character, type Version } from './api'
import { readOnlyExtensions } from './editing'
import { editorFor, saveAll } from './hub'
import { SelectAll } from './SelectAll'
import { Modal, number, words } from './ui'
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
  const [picked, setPicked] = useState<string[]>([])
  const ids = overview.bin.map((c) => c.id),
    chosen = picked.filter((id) => ids.includes(id))
  const restore = (which: string[]) =>
    void act(async () => {
      for (const id of which) {
        await store.restoreChapter(id)
        onRestored(id)
      }
    })
  return (
    <Modal title="Deleted chapters" onClose={onClose}>
      {!ids.length ? (
        <p className="hint">Nothing here. Deleted chapters are kept here until you want them back.</p>
      ) : (
        <>
          {ids.length > 1 && (
            <div className="choose">
              <span>
                {chosen.length ? `${chosen.length} of ` : ''}
                {ids.length} chapters
              </span>
              <SelectAll all={chosen.length === ids.length} set={(on) => setPicked(on ? ids : [])} />
            </div>
          )}
          <ul className="bin">
            {overview.bin.map((c) => (
              <li key={c.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={chosen.includes(c.id)}
                    onChange={(e) => setPicked(e.target.checked ? [...chosen, c.id] : chosen.filter((id) => id !== c.id))}
                  />
                  <span>
                    {[places.get(c.id)?.label, places.get(c.id)?.note].filter(Boolean).join(' · ')}
                    <small>{words(c.words)}</small>
                  </span>
                </label>
                <button type="button" onClick={() => restore([c.id])}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
          {chosen.length > 0 && (
            <footer>
              <span />
              <button type="button" className="primary" onClick={() => restore(chosen)}>
                Restore {chosen.length} {chosen.length === 1 ? 'chapter' : 'chapters'}
              </button>
            </footer>
          )}
        </>
      )}
    </Modal>
  )
}

/** How a name is compared with what was typed: capitals and spaces do not matter. */
const plain = (name: string) => name.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()

/** Says what goes with the character before it does. If that is any text, you type the name first, so it cannot happen by accident. */
export function DeleteCharacterDialog({
  character: { id, name },
  onClose,
  onDelete,
}: {
  character: Character
  onClose: () => void
  onDelete: () => void
}) {
  const { overview, order } = useApp()
  const theirs = overview.chapters.filter((c) => c.characterId === id)
  const placed = theirs.filter((c) => order.chapterIds.includes(c.id)).length
  const chapters = `${number(theirs.length)} ${theirs.length === 1 ? 'chapter' : 'chapters'}`
  const written = words(theirs.reduce((n, c) => n + c.words, 0))
  const them = theirs.length === 1 ? 'it' : 'them'
  const [typed, setTyped] = useState('')
  const sure = !theirs.length || plain(typed) === plain(name)
  const start = useRef<HTMLElement>(null)
  useEffect(() => start.current?.focus(), []) // the field for the name, or else Cancel
  return (
    <Modal title={`Delete ${name}?`} onClose={onClose} className="question">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (sure) onDelete()
        }}
      >
        <div className="body">
          {theirs.length ? (
            <>
              <p>
                This also deletes {name}’s <b>{chapters}</b> ({written}).{' '}
                {placed === 0
                  ? 'None of the text is in the book.'
                  : placed === theirs.length
                    ? `${theirs.length === 1 ? 'It is' : 'All of them are'} in the book.`
                    : `${number(placed)} of them ${placed === 1 ? 'is' : 'are'} in the book.`}
              </p>
              <p className="hint">
                You find {them} under View, Deleted chapters. Restoring {theirs.length === 1 ? 'it' : 'one'} also brings back{' '}
                {name}.
              </p>
              <label>
                To delete {name} and {them === 'it' ? 'the chapter' : 'the chapters'}, type <b>{name}</b> here:
                <input
                  ref={start as React.Ref<HTMLInputElement>}
                  value={typed}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => setTyped(e.target.value)}
                />
              </label>
            </>
          ) : (
            <p>{name} has no chapters.</p>
          )}
        </div>
        <footer>
          <button type="button" ref={theirs.length ? undefined : (start as React.Ref<HTMLButtonElement>)} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!sure}>
            Delete {name}
            {theirs.length > 0 && ` and ${chapters}`}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
