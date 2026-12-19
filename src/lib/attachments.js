const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { historyDirName } = require('./workspaces')

function safeName(name) {
  // Names from a Mac can store "ä" as "a" plus separate dots (NFD). Claude
  // writes it as one character (NFC), which Windows treats as another file.
  const clean = path
    .basename(String(name))
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '')
  return clean || 'attachment'
}

// Each workspace gets its own folder, so a session can only read the files
// that were attached for that workspace.
function attachmentsDir(home, workspace) {
  return path.join(home, 'attachments', historyDirName(workspace))
}

function newBatchDir(dir) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
  fs.mkdirSync(dir, { recursive: true })
  return fs.mkdtempSync(path.join(dir, `${stamp}-`))
}

// items: [{ name, path }] for files on disk, [{ name, data }] for pasted ones.
async function copyAttachments(items, batchDir) {
  const used = new Set()
  const copied = []
  for (const item of items) {
    const { name, ext } = path.parse(safeName(item.name))
    let target = name + ext
    for (let n = 2; used.has(target.toLowerCase()); n++) target = `${name}-${n}${ext}`
    used.add(target.toLowerCase())
    const file = path.join(batchDir, target)
    if (item.data) await fsp.writeFile(file, item.data)
    else {
      try {
        await fsp.copyFile(item.path, file, fs.constants.COPYFILE_FICLONE)
      } catch {
        throw new Error(`Couldn't copy ${item.name}. Check that it still exists, or remove it.`)
      }
    }
    copied.push(file)
  }
  return copied
}

module.exports = { attachmentsDir, newBatchDir, copyAttachments, safeName }
