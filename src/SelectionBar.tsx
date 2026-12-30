// What can be done with the chapters you picked, for when dragging would be a long way.
import { useApp } from './context'
import { Icon, IconButton } from './ui'

export function SelectionBar() {
  const {
    selection: { ids, set },
    order,
    place,
    unplace,
  } = useApp()
  if (!ids.length) return null
  const placed = ids.filter((id) => order.chapterIds.includes(id)).length
  return (
    <div className="selection-bar" role="toolbar" aria-label="Selected chapters">
      <b role="status">
        {ids.length} {ids.length === 1 ? 'chapter' : 'chapters'} selected
      </b>
      {placed < ids.length && (
        <button
          type="button"
          onClick={() =>
            place(
              ids.filter((id) => !order.chapterIds.includes(id)),
              null,
            )
          }
        >
          <Icon name="plus" />
          Add to the end of the book
        </button>
      )}
      {placed > 0 && (
        <button type="button" onClick={() => unplace(ids.filter((id) => order.chapterIds.includes(id)))}>
          <Icon name="minus" />
          Take out of the book
        </button>
      )}
      <IconButton icon="close" label="Select none (Esc)" onClick={() => set([])} />
    </div>
  )
}
