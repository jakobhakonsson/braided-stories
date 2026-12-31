// Other orders of the book, behind the three dots of every list that follows one. Few people need them,
// so the name of the order on screen is only there once there are several.
import { useState } from 'react'
import { store } from './api'
import { NameForm } from './CharacterPicker'
import { useApp } from './context'
import { Popover } from './Popover'
import { Icon, IconButton } from './ui'

export function OrderMenu() {
  const { overview, order, act, chooseOrder: choose } = useApp()
  const [renaming, setRenaming] = useState<string | null>(null)
  const freshName = () => {
    for (let n = overview.orders.length + 1; ; n++) if (!overview.orders.some((o) => o.name === `Order ${n}`)) return `Order ${n}`
  }
  const create = (copy: boolean) =>
    act(async () => {
      const id = await store.createOrder(freshName(), copy ? order.id : null)
      choose(id)
      setRenaming(id)
    })
  const remove = (id: string) =>
    act(async () => {
      await store.deleteOrder(id)
      if (id === order.id) choose(overview.orders.find((o) => o.id !== id)!.id)
    })
  return (
    <Popover
      className="orders"
      buttonClass="order"
      label="Book orders"
      button={
        <>
          {overview.orders.length > 1 && <span>{order.name}</span>}
          <Icon name="menu" />
        </>
      }
    >
      {(close) => (
        <>
          {overview.orders.map((o) =>
            renaming === o.id ? (
              <NameForm
                key={o.id}
                name={o.name}
                done={() => setRenaming(null)}
                save={(name) => act(() => store.renameOrder(o.id, name))}
                remove={
                  overview.orders.length > 1
                    ? { label: 'Delete this order (keeps the chapters)', run: () => remove(o.id) }
                    : undefined
                }
              />
            ) : (
              <div className="option" key={o.id}>
                <button
                  type="button"
                  className="main"
                  onClick={() => {
                    choose(o.id)
                    close()
                  }}
                >
                  <span>{o.name}</span>
                  {o.id === order.id ? <Icon name="check" /> : <small>{o.chapterIds.length}</small>}
                </button>
                <IconButton icon="pencil" label={`Rename ${o.name}`} onClick={() => setRenaming(o.id)} />
              </div>
            ),
          )}
          <hr />
          <div className="option">
            <button type="button" className="main" onClick={() => void create(true)}>
              <Icon name="plus" />
              <span>Copy this order</span>
            </button>
          </div>
          <div className="option">
            <button type="button" className="main" onClick={() => void create(false)}>
              <Icon name="plus" />
              <span>New empty order</span>
            </button>
          </div>
        </>
      )}
    </Popover>
  )
}
