// Shows how each file would be cut into chapters, before anything is added to the book.
import { useMemo, useState } from 'react'
import { store } from './api'
import { useApp } from './context'
import { bestSplit, doubtful, missingWords, splitDocument, toElements, type ImportFile, type Split } from './importing'
import { noteFrom } from './splitting'
import { Info } from './Info'
import { SelectAll } from './SelectAll'
import { Modal, words } from './ui'
import type { View } from './views'

const WAYS: [Split, string][] = [
  ['headings', 'At headings'],
  ['chapterLines', 'At lines like “Chapter 1” or “7”'],
  ['pageBreaks', 'At page breaks'],
  ['none', 'Don’t split'],
]

type Props = {
  files: ImportFile[]
  /** Whether to suggest putting the chapters in the book. The checkbox still decides. */
  placed: boolean
  onClose: () => void
  show: (view: View) => void
}

export function ImportDialog({ files, placed: suggested, onClose, show }: Props) {
  const { overview, order, act, toast } = useApp()
  const parsed = useMemo(
    () =>
      files.map((file) => {
        if (file.kind === 'error') return { file, error: file.error }
        try {
          const box = toElements(file)
          return { file, box, best: bestSplit(box) }
        } catch (e: any) {
          return { file, error: e.message as string }
        }
      }),
    [files],
  )
  const guess = (name: string) => {
    const lower = name.toLowerCase()
    return overview.characters.find((c) => lower.includes(c.name.toLowerCase()))?.name ?? name.replace(/[_-]+/g, ' ').trim()
  }
  const uncut = (box?: HTMLElement, how?: Split) => new Set(box && how ? doubtful(box, how) : [])
  const [choices, setChoices] = useState(() =>
    parsed.map((p) => ({
      character: guess(p.file.name),
      split: p.best ?? ('none' as Split),
      skip: new Set<number>(),
      whole: uncut(p.box, p.best),
    })),
  )
  const [placed, setPlaced] = useState(suggested)
  const drafts = useMemo(
    () => parsed.map((p, i) => (p.box ? splitDocument(p.box, choices[i].split, p.file.name, choices[i].whole) : [])),
    [parsed, choices.map((c) => `${c.split} ${[...c.whole]}`).join()],
  )
  const missing = useMemo(() => parsed.map((p, i) => (p.box ? missingWords(p.file, drafts[i]) : null)), [drafts])
  const change = (i: number, fields: Partial<(typeof choices)[number]>) =>
    setChoices((all) => all.map((c, k) => (k === i ? { ...c, ...fields } : c)))
  const chosen = drafts.map((list, i) => list.filter((d) => !choices[i].skip.has(d.at)))
  const count = chosen.flat().length,
    total = drafts.flat().length
  const skipAll = (i: number, on: boolean) => new Set(on ? [] : drafts[i].map((d) => d.at))

  /** The chapters of a file, with the places in between where it is not cut. */
  const rows = (i: number) =>
    [...drafts[i].map((d, k) => ({ d, k, at: d.at })), ...[...choices[i].whole].map((at) => ({ d: null, k: 0, at }))].sort(
      (a, b) => a.at - b.at,
    )

  const run = () =>
    act(async () => {
      const ids = await store.importChapters(
        chosen
          .map((chapters, i) => ({
            character: choices[i].character,
            chapters: chapters.map(({ title, content, comments }) => ({
              title: choices[i].character.trim() ? noteFrom(title, choices[i].character) : title,
              content,
              comments,
            })),
          }))
          .filter((f) => f.chapters.length),
        placed ? order.id : null,
      )
      toast(`Imported ${count} ${count === 1 ? 'chapter' : 'chapters'}`)
      // Show what just came in, instead of whatever was open before.
      const now = await store.overview()
      const first = now.chapters.find((c) => c.id === ids[0])
      show(
        placed
          ? { kind: 'book' }
          : first?.characterId
            ? { kind: 'character', id: first.characterId }
            : { kind: 'chapter', id: ids[0] },
      )
      onClose()
    })

  return (
    <Modal title="Import" onClose={onClose} className="wide">
      <div className="body">
        {drafts.filter((list) => list.length).length > 1 && (
          <div className="choose">
            <span>
              {count} of {total} chapters from {files.length} files
            </span>
            <SelectAll
              all={count === total}
              set={(on) => setChoices((all) => all.map((c, i) => ({ ...c, skip: skipAll(i, on) })))}
            />
          </div>
        )}
        {parsed.map((p, i) => (
          <section key={i} className="import-file">
            <h3>{p.file.name}</h3>
            {p.error ? (
              <p className="problem">{p.error}</p>
            ) : (
              <>
                <div className="fields">
                  <label>
                    Character
                    <input
                      value={choices[i].character}
                      list="characters"
                      placeholder="No character"
                      spellCheck={false}
                      onChange={(e) => change(i, { character: e.target.value })}
                    />
                  </label>
                  <div className="split-way">
                    <label>
                      Split into chapters
                      <select
                        aria-label="Split into chapters"
                        value={choices[i].split}
                        onChange={(e) => {
                          const split = e.target.value as Split
                          change(i, { split, skip: new Set(), whole: uncut(p.box, split) })
                        }}
                      >
                        {WAYS.map(([value, text]) => (
                          <option key={value} value={value}>
                            {text}
                          </option>
                        ))}
                      </select>
                    </label>
                    {i === parsed.findIndex((other) => !other.error) && (
                      <Info id="split" label="About splitting into chapters" beside>
                        <b>Automatic chapters</b>
                        Braid looks for headings, lines like “Chapter 1” or “7”, and page breaks, and cuts the document there.
                        Check the list, and choose another way here if it is wrong.
                      </Info>
                    )}
                  </div>
                </div>
                {drafts[i].some((d) => d.comments.length) && (
                  <p className="hint">Comments: {drafts[i].reduce((n, d) => n + d.comments.length, 0)}. They come along.</p>
                )}
                {p.file.kind === 'html' && p.file.tracked && (
                  <p className="hint">
                    This file has suggested changes in it. They are imported as if you had accepted them. If it is a text you
                    exported for suggestions, choose File, “Open file with suggestions…” instead.
                  </p>
                )}
                {p.file.notes && (
                  <p className="hint">This file has footnotes. Their text ends up at the end of the last chapter.</p>
                )}
                {drafts[i].length > 1 && (
                  <div className="choose">
                    <span>
                      {chosen[i].length} of {drafts[i].length} chapters
                    </span>
                    <SelectAll all={chosen[i].length === drafts[i].length} set={(on) => change(i, { skip: skipAll(i, on) })} />
                  </div>
                )}
                <ul>
                  {rows(i).map(({ d, k, at }) =>
                    !d ? (
                      <li key={at} className="uncut">
                        <span>“{p.box!.children[at].textContent!.trim().slice(0, 60) || 'Page break'}” stays in the text</span>
                        <button
                          type="button"
                          onClick={() => {
                            const whole = new Set(choices[i].whole)
                            whole.delete(at)
                            change(i, { whole })
                          }}
                        >
                          Cut here
                        </button>
                      </li>
                    ) : (
                      <li key={at}>
                        <label>
                          <input
                            type="checkbox"
                            checked={!choices[i].skip.has(d.at)}
                            onChange={() => {
                              const skip = new Set(choices[i].skip)
                              if (!skip.delete(d.at)) skip.add(d.at)
                              change(i, { skip })
                            }}
                          />
                          <span>
                            <b>{d.title || 'Untitled'}</b>
                            <small>{d.start}</small>
                          </span>
                          <small>{d.words ? words(d.words) : 'Only a title'}</small>
                        </label>
                        {k > 0 && (
                          <button
                            type="button"
                            className="quiet"
                            title="Not a new chapter: keep it with the text above"
                            onClick={() => change(i, { whole: new Set([...choices[i].whole, d.at]) })}
                          >
                            Don’t cut here
                          </button>
                        )}
                      </li>
                    ),
                  )}
                </ul>
                {!!p.file.left && (
                  <p className="hint">Comments in OpenOffice files do not come along. This file has {p.file.left}.</p>
                )}
                {missing[i] !== null && (
                  <p className="problem" role="alert">
                    Some text of this file is not in the list above{missing[i] && <>, for example “{missing[i]}…”</>}. Please
                    compare it with the original, and keep that file.
                  </p>
                )}
                {!drafts[i].length && <p className="hint">No text found in this file.</p>}
              </>
            )}
          </section>
        ))}
        <datalist id="characters">
          {overview.characters.map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>
      </div>
      <footer>
        <label className="check">
          <input type="checkbox" checked={placed} onChange={(e) => setPlaced(e.target.checked)} />
          Also add them to the end of the book
        </label>
        <button type="button" className="primary" disabled={!count} onClick={() => void run()}>
          Import {count} {count === 1 ? 'chapter' : 'chapters'}
        </button>
      </footer>
    </Modal>
  )
}
