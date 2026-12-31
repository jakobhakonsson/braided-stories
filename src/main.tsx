// Where the window begins: with the project you used last, or else with the start page.
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/literata'
import '@fontsource-variable/literata/wght-italic.css'
import './styles.css'
import { bridge, store } from './api'
import { App } from './App'
import { Start } from './Start'

const root = createRoot(document.getElementById('root')!)
async function showProject() {
  const [initial, settings] = await Promise.all([store.overview(), bridge.settings()])
  root.render(<App initial={initial} settings={settings} />)
}
// Leaving a project reloads the window, so nothing of one book can linger into the next.
async function begin() {
  await bridge.openRecent().catch(console.error) // then the start page shows, with the project still there
  const { project, version } = await bridge.settings()
  if (project) return showProject()
  root.render(
    <Start
      version={version}
      initial={await bridge.projects()}
      naming={await bridge.naming()}
      open={async (id) => {
        if (await bridge.openProject(id)) await showProject()
      }}
    />,
  )
}
begin().catch((error) => root.render(<p className="problem">Braid could not start: {String(error)}</p>))
