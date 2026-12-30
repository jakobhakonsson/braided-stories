// What to export, and as what. The file itself is made in electron/exporting.js.
import { useState } from 'react'
import { bridge } from './api'
import { useApp } from './context'
import { saveAll } from './hub'
import { Modal } from './ui'
import type { View } from './views'

export type ExportSettings = {
  format: 'docx' | 'pdf' | 'epub'
  page: 'A4' | 'A5' | 'Letter'
  title: string
  author: string
  comments: boolean
}
const DEFAULTS: ExportSettings = { format: 'docx', page: 'A4', title: '', author: '', comments: false }

export function ExportDialog({ view, saved, onClose }: { view: View; saved?: Partial<ExportSettings>; onClose: () => void }) {
  const { overview, order, toast } = useApp()
  const [what, setWhat] = useState(view.kind === 'character' ? view.id : 'book')
  const [form, setForm] = useState<ExportSettings>({ ...DEFAULTS, ...saved })
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const set = (fields: Partial<ExportSettings>) => setForm({ ...form, ...fields })
  const empty = what === 'book' ? !order.chapterIds.length : !overview.chapters.some((c) => c.characterId === what)

  const run = async () => {
    setBusy(true)
    setProblem('')
    try {
      if (!(await saveAll())) throw new Error('Your latest changes could not be saved, so the export would be out of date.')
      await bridge.setSetting('export', form)
      const done = await bridge.exportBook({
        ...form,
        what: what === 'book' ? { kind: 'book', orderId: order.id } : { kind: 'character', id: what, orderId: order.id },
      })
      if (done) {
        toast(`Exported ${done}`)
        onClose()
      }
    } catch (error: any) {
      setProblem(String(error.message ?? error).replace(/^.*Error: /, ''))
    }
    setBusy(false)
  }

  return (
    <Modal title="Export" onClose={onClose}>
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
            {overview.characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}’s chapters
              </option>
            ))}
          </select>
        </label>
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
        {form.format === 'docx' && (
          <label className="check">
            <input type="checkbox" checked={form.comments} onChange={(e) => set({ comments: e.target.checked })} />
            Include my open comments
          </label>
        )}
        {problem && <p className="problem">{problem}</p>}
        <button type="submit" className="primary" disabled={busy || empty}>
          {empty ? 'No chapters to export' : busy ? 'Exporting…' : 'Export…'}
        </button>
      </form>
    </Modal>
  )
}
