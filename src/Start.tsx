// The first page: your projects.
import { useEffect, useRef, useState } from 'react'
import { bridge, type Project } from './api'
import { NameForm } from './CharacterPicker'
import { MenuBar, TopStrip } from './MenuBar'
import { Icon, IconButton, number } from './ui'
import { UpdateButton } from './UpdateButton'

const when = (at: number) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
  return !at
    ? ''
    : days <= 0
      ? 'Opened today'
      : days === 1
        ? 'Opened yesterday'
        : `Opened ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`
}

/** Where a project's files are, written out. A long path is shortened in the middle. */
function Path({ name, path }: { name?: string; path: string }) {
  const cut = path.split(/[\\/]/).slice(-2).join('/').length + 1 // the last two folders say most
  return (
    <p className="path" title={path}>
      {name && <span className="what">{name}</span>}
      <span className="lead">{path.slice(0, -cut)}</span>
      <span className="tail">{path.slice(-cut)}</span>
    </p>
  )
}

export function Start({ initial, version, open }: { initial: Project[]; version: string; open: (id: string) => Promise<void> }) {
  const [projects, setProjects] = useState(initial)
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [copying, setCopying] = useState<string | null>(null)
  const asked = useRef<string | null>(null)
  useEffect(
    () =>
      bridge.onCommand((command) => {
        if (command === 'save-folder') setCopying(asked.current)
        if (command === 'projects') void bridge.projects().then(setProjects)
      }),
    [],
  ) // a folder was chosen, now the files are copied
  const first = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ;(first.current ?? field.current)?.focus()
  }, [])
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setProblem('')
    try {
      await work()
    } catch (error: any) {
      setProblem(String(error?.message ?? error).replace(/^.*?Error: /, ''))
    }
    setProjects(await bridge.projects())
    setBusy(false)
    setCopying(null)
  }
  const change = (id: string) =>
    act(async () => {
      asked.current = id
      const problem = await bridge.chooseSaveFolder(id)
      if (problem) throw new Error(problem)
    })
  return (
    <div className="start">
      <TopStrip version={version} />
      <MenuBar />
      <main>
        <h1>Braid</h1>
        {projects.length > 0 && (
          <ul>
            {projects.map((p, i) => (
              <li key={p.id}>
                {renaming === p.id ? (
                  <NameForm
                    name={p.name}
                    done={() => setRenaming(null)}
                    save={(next) => act(() => bridge.renameProject(p.id, next))}
                  />
                ) : (
                  <div className="top">
                    <button
                      type="button"
                      ref={i ? undefined : first}
                      className="project"
                      disabled={busy}
                      onClick={() => void act(() => open(p.id))}
                    >
                      <b>{p.name}</b>
                      <small>
                        {[
                          p.chapters !== null && `${number(p.chapters)} ${p.chapters === 1 ? 'chapter' : 'chapters'}`,
                          p.words !== null && `${number(p.words)} words`,
                          when(p.openedAt),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </button>
                    <IconButton icon="pencil" label={`Rename ${p.name}`} onClick={() => setRenaming(p.id)} />
                    <IconButton
                      icon="bin"
                      label={`Delete ${p.name}`}
                      onClick={() => void act(() => bridge.deleteProject(p.id))}
                    />
                  </div>
                )}
                <div className="places">
                  {p.folders.home ? (
                    <Path path={p.folders.home} />
                  ) : (
                    <>
                      <Path name="Backups" path={p.folders.backups} />
                      <Path name="Word files" path={p.folders.words} />
                    </>
                  )}
                  <div className="links">
                    {(p.folders.home
                      ? ([['home', 'Open folder']] as const)
                      : ([
                          ['backups', 'Open backups'],
                          ['words', 'Open Word files'],
                        ] as const)
                    ).map(([which, label]) => (
                      <button key={which} type="button" onClick={() => void bridge.openProjectFolder(p.id, which)}>
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={busy}
                      title="Choose one folder for the backups and Word files of this project"
                      onClick={() => void change(p.id)}
                    >
                      {copying === p.id ? 'Copying your files…' : 'Change folder'}
                    </button>
                  </div>
                  {p.problem && (
                    <p className="problem" role="alert">
                      {p.problem}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="save-note">
          Note: Braid saves your files locally. We recommend choosing a save folder that syncs to the cloud, for example to
          OneDrive, so you won't lose your project in case something happens to your computer.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) void act(async () => open(await bridge.createProject(name)))
          }}
        >
          <input
            ref={field}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={projects.length ? 'Name of a new project' : 'What is your book called?'}
            aria-label="Name of a new project"
            spellCheck={false}
            maxLength={120}
          />
          <button type="submit" className="primary" disabled={busy || !name.trim()}>
            <Icon name="plus" />
            New project
          </button>
        </form>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <div className="update-row">
          <UpdateButton />
        </div>
      </main>
    </div>
  )
}
