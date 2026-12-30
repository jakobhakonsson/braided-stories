// The first page: your projects.
import { useEffect, useRef, useState } from 'react'
import { bridge, type Project } from './api'
import { NameForm } from './CharacterPicker'
import { Icon, IconButton, number } from './ui'
import { UpdateButton } from './UpdateButton'

const when = (at: number) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
  return !at ? '' : days <= 0 ? 'Opened today' : days === 1 ? 'Opened yesterday' : `Opened ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`
}

export function Start({ initial, open }: { initial: Project[]; open: (id: string) => Promise<void> }) {
  const [projects, setProjects] = useState(initial)
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const first = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { (first.current ?? field.current)?.focus() }, [])
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true); setProblem('')
    try { await work() } catch (error: any) { setProblem(String(error?.message ?? error).replace(/^.*Error: /, '')) }
    setProjects(await bridge.projects())
    setBusy(false)
  }
  return (
    <div className="start">
      <div className="drag" />
      <div className="bar"><IconButton icon="menu" label="Menu" onClick={() => bridge.openMenu()} /></div>
      <main>
        <h1>Braid</h1>
        {projects.length > 0 && <ul>
          {projects.map((p, i) => (
            <li key={p.id}>
              {renaming === p.id
                ? <NameForm name={p.name} done={() => setRenaming(null)} save={(next) => act(() => bridge.renameProject(p.id, next))} />
                : <>
                  <button type="button" ref={i ? undefined : first} className="project" disabled={busy} onClick={() => void act(() => open(p.id))}>
                    <b>{p.name}</b>
                    <small>{[p.chapters !== null && `${number(p.chapters)} ${p.chapters === 1 ? 'chapter' : 'chapters'}`, p.words !== null && `${number(p.words)} words`, when(p.openedAt)].filter(Boolean).join(' · ')}</small>
                  </button>
                  <IconButton icon="pencil" label={`Rename ${p.name}`} onClick={() => setRenaming(p.id)} />
                  <IconButton icon="bin" label={`Delete ${p.name}`} onClick={() => void act(() => bridge.deleteProject(p.id))} />
                </>}
            </li>
          ))}
        </ul>}
        <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void act(async () => open(await bridge.createProject(name))) }}>
          <input ref={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={projects.length ? 'Name of a new project' : 'What is your book called?'} aria-label="Name of a new project" spellCheck={false} maxLength={120} />
          <button type="submit" className="primary" disabled={busy || !name.trim()}><Icon name="plus" />New project</button>
        </form>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="update-row"><UpdateButton /></div>
      </main>
    </div>
  )
}
