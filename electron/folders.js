// Where a project's backups and Word files go. Once you chose a save folder (saveDir) for it, that is
// a folder with the project's name in there. Before 0.17 the two had separate places for all
// projects, and they stay there until you choose.
const fs = require('node:fs')
const path = require('node:path')
const { listBackups } = require('./backup')

function foldersOf({ folder, saveDir }, { backupDir, wordDir }) {
  if (!saveDir) return { backups: path.join(backupDir, folder), words: path.join(wordDir, folder) }
  const home = path.join(saveDir, folder)
  return { home, backups: path.join(home, 'Backups'), words: path.join(home, 'Word files') }
}

/** Everything Braid does with files in there, tried once: write, rename, delete. Throws when something is refused. */
function tryFolder(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `Braid test ${process.pid}.tmp`)
  try {
    fs.writeFileSync(file, 'Braid was checking whether it can save here. You can delete this file.')
    fs.renameSync(file, file + '2')
  } finally {
    for (const f of [file, file + '2']) fs.rmSync(f, { force: true })
  }
}

/** Copies backups to another folder. What is there already stays, and the old ones stay where they are. */
function copyBackups(from, to) {
  if (path.resolve(from) === path.resolve(to)) return
  for (const name of listBackups(from)) {
    const target = path.join(to, name)
    if (fs.existsSync(target)) continue
    fs.mkdirSync(to, { recursive: true })
    fs.copyFileSync(path.join(from, name), target + '.tmp')
    fs.renameSync(target + '.tmp', target)
  }
}

module.exports = { foldersOf, tryFolder, copyBackups }
