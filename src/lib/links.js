const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { fileURLToPath } = require('node:url')
const { writeFileAtomic } = require('./config')
const { profileNames, renameInItems } = require('./profiles')

// A workspace's links live in the workspace, like its prompts. A page inside
// the workspace is kept as a relative path, so the link works on any computer.
function linkFile(workspace) {
  return path.join(workspace, '.claude', 'launcher-links.json')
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
    return JSON.parse(text.replace(/^\uFEFF/, '')).links.map(({ id, name, target, profiles }, index) => {
      if (typeof name !== 'string' || typeof target !== 'string') throw new Error('Not a link')
      return { id: String(id ?? `unnamed-${index}`), name, target, ...profileNames({ profiles }) }
    })
  } catch {
    throw new Error(`Couldn't read ${file}. Fix or remove it, then try again.`)
  }
}

function write(file, links) {
  writeFileAtomic(file, JSON.stringify({ links }, null, 2) + '\n')
}

// A scheme has at least two letters, so "C:\" is a path and not a link.
function isWebAddress(text) {
  return /^[a-z][a-z0-9+.-]+:/i.test(text)
}

// Gives { url } for a web page or { file } for a file or folder on this computer.
function resolveLink(workspace, target) {
  if (isWebAddress(target)) {
    let url
    try {
      url = new URL(target)
    } catch {
      throw new Error("That address isn't complete. Check it, then try again.")
    }
    if (url.protocol === 'file:') return { file: fileURLToPath(url) }
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Use an address that starts with https:// or a file on this computer.')
    }
    return { url: url.href }
  }
  if (path.isAbsolute(target)) return { file: path.resolve(target) }
  return { file: path.resolve(workspace, ...target.split(/[\\/]/)) }
}

// What to store for an address or path: web pages as they are, and files inside
// the workspace relative to it, with forward slashes so a Mac can read them too.
function storedTarget(workspace, text) {
  let target = text.trim()
  if (!target) throw new Error('Enter an address or choose a file')
  if (/^www\./i.test(target)) target = `https://${target}`
  const resolved = resolveLink(workspace, target)
  if (resolved.url) return resolved.url
  if (!fs.existsSync(resolved.file)) throw new Error(`${resolved.file} doesn't exist. Check the path, then try again.`)
  const relative = path.relative(workspace, resolved.file)
  const inside = relative && !relative.startsWith('..') && !path.isAbsolute(relative)
  return inside ? relative.split(path.sep).join('/') : resolved.file
}

function defaultName(target) {
  if (isWebAddress(target)) return new URL(target).hostname.replace(/^www\./, '')
  // "dashboard/index.html" says more as "dashboard".
  const parts = target.split(/[\\/]/).filter(Boolean)
  const last = parts.at(-1)
  return /^index\.html?$/i.test(last) && parts.length > 1 ? parts.at(-2) : last
}

function listLinks(workspace) {
  return read(linkFile(workspace))
}

// Adds a link, or changes the one with the same id in place.
function saveLink(workspace, { id, name, target, profiles }) {
  const stored = storedTarget(workspace, target)
  const link = {
    id: id ?? randomUUID(),
    name: name.trim() || defaultName(stored),
    target: stored,
    ...profileNames({ profiles })
  }
  const file = linkFile(workspace)
  const links = read(file)
  const index = links.findIndex((item) => item.id === link.id)
  if (index >= 0) links[index] = link
  else links.push(link)
  write(file, links)
  return link
}

function deleteLink(workspace, { id }) {
  const file = linkFile(workspace)
  const links = read(file)
  const rest = links.filter((link) => link.id !== id)
  if (rest.length !== links.length) write(file, rest)
}

function renameLinkProfile(workspace, from, to) {
  const file = linkFile(workspace)
  const links = renameInItems(read(file), from, to)
  if (links) write(file, links)
}

function findLink(workspace, id) {
  const link = listLinks(workspace).find((item) => item.id === id)
  if (!link) throw new Error('That link is no longer saved.')
  return link
}

module.exports = { deleteLink, findLink, linkFile, listLinks, renameLinkProfile, resolveLink, saveLink }
