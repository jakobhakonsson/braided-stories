// The question a new project starts with. It is asked once for each project.
import { bridge } from './api'
import { Icon, Modal } from './ui'

/** Choosing a file can be called off, so this stays until the files are there: App.tsx closes it then. */
export function Beginning({ write }: { write: () => void }) {
  const way = (icon: string, title: string, text: string, run: () => void) => (
    <button type="button" className="way" onClick={run}>
      <Icon name={icon} />
      <b>{title}</b>
      <small>{text}</small>
    </button>
  )
  return (
    <Modal title="How do you want to start?" onClose={write} className="beginning">
      <div className="body">
        {way('pencil', 'Write from scratch', 'Start with an empty chapter', write)}
        {way('import', 'Import a document', 'Word, OpenOffice or plain text', () => bridge.importFiles(true))}
      </div>
    </Modal>
  )
}
