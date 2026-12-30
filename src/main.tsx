import { createRoot } from 'react-dom/client'
import '@fontsource-variable/literata'
import '@fontsource-variable/literata/wght-italic.css'
import './styles.css'
import { bridge, store } from './api'
import { App } from './App'

const root = createRoot(document.getElementById('root')!)
Promise.all([store.overview(), bridge.settings()]).then(
  ([initial, settings]) => root.render(<App initial={initial} settings={settings} />),
  (error) => root.render(<p className="problem">Braid could not start: {String(error)}</p>),
)
