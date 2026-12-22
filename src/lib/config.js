const fs = require('node:fs')
const path = require('node:path')

const DEFAULTS = {
  // folders whose subfolders are workspaces
  roots: [],
  // workspaces added one by one
  workspaces: [],
  hotkey: 'Alt+Shift+Space',
  // workspace path -> [{ path }]. Until the workspace has an entry in
  // `profiles`, also `on` for the ticked ones, as in version 0.7 and earlier.
  extras: {},
  // workspace path -> { active, list: [{ id, name, folders, promptId }] }
  profiles: {},
  // workspace path -> removed folders, which are no longer suggested
  dismissed: {},
  // workspace path -> folders this app wrote to the workspace's Claude settings
  managed: {},
  // workspace path -> time of the last launch from here
  lastUsed: {},
  // workspace path -> 'cowork' for those that open there instead of in Code
  apps: {},
  // workspace path -> name shown instead of the folder's name
  names: {},
  // named groups of workspaces, as kept by lib/groups.js
  groups: [],
  // paths of workspaces left out of the list
  hidden: [],
  // sessions sent to the background from here
  sessions: [],
  // show that list after sending, instead of closing the popup
  showSent: true
}

function writeFileAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, text)
  fs.renameSync(temp, file)
}

function loadConfig(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return structuredClone(DEFAULTS)
    throw error
  }
  try {
    return { ...structuredClone(DEFAULTS), ...JSON.parse(text) }
  } catch {
    // Keep the unreadable file so nothing in it is lost.
    fs.renameSync(file, `${file}.unreadable-${Date.now()}`)
    return structuredClone(DEFAULTS)
  }
}

function saveConfig(file, config) {
  writeFileAtomic(file, JSON.stringify(config, null, 2) + '\n')
}

module.exports = { loadConfig, saveConfig, writeFileAtomic }
