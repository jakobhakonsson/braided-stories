// The Characters tab, and the profile at the top of a character's own document.
import { useEffect, useRef, useState, type KeyboardEvent as Keys } from 'react'
import { accent, colourName, GRID } from './colours'
import { store, type Character } from './api'
import { initials } from './Badge'
import { Chart } from './Chart'
import { useApp } from './context'
import { DeleteOption } from './CharacterPicker'
import { Popover } from './Popover'
import { Icon, IconButton } from './ui'

const LARGEST = 640 // pixels; plenty for how it is shown, and keeps the novel's file small

/** Shrinks a photo before it is stored. */
async function shrink(file: File) {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('That file is not a picture Braid can read. Try a JPG or PNG.')
  })
  const scale = Math.min(1, LARGEST / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const pen = canvas.getContext('2d')!
  pen.fillStyle = '#fff' // JPEG has no transparency
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return canvas.toDataURL('image/jpeg', 0.85)
}

// Pictures are fetched once each, not with every small change to the lists.
const cache = new Map<string, Promise<string | null>>()
function usePicture({ id, pictureAt }: Character) {
  const [picture, setPicture] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const key = `${id}/${pictureAt}`
    if (pictureAt && !cache.has(key)) cache.set(key, store.picture(id))
    void Promise.resolve(pictureAt ? cache.get(key)! : null).then((p) => {
      if (current) setPicture(p)
    })
    return () => {
      current = false
    }
  }, [id, pictureAt])
  return picture
}

function Portrait({ character }: { character: Character }) {
  const picture = usePicture(character)
  const { overview } = useApp()
  return picture ? (
    <img src={picture} alt="" draggable={false} />
  ) : (
    <span className="no-picture" style={accent(character.colour)}>
      {initials(overview.characters).get(character.id)}
    </span>
  )
}

const NOT_BLANK = 'button, input, textarea, select, .popover, .note-editor, [data-link]'

export function CharactersTab({
  open,
  openChapter,
}: {
  open: (id: string, aside: boolean) => void
  openChapter: (id: string, aside: boolean) => void
}) {
  const { overview, act } = useApp()
  const [shownId, setShown] = useState<string | null>(null) // whose heading is open
  const shown = overview.characters.find((c) => c.id === shownId)
  const root = useRef<HTMLDivElement>(null)
  const blank = useRef(false) // the press began beside everything, so it is not the end of a drag or a selection
  const added = useRef(false)
  const add = (name: string) => {
    const same = overview.characters.find((c) => c.name.toLowerCase() === name.toLowerCase())
    added.current = true
    if (same) setShown(same.id)
    else void act(async () => setShown(await store.createCharacter(name)))
  }
  const close = () => {
    const id = shownId
    setShown(null)
    setTimeout(() => root.current?.querySelector<HTMLElement>(`[data-person="${id}"]`)?.focus({ preventScroll: true }))
  }

  useEffect(() => {
    if (!shown) return
    const head = root.current?.querySelector<HTMLElement>('.head.open')
    head?.querySelector<HTMLElement>(added.current ? 'textarea' : '.profile')?.focus({ preventScroll: true })
    added.current = false
    const timer = setTimeout(() => head?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }), 260) // when it has grown
    const key = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        (e.target as Element).closest?.('.note-editor, dialog') ||
        document.querySelector(':popover-open')
      )
        return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', key, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', key, true)
    }
  }, [shown?.id])

  const heading = (id: string) => {
    const c = overview.characters.find((x) => x.id === id)!
    if (id === shownId)
      return (
        <Profile character={c}>
          <button type="button" className="read" onClick={(e) => open(id, e.ctrlKey)}>
            Read {c.name}’s chapters
          </button>
          <IconButton icon="close" label="Close (Esc)" onClick={close} />
        </Profile>
      )
    return (
      <button
        type="button"
        className="person"
        data-person={id}
        title={c.description || undefined}
        aria-expanded={false}
        onClick={(e) => (e.ctrlKey ? open(id, true) : setShown(id))}
      >
        <span className="portrait">
          <Portrait character={c} />
        </span>
        <b>{c.name}</b>
      </button>
    )
  }
  return (
    <div
      className="characters"
      ref={root}
      onPointerDown={(e) => {
        // A click beside an open menu only closes the menu.
        blank.current = !(e.target as Element).closest(NOT_BLANK) && !document.querySelector(':popover-open')
      }}
      onClick={(e) => {
        if (shown && blank.current && !(e.target as Element).closest(NOT_BLANK)) close()
      }}
    >
      <Chart heading={heading} openId={shown?.id ?? null} openChapter={openChapter} add={<AddCharacter add={add} />} />
    </div>
  )
}

/** Looks like one more character, still without a face. A click asks for the name in the same place. */
function AddCharacter({ add }: { add: (name: string) => void }) {
  const [name, setName] = useState<string | null>(null) // null: not asked yet
  const button = useRef<HTMLButtonElement>(null)
  const plus = (
    <span className="portrait">
      <Icon name="plus" />
    </span>
  )
  if (name === null)
    return (
      <button type="button" className="add-character" ref={button} onClick={() => setName('')}>
        {plus}
        <b>Add character</b>
      </button>
    )
  return (
    <form
      className="add-character"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) add(name.trim())
        setName(null)
      }}
    >
      {plus}
      <input
        autoFocus
        value={name}
        placeholder="Name"
        aria-label="Name of the new character"
        spellCheck={false}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          if (!name.trim()) setName(null) // a name that was typed waits for Enter
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          setName(null)
          setTimeout(() => button.current?.focus())
        }}
      />
    </form>
  )
}

