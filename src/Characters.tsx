// The Characters tab, and the profile at the top of a character's own document.
import { useEffect, useRef, useState } from 'react'
import { store, type Character } from './api'
import { Badge } from './Badge'
import { Chart } from './Chart'
import { useApp } from './context'
import { Icon, IconButton } from './ui'

const LARGEST = 640 // pixels; plenty for how it is shown, and keeps the novel's file small

/** Shrinks a photo before it is stored. */
async function shrink(file: File) {
  const image = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture Braid can read. Try a JPG or PNG.') })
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
    void Promise.resolve(pictureAt ? cache.get(key)! : null).then((p) => { if (current) setPicture(p) })
    return () => { current = false }
  }, [id, pictureAt])
  return picture
}

function Portrait({ character }: { character: Character }) {
  const picture = usePicture(character)
  return picture ? <img src={picture} alt="" draggable={false} /> : <span className="no-picture" style={{ '--accent': character.colour } as any}>{[...character.name.trim()][0]?.toUpperCase()}</span>
}

export function CharactersTab({ open, openChapter }: { open: (id: string, aside: boolean) => void; openChapter: (id: string, aside: boolean) => void }) {
  const { overview, act } = useApp()
  const [name, setName] = useState('')
  const [shownId, setShown] = useState<string | null>(null) // whose box is open, above the chart
  const shown = overview.characters.find((c) => c.id === shownId)
  const add = () => {
    const clean = name.trim()
    if (!clean) return
    const same = overview.characters.find((c) => c.name.toLowerCase() === clean.toLowerCase())
    setName('')
    if (same) setShown(same.id)
    else void act(async () => setShown(await store.createCharacter(clean)))
  }
  const heading = (id: string) => {
    const c = overview.characters.find((x) => x.id === id)!
    return (
      <button type="button" className="person" style={{ '--accent': c.colour } as any} title={c.description || undefined} aria-expanded={c.id === shownId}
        onClick={(e) => (e.ctrlKey ? open(c.id, true) : setShown(c.id === shownId ? null : c.id))}>
        <span className="portrait"><Portrait character={c} /></span>
        <b><Badge id={c.id} /><span>{c.name}</span></b>
      </button>
    )
  }
  return (
    <div className="characters" onKeyDown={(e) => { if (e.key === 'Escape' && shown) { e.stopPropagation(); setShown(null) } }}>
    {shown && (
      <Profile key={shown.id} character={shown}>
        <button type="button" className="read" onClick={(e) => open(shown.id, e.ctrlKey)}>Read {shown.name}’s chapters</button>
        <IconButton icon="close" label="Close (Esc)" onClick={() => setShown(null)} />
      </Profile>
    )}
    <Chart heading={heading} openChapter={openChapter} tail={
      <form className="new-character" onSubmit={(e) => { e.preventDefault(); add() }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New character" aria-label="New character" spellCheck={false} />
        <button type="submit" className="primary" disabled={!name.trim()}>Add</button>
      </form>} />
    </div>
  )
}

/** Picture, name and a few words, above the character's chapters and in the Characters tab. Never exported. */
export function Profile({ character, children }: { character: Character; children?: React.ReactNode }) {
  const { act } = useApp()
  const file = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(character.name)
  const [description, setDescription] = useState(character.description)
  const [typing, setTyping] = useState(false)
  useEffect(() => { if (!typing) { setName(character.name); setDescription(character.description) } }, [character, typing])

  const choose = (picked?: File | null) => { if (picked) void act(async () => store.updateCharacter(character.id, { picture: await shrink(picked) })) }
  return (
    <section className="profile" aria-label={`About ${character.name}`} style={{ '--accent': character.colour } as any}
      onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); choose(e.dataTransfer.files[0]) } }}>
      <div className="portrait">
        <button type="button" title={character.pictureAt ? 'Change picture' : 'Add a picture'} aria-label={character.pictureAt ? 'Change picture' : 'Add a picture'} onClick={() => file.current?.click()}>
          <Portrait character={character} /><span className="hover"><Icon name="pencil" /></span>
        </button>
        {!!character.pictureAt && <IconButton icon="close" label="Remove picture" onClick={() => void act(() => store.updateCharacter(character.id, { picture: null }))} />}
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      <div className="about">
        <input className="name" value={name} aria-label="Character name" spellCheck={false}
          onChange={(e) => { setName(e.target.value); const next = e.target.value.trim(); if (next) void act(() => store.updateCharacter(character.id, { name: next })) }} />
        <textarea className="description" value={description} aria-label="Description" placeholder="Who are they? A short description, only for you."
          onChange={(e) => { setDescription(e.target.value); const next = e.target.value; void act(() => store.updateCharacter(character.id, { description: next })) }} />
      </div>
      {children}
    </section>
  )
}
