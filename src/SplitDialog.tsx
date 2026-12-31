// Cutting one long chapter at its "Chapter 1" lines, with a look at the result first.
import { useMemo, useState } from 'react'
import type { JSONContent } from '@tiptap/core'
import { allChapterLines, cut, textOf } from './splitting'
import { Modal, words } from './ui'

const count = (doc: JSONContent) =>
  (doc.content ?? [])
    .map(textOf)
    .join(' ')
    .match(/[\p{L}\p{N}]+(?:['’\-.,][\p{L}\p{N}]+)*/gu)?.length ?? 0

/** Shows where a long text would be cut, and lets you say no to each place. */
export function SplitDialog({
  title,
  doc,
  onSplit,
  onClose,
}: {
  title: string
  doc: JSONContent
  onSplit: (places: number[]) => void
  onClose: () => void
}) {
  const { places: found, maybe } = useMemo(() => allChapterLines(doc), [doc])
  const [skip, setSkip] = useState(new Set(maybe))
  const places = found.filter((p) => !skip.has(p))
  const pieces = cut(doc, places, title)
  const before = places[0] !== 0 // text above the first "Chapter 1" stays where it is
  const at = (place: number) => (place === 0 ? pieces[0] : pieces[places.filter((p) => p > 0).indexOf(place) + 1])
  const row = (piece: ReturnType<typeof at>) => (
    <>
      <span>
        <b>{piece.line ?? piece.title}</b>
        <small>{(piece.content.content ?? []).map(textOf).join(' ').trim().slice(0, 90)}</small>
      </span>
      <small>{words(count(piece.content))}</small>
    </>
  )
  return (
    <Modal title="Split into chapters" onClose={onClose} className="wide">
      <div className="body">
        <section className="import-file">
          <p className="hint">
            Braid found these lines on their own. A new chapter starts at each one, and the line itself leaves the text. Untick a
            line to leave it in the text.
            {maybe.length > 0 && ' Numbers that do not follow on from each other are not ticked.'}
          </p>
          <ul>
            {before && (
              <li>
                <label>
                  <input type="checkbox" checked disabled />
                  {row(pieces[0])}
                </label>
              </li>
            )}
            {found.map((p) => (
              <li key={p}>
                <label>
                  <input
                    type="checkbox"
                    checked={!skip.has(p)}
                    onChange={() => {
                      const next = new Set(skip)
                      if (!next.delete(p)) next.add(p)
                      setSkip(next)
                    }}
                  />
                  {skip.has(p) ? (
                    <span>
                      <s>{textOf(doc.content![p])}</s>
                    </span>
                  ) : (
                    row(at(p))
                  )}
                </label>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <footer>
        <span />
        <button type="button" className="primary" disabled={pieces.length < 2} onClick={() => onSplit(places)}>
          Split into {pieces.length} chapters
        </button>
      </footer>
    </Modal>
  )
}
