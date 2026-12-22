const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomic } = require('./config')

// A workspace's description lives in the workspace, so it follows the project
// to other computers, as saved prompts do.

const MAX_LENGTH = 120

function descriptionFile(workspace) {
  return path.join(workspace, '.claude', 'launcher-workspace.json')
}

function readFile(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch {
    // Missing or unreadable: the workspace has no description.
    return {}
  }
}

// One line of at most MAX_LENGTH characters.
function cleanDescription(text) {
  return [...String(text ?? '').replace(/\s+/g, ' ').trim()].slice(0, MAX_LENGTH).join('').trim()
}

function readDescription(workspace) {
  const { description } = readFile(descriptionFile(workspace))
  return typeof description === 'string' ? cleanDescription(description) : ''
}

// An empty description is removed, and so is the file if nothing else is in it.
function saveDescription(workspace, text) {
  const file = descriptionFile(workspace)
  const data = readFile(file)
  const description = cleanDescription(text)
  if (description) data.description = description
  else delete data.description
  if (Object.keys(data).length) writeFileAtomic(file, JSON.stringify(data, null, 2) + '\n')
  else fs.rmSync(file, { force: true })
  return description
}

module.exports = { MAX_LENGTH, cleanDescription, readDescription, saveDescription }
