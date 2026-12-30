import { useEffect, useRef, useState } from 'react'
import { store, type Character } from './api'
import { Icon, IconButton } from './ui'
import { useApp } from './context'

/** The coloured name above a chapter. Click it to say whose chapter this is. */
export function CharacterPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { overview, act } = useApp()
  const [isOpen, setOpen] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const current = overview.characters.find((c) => c.id === value)

  useEffect(() => {
    if (!isOpen) return
    const away = (e: Event) => { if (!box.current?.contains(e.target as globalThis.Node)) setOpen(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [isOpen])

  const choose = (id: string | null) => { onChange(id); setOpen(false) }
  const submit = () => {
    const clean = name.trim()
    if (!clean) return
    const same = overview.characters.find((c) => c.name.toLowerCase() === clean.toLowerCase())
    setName('')
    if (same) choose(same.id)
    else void act(async () => { choose(await store.createCharacter(clean)) })
  }

  return (
    <div className="picker" ref={box} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
      <button type="button" className={`chip ${current ? '' : 'empty'}`} style={{ '--accent': current?.colour } as any} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
        {current?.name ?? 'Choose character'}
      </button>
      {isOpen && (
        <div className="popover">
          {overview.characters.map((c) =>
            renaming === c.id ? <Rename key={c.id} character={c} done={() => setRenaming(null)} /> : (
              <div className="option" key={c.id}>
                <button type="button" className="main" onClick={() => choose(c.id)}>
                  <i className="dot" style={{ background: c.colour }} /><span>{c.name}</span>{c.id === value && <Icon name="check" />}
                </button>
                <IconButton icon="pencil" label={`Rename ${c.name}`} onClick={() => setRenaming(c.id)} />
              </div>
            ))}
          {value && <div className="option"><button type="button" className="main quiet" onClick={() => choose(null)}><i className="dot" /><span>No character</span></button></div>}
          <form onSubmit={(e) => { e.preventDefault(); submit() }}>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="New character" aria-label="New character" spellCheck={false} />
          </form>
        </div>
      )}
    </div>
  )
}

function Rename({ character, done }: { character: Character; done: () => void }) {
  const { overview, act } = useApp()
  const [name, setName] = useState(character.name)
  const used = overview.chapters.concat(overview.bin).some((c) => c.characterId === character.id)
  return (
    <form className="option" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void act(() => store.renameCharacter(character.id, name.trim())); done() }}>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} aria-label="Name" spellCheck={false}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done() } }} />
      {!used && <IconButton icon="bin" label="Delete character" onClick={() => { void act(() => store.deleteCharacter(character.id)); done() }} />}
      <button type="submit" className="icon-button" title="Save name" aria-label="Save name"><Icon name="check" /></button>
    </form>
  )
}
