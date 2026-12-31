// A file comes back from a proofreader. This finds out which text it is, says what is in it, and
// hands the suggestions and comments to the store. The text itself does not change here.
import { useState } from 'react'
import { Transform } from '@tiptap/pm/transform'
import { bridge, store, type Overview } from './api'
import { useApp } from './context'
import { schema } from './editing'
import { findSuggestions, likeness, markComment, type Findings, type Sent } from './proofreading'
import { flatten } from './proofText'
import { readReturned, type ProofFile } from './proofWord'
import { Modal } from './ui'

export type Proof = { name: string; author: string; sent: Sent | null; findings: Findings | null }

/** Looks for the text that was sent out. The file mostly says which it was, but some programs forget that. */
export async function readProof(file: ProofFile, overview: Overview): Promise<Proof> {
  const returned = readReturned(file)
  let sent = file.proof && overview.proofs.some((p) => p.id === file.proof) ? await store.proof(file.proof) : null
  let best = 0.3 // at least about a third of the paragraphs has to be the same
  if (!sent)
    for (const { id } of overview.proofs) {
      const one = await store.proof(id)
      const score = one ? likeness(one, returned, schema) : 0
      if (score > best) {
        best = score
        sent = one
      }
    }
  return { name: file.name, author: returned.author, sent, findings: sent && findSuggestions(sent, returned, schema, Date.now()) }
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function TakeProof({
  proof: { name, author, sent, findings },
  replace,
  onClose,
  onTaken,
}: {
  proof: Proof
  replace: (ids: string[], work: () => Promise<unknown>) => Promise<unknown>
  onClose: () => void
  onTaken: (added: number) => void
}) {
  const { overview, places, act, toast } = useApp()
  const [busy, setBusy] = useState(false)

  if (!sent || !findings)
    return (
      <Modal title="Open file with suggestions" onClose={onClose} className="question">
        <div className="body">
          <p>Braid does not recognise “{name}”.</p>
          <p className="hint">
            It can only take changes from a text that was sent with File, “Export for suggestions…”, in this project. You can
            still import the file as new chapters.
          </p>
        </div>
      </Modal>
    )

  const alive = new Set(overview.chapters.map((c) => c.id))
  const heading = (id: string) => places.get(id)?.label ?? sent.chapters.find((c) => c.id === id)!.heading
  const authors = [...new Set([...findings.suggestions, ...findings.comments].map((x) => x.author))]
  const nothing = !findings.suggestions.length && !findings.comments.length
  const deleted = sent.chapters.filter(
    (c) => !alive.has(c.id) && [...findings.suggestions, ...findings.comments].some((x) => x.sentAs === c.id),
  )

  const take = () => {
    setBusy(true)
    void act(async () => {
      try {
        await bridge.backUp()
        const homes = await store.homes([...findings.suggestions, ...findings.comments].flatMap((x) => x.block ?? []))
        const existing = new Set([...alive, ...overview.bin.map((c) => c.id)])
        const home = (x: { block: string | null; sentAs: string }) => (x.block && homes[x.block]) || x.sentAs
        const suggestions = findings.suggestions
          .map((s) => ({ ...s, chapterId: home(s) }))
          .filter((s) => existing.has(s.chapterId))
        // Our own comments went along and came back
        const known = new Set(overview.comments.map((c) => `${c.chapterId}/${c.body}`))
        const comments = findings.comments
          .map((c) => ({ ...c, id: crypto.randomUUID(), chapterId: home(c) }))
          .filter((c) => existing.has(c.chapterId) && !known.has(`${c.chapterId}/${c.body}`))
        const commented = [...new Set(comments.map((c) => c.chapterId))]
        let added = 0
        await replace(commented, async () => {
          const chapters = []
          for (const id of commented) {
            const tr = new Transform(schema.nodeFromJSON(await store.content(id)))
            for (const c of comments.filter((c) => c.chapterId === id))
              markComment(tr, flatten(schema.nodeFromJSON(sent.chapters.find((s) => s.id === c.sentAs)!.content)), c, c.id)
            chapters.push({ id, content: tr.doc.toJSON() })
          }
          added = await store.takeProof(sent.id, {
            suggestions,
            comments: comments.map(({ id, chapterId, author, body, at }) => ({ id, chapterId, author, body, at })),
            chapters,
          })
        })
        onClose()
        onTaken(added)
        if (!added && !comments.length) toast('You have all of these already')
      } finally {
        setBusy(false)
      }
    })
  }

  const inChapters = new Set(findings.suggestions.map((s) => s.sentAs)).size
  return (
    <Modal title="Open file with suggestions" onClose={onClose} className="question">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          nothing ? onClose() : take()
        }}
      >
        <div className="body">
          {nothing ? (
            <p>“{name}” is the same as what you sent. There are no changes and no comments in it.</p>
          ) : (
            <>
              <p>
                <b>
                  {[
                    findings.suggestions.length && many(findings.suggestions.length, 'suggestion'),
                    findings.comments.length && many(findings.comments.length, 'comment'),
                  ]
                    .filter(Boolean)
                    .join(' and ')}
                </b>{' '}
                from {authors.join(', ') || author}
                {inChapters > 1 && `, in ${inChapters} chapters`}.
              </p>
              <p className="hint">Your text stays as it is until you accept a suggestion.</p>
            </>
          )}
          {findings.missing.length > 0 && (
            <p className="hint">
              Not in this file: {findings.missing.slice(0, 4).map(heading).join(', ')}
              {findings.missing.length > 4 && ` and ${findings.missing.length - 4} more`}.
            </p>
          )}
          {deleted.length > 0 && (
            <p className="hint">
              You have deleted {deleted.map((c) => heading(c.id)).join(', ')}. The suggestions show when you put it back.
            </p>
          )}
          {findings.notes.map((note) => (
            <p className="hint" key={note}>
              {note}
            </p>
          ))}
        </div>
        <footer>
          {!nothing && (
            <button type="button" onClick={onClose}>
              Cancel
            </button>
          )}
          <button type="submit" className="primary" disabled={busy}>
            {nothing ? 'OK' : busy ? 'One moment…' : 'Show in the text'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
