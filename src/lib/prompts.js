const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomic } = require('./config')
const { profileNames, renameInItems } = require('./profiles')

// A workspace's prompts live in the workspace, and shared ones in the folder
// that holds the workspaces, so both follow the projects to other computers.
function promptFile(workspace, shared) {
  return shared
    ? path.join(path.dirname(workspace), 'launcher-prompts.json')
    : path.join(workspace, '.claude', 'launcher-prompts.json')
}

function read(file) {
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw new Error(`Couldn't read ${file}. Try again.`)
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, '')).prompts.map(({ id, name, text, profiles }, index) => {
      if (typeof name !== 'string' || typeof text !== 'string') throw new Error('Not a prompt')
      return { id: String(id ?? `unnamed-${index}`), name, text, ...profileNames({ profiles }) }
    })
  } catch {
    throw new Error(`Couldn't read ${file}. Fix or remove it, then try again.`)
  }
}

function write(file, prompts) {
  writeFileAtomic(file, JSON.stringify({ prompts }, null, 2) + '\n')
}

function listPrompts(workspace) {
  return [false, true].flatMap((shared) =>
    read(promptFile(workspace, shared)).map((prompt) => ({ ...prompt, shared }))
  )
}

function removeFrom(file, id) {
  const prompts = read(file)
  const rest = prompts.filter((prompt) => prompt.id !== id)
  if (rest.length !== prompts.length) write(file, rest)
}

// Adds a prompt, or changes the one with the same id and scope in place.
function savePrompt(workspace, { id, name, text, shared, first, profiles }) {
  if (!name.trim()) throw new Error('Enter a name')
  if (!text.trim()) throw new Error('Enter a prompt')
  // Profiles belong to one workspace, so they don't limit a shared prompt.
  const prompt = { id: id ?? randomUUID(), name: name.trim(), text, ...(shared ? {} : profileNames({ profiles })) }
  const file = promptFile(workspace, shared)
  const other = promptFile(workspace, !shared)
  // Read both before changing either, so a broken file stops the whole change.
  const prompts = read(file)
  read(other)

  const index = prompts.findIndex((item) => item.id === prompt.id)
  if (index >= 0) prompts.splice(index, 1)
  prompts.splice(first ? 0 : index >= 0 ? index : prompts.length, 0, prompt)
  write(file, prompts)
  if (id) removeFrom(other, id)
}

function deletePrompt(workspace, { id, shared }) {
  removeFrom(promptFile(workspace, shared), id)
}

function renamePromptProfile(workspace, from, to) {
  const file = promptFile(workspace, false)
  const prompts = renameInItems(read(file), from, to)
  if (prompts) write(file, prompts)
}

module.exports = { deletePrompt, listPrompts, promptFile, renamePromptProfile, savePrompt }
