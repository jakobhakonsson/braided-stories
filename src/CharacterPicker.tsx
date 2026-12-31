// Choosing whose chapter this is, and adding or renaming characters while you are at it.
import { useState } from 'react'
import { accent } from './colours'
import { store, type Character } from './api'
import { Badge } from './Badge'
import { useApp } from './context'
import { Popover } from './Popover'
import { Icon, IconButton } from './ui'

/** The coloured name above a chapter. Click it to say whose chapter this is. */
export function CharacterPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { overview } = useApp()
  const current = overview.characters.find((c) => c.id === value)
  return (
    <Popover
      buttonClass={`chip ${current ? '' : 'empty'}`}
      style={accent(current?.colour)}
      button={current?.name ?? 'Choose character'}
    >
      {(close) => (
        <CharacterList
          value={value}
          onChoose={(id) => {
            onChange(id)
            close()
          }}
        />
      )}
    </Popover>
  )
}

export function CharacterList({ value, onChoose }: { value: string | null; onChoose: (id: string | null) => void }) {
  const { overview, act } = useApp()
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
  const submit = () => {
    const clean = name.trim()
    if (!clean) return
    const same = overview.characters.find((c) => c.name.toLowerCase() === clean.toLowerCase())
    setName('')
    if (same) onChoose(same.id)
    else void act(async () => onChoose(await store.createCharacter(clean)))
  }
  return (
    <>
      {overview.characters.map((c) =>
        renaming === c.id ? (
          <Rename key={c.id} character={c} done={() => setRenaming(null)} />
        ) : (
          <div className="option" key={c.id}>
            <button type="button" className="main" onClick={() => onChoose(c.id)}>
              <Badge id={c.id} />
              <span>{c.name}</span>
              {c.id === value && <Icon name="check" />}
            </button>
            <IconButton icon="pencil" label={`Rename ${c.name}`} onClick={() => setRenaming(c.id)} />
          </div>
        ),
      )}
      {value && (
        <div className="option">
          <button type="button" className="main quiet" onClick={() => onChoose(null)}>
            <Badge id={null} />
            <span>No character</span>
          </button>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New character"
          aria-label="New character"
          spellCheck={false}
        />
      </form>
    </>
  )
}

/** In every menu that belongs to a character. */
export function DeleteOption({ character, close }: { character: Character; close: () => void }) {
  const { deleteCharacter } = useApp()
  return (
    <div className="option">
      <button
        type="button"
        className="main"
        onClick={() => {
          close()
          deleteCharacter(character.id)
        }}
      >
        <Icon name="bin" />
        <span>Delete character…</span>
      </button>
    </div>
  )
}

function Rename({ character, done }: { character: Character; done: () => void }) {
  const { act, deleteCharacter } = useApp()
  return (
    <NameForm
      name={character.name}
      done={done}
      save={(name) => act(() => store.renameCharacter(character.id, name))}
      remove={{ label: `Delete ${character.name}…`, run: () => deleteCharacter(character.id) }}
    />
  )
}

export function NameForm({
  name: initial,
  save,
  done,
  remove,
}: {
  name: string
  save: (name: string) => unknown
  done: () => void
  remove?: { label: string; run: () => unknown }
}) {
  const [name, setName] = useState(initial)
  return (
    <form
      className="option"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) void save(name.trim())
        done()
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        aria-label="Name"
        spellCheck={false}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            done()
          }
        }}
      />
      {remove && (
        <IconButton
          icon="bin"
          label={remove.label}
          onClick={() => {
            void remove.run()
            done()
          }}
        />
      )}
      <button type="submit" className="icon-button" title="Save name" aria-label="Save name">
        <Icon name="check" />
      </button>
    </form>
  )
}
