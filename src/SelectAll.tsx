// "Select all", which turns into "Deselect all". For every list where you can choose several chapters.
import { useApp } from './context'

export function SelectAll({
  all,
  some,
  set,
}: {
  all: boolean
  /** Says how many, where the list shows only some. */ some?: string
  set: (on: boolean) => void
}) {
  return (
    <button type="button" className="select-all" onClick={() => set(!all)}>
      {all ? 'Deselect' : 'Select'} {some ?? 'all'}
    </button>
  )
}

/** For the lists of the outline and the sidebar. Chapters picked in another list stay picked. */
export function SelectList({ ids, filtered = false }: { ids: string[]; filtered?: boolean }) {
  const { selection } = useApp()
  if (!ids.length) return null
  const others = selection.ids.filter((id) => !ids.includes(id))
  const here = selection.ids.length - others.length
  return (
    <span className="select-list" data-used={here > 0 || undefined}>
      <SelectAll
        all={here === ids.length}
        some={filtered ? (ids.length === 1 ? 'this one' : `these ${ids.length}`) : undefined}
        set={(on) => selection.set(on ? [...others, ...ids] : others)}
      />
    </span>
  )
}