/** The button with the character's colour, which opens the grid. */
function ColourButton({ character }: { character: Character }) {
  const { act, undoable } = useApp()
  const choose = (colour: string) => {
    const { id, name, colour: before } = character
    if (colour === before) return
    void act(async () => {
      await store.updateCharacter(id, { colour })
      undoable(`Changed the color of ${name}`, () => store.updateCharacter(id, { colour: before }), true)
    })
  }
  return (
    <Popover
      className="colour-picker"
      buttonClass="colour-button"
      label="Change color"
      button={
        <>
          <i className="badge" />
          Color
        </>
      }
    >
      {(close) => (
        <ColourGrid
          character={character}
          choose={(colour) => {
            close()
            choose(colour)
          }}
        />
      )}
    </Popover>
  )
}

function ColourGrid({ character, choose }: { character: Character; choose: (colour: string) => void }) {
  const { overview } = useApp()
  const grid = useRef<HTMLDivElement>(null)
  // Colours from before there was a grid, for as long as someone has them.
  const more = [...new Set(overview.characters.map((c) => c.colour))].filter((c) => !GRID.flat().includes(c))
  useEffect(() => grid.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true }), [])
  const keys = (e: Keys) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 }[e.key]
    if (!by) return
    e.preventDefault()
    const all = [...grid.current!.querySelectorAll('button')]
    all[all.indexOf(e.target as HTMLButtonElement) + by]?.focus()
  }
  const circle = (colour: string) => {
    const others = overview.characters.filter((c) => c.colour === colour && c.id !== character.id).map((c) => c.name)
    const chosen = colour === character.colour
    const label = colourName(colour) + (others.length ? ` (${others.join(', ')})` : '')
    return (
      <button
        key={colour}
        type="button"
        style={accent(colour)}
        title={label}
        aria-label={label}
        aria-pressed={chosen}
        tabIndex={chosen ? 0 : -1}
        onClick={() => choose(colour)}
      >
        {chosen ? <Icon name="check" /> : others.length > 0 && <i />}
      </button>
    )
  }
  return (
    <div className="colours" role="group" aria-label="Color" ref={grid} onKeyDown={keys}>
      {GRID.flat().map(circle)}
      {more.length > 0 && <hr />}
      {more.map(circle)}
    </div>
  )
}

/** Picture, name and a few words, above the character's chapters and in the Characters tab. Never exported. */
export function Profile({ character, children }: { character: Character; children?: React.ReactNode }) {
  const { act, keep } = useApp()
  const type = (field: 'name' | 'description', value: string) =>
    keep(
      `${field} ${character.id}`,
      () => store.updateCharacter(character.id, { [field]: value }),
      (o) => ({ ...o, characters: o.characters.map((c) => (c.id === character.id ? { ...c, [field]: value } : c)) }),
    )
  const file = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(character.name)
  const [description, setDescription] = useState(character.description)
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    if (!typing) {
      setName(character.name)
      setDescription(character.description)
    }
  }, [character, typing])

  const choose = (picked?: File | null) => {
    if (picked) void act(async () => store.updateCharacter(character.id, { picture: await shrink(picked) }))
  }
  return (
    <section
      className="profile"
      tabIndex={-1}
      aria-label={`About ${character.name}`}
      style={accent(character.colour)}
      onFocus={() => setTyping(true)}
      onBlur={() => setTyping(false)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          choose(e.dataTransfer.files[0])
        }
      }}
    >
      <div className="portrait">
        <button
          type="button"
          title={character.pictureAt ? 'Change picture' : 'Add a picture'}
          aria-label={character.pictureAt ? 'Change picture' : 'Add a picture'}
          onClick={() => file.current?.click()}
        >
          <Portrait character={character} />
          <span className="hover">
            <Icon name="pencil" />
          </span>
        </button>
        {!!character.pictureAt && (
          <IconButton
            icon="close"
            label="Remove picture"
            onClick={() => void act(() => store.updateCharacter(character.id, { picture: null }))}
          />
        )}
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      <div className="about">
        <input
          className="name"
          value={name}
          aria-label="Character name"
          spellCheck={false}
          onChange={(e) => {
            setName(e.target.value)
            const next = e.target.value.trim()
            if (next) type('name', next)
          }}
        />
        <textarea
          className="description"
          value={description}
          aria-label="Description"
          placeholder="Who are they? A short description, only for you."
          onChange={(e) => {
            setDescription(e.target.value)
            type('description', e.target.value)
          }}
        />
        {children && <ColourButton character={character} />}
      </div>
      <Popover className="row-menu" buttonClass="icon-button" label={`More for ${character.name}`} button={<Icon name="menu" />}>
        {(close) => <DeleteOption character={character} close={close} />}
      </Popover>
      {children}
    </section>
  )
}
