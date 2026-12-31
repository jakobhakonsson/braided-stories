// What to export, and as what. The file itself is made in electron/exporting.js.
import { useState } from 'react'
import { bridge } from './api'
import { useApp } from './context'
import { saveAll } from './hub'
import { Modal } from './ui'
import type { View } from './views'
import type { Chapter } from './api'

export type ExportSettings = {
  format: 'docx' | 'pdf' | 'epub'
  page: 'A4' | 'A5' | 'Letter'
  title: string
  author: string
  comments: boolean
}
const DEFAULTS: ExportSettings = { format: 'docx', page: 'A4', title: '', author: '', comments: false }

/** `proofread`: to send to someone who corrects it. That is always a Word file, with the changes tracked. */
export function ExportDialog({
  view,
  chapter,
  proofread,
  saved,
  onClose,
}: {
  view: View
  /** The one you are at. */
  chapter?: Chapter
  proofread: boolean
  saved?: Partial<ExportSettings>
  onClose: () => void
}) {
  const { overview, order, places, selection, toast } = useApp()
  const [what, setWhat] = useState(view.kind === 'character' ? view.id : view.kind === 'chapter' && chapter ? 'chapter' : 'book')
  const [form, setForm] = useState<ExportSettings>({ ...DEFAULTS, ...saved, ...(proofread && { format: 'docx' }) })
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const set = (fields: Partial<ExportSettings>) => setForm({ ...form, ...fields })
  const chosen = what === 'chapter' && chapter ? [chapter.id] : what === 'chosen' ? selection.ids : null
  const empty = !chosen && (what === 'book' ? !order.chapterIds.length : !overview.chapters.some((c) => c.characterId === what))

  const run = async () => {
    setBusy(true)
    setProblem('')
    try {
      if (!(await saveAll())) throw new Error('Your latest changes could not be saved, so the export would be out of date.')
      if (!proofread) await bridge.setSetting('export', form)
      const done = await bridge.exportBook({
        ...form,
        proofread,
        what: chosen
          ? { kind: 'chapters', ids: chosen, orderId: order.id }
          : what === 'book'
            ? { kind: 'book', orderId: order.id }
            : { kind: 'character', id: what, orderId: order.id },
      })
      if (done && proofread) setSent(done)
      else if (done) {
        toast(`Exported ${done}`)
        onClose()
      }
    } catch (error: any) {
      setProblem(String(error.message ?? error).replace(/^.*Error: /, ''))
    }
    setBusy(false)
  }

  if (sent) return <WhatToAsk file={sent} onClose={onClose} />
  return (
    <Modal title={proofread ? 'Export for suggestions' : 'Export'} onClose={onClose}>
      <form
        className="body stack"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <label>
          What to export
          <select value={what} onChange={(e) => setWhat(e.target.value)}>
            <option value="book">The book ({order.name})</option>
            {chapter && <option value="chapter">Only this chapter: {places.get(chapter.id)?.label}</option>}
            {selection.ids.length > 0 && <option value="chosen">The {selection.ids.length} selected chapters</option>}
            {overview.characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}’s chapters
              </option>
            ))}
          </select>
        </label>
        {!proofread && (
          <fieldset className="choice">
            <legend>Format</legend>
            {(
              [
                ['docx', 'Word'],
                ['pdf', 'PDF'],
                ['epub', 'EPUB'],
              ] as const
            ).map(([value, name]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="format"
                  value={value}
                  checked={form.format === value}
                  onChange={() => set({ format: value })}
                />
                {name}
              </label>
            ))}
          </fieldset>
        )}
        {form.format !== 'epub' && (
          <label>
            Page size
            <select value={form.page} onChange={(e) => set({ page: e.target.value as any })}>
              <option>A4</option>
              <option>A5</option>
              <option>Letter</option>
            </select>
          </label>
        )}
        {!proofread && (
          <>
            <label>
              Book title
              <input
                value={form.title}
                onChange={(e) => set({ title: e.target.value })}
                placeholder="Leave empty for no title page"
              />
            </label>
            <label>
              Author
              <input value={form.author} onChange={(e) => set({ author: e.target.value })} spellCheck={false} />
            </label>
          </>
        )}
        {form.format === 'docx' && (
          <label className="check">
            <input type="checkbox" checked={form.comments} onChange={(e) => set({ comments: e.target.checked })} />
            Include my open comments
          </label>
        )}
        {proofread && (
          <p className="hint">
            You get a Word file that others can suggest changes in, with Word or Google Docs. Your book stays as it is.
          </p>
        )}
        {problem && <p className="problem">{problem}</p>}
        <button type="submit" className="primary" disabled={busy || empty}>
          {empty ? 'No chapters to export' : busy ? 'Exporting…' : 'Export…'}
        </button>
      </form>
    </Modal>
  )
}

const REQUEST = `Please suggest your changes in this file, so I can accept them one by one.

In Word: open the file and change the text as you like. Word already marks your changes as suggestions. Save it and send it back.

In Google Docs: open the file in Google Docs, and choose Suggesting instead of Editing (the pencil at the top right). When you are done, choose File, Download, Microsoft Word (.docx), and send me that file.

Comments are welcome too.`

/** After the export: the file is there, now someone has to know what to do with it. */
function WhatToAsk({ file, onClose }: { file: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <Modal title="Ready to send" onClose={onClose}>
      <div className="body stack">
        <p>Send “{file.split(/[\\/]/).at(-1)}” with a message like this:</p>
        <textarea className="request" readOnly rows={14} value={REQUEST} aria-label="Message for your reader" />
        <p className="hint">When it comes back, choose File, “Open file with suggestions…”.</p>
        <button
          type="button"
          className="primary"
          onClick={() => {
            void navigator.clipboard.writeText(REQUEST).then(() => setCopied(true))
          }}
        >
          {copied ? 'Copied' : 'Copy message'}
        </button>
      </div>
    </Modal>
  )
}
