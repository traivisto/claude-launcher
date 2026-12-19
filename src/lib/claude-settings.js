const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomic } = require('./config')

// Makes the workspace's own Claude settings list `wanted` as extra folders.
// Folders in `managed` came from this app, so they go when no longer wanted;
// anything else in the file is the user's and stays as it is.
function syncExtraFolders({ workspace, wanted, managed = [] }) {
  const file = path.join(workspace, '.claude', 'settings.local.json')
  let settings = {}
  let exists = true
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw new Error(`Couldn't read ${file}. Fix or remove it, then try again.`)
    }
    exists = false
  }
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    throw new Error(`Couldn't read ${file}. Fix or remove it, then try again.`)
  }

  const current = settings.permissions?.additionalDirectories ?? []
  const own = current.filter((dir) => !managed.includes(dir))
  const added = wanted.filter((dir) => !own.includes(dir))
  const next = [...own, ...added]
  const same = next.length === current.length && next.every((dir, i) => dir === current[i])
  if (!same && (exists || next.length)) {
    settings.permissions = { ...settings.permissions, additionalDirectories: next }
    writeFileAtomic(file, JSON.stringify(settings, null, 2) + '\n')
  }
  return added
}

module.exports = { syncExtraFolders }
