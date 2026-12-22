const { randomUUID } = require('node:crypto')

// Workspaces can be put in named groups, shown in the list in the order of
// `config.groups`. The group with the ID `pinned` is always first. These
// functions change `config`, and the caller saves it.
//
// config.groups: [{ id, name, sort: 'recent' | 'manual', collapsed, members: [path] }]
// Members that are no longer found stay, as a drive may only be unplugged.

const PINNED = 'pinned'
const RESERVED = ['pinned', 'other']

function findGroup(config, id) {
  const group = config.groups.find((item) => item.id === id)
  if (!group) throw new Error('That group no longer exists')
  return group
}

function groupOf(config, workspace) {
  return config.groups.find((group) => group.members.includes(workspace))
}

function checkName(config, name, id) {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Enter a name')
  const lower = trimmed.toLowerCase()
  if (RESERVED.includes(lower)) throw new Error(`${trimmed} is already used by the launcher. Choose another name.`)
  if (config.groups.some((group) => group.id !== id && group.name.toLowerCase() === lower)) {
    throw new Error(`There is already a group called ${trimmed}`)
  }
  return trimmed
}

function pinnedGroup(config) {
  let pinned = config.groups.find((group) => group.id === PINNED)
  if (!pinned) {
    pinned = { id: PINNED, name: 'Pinned', sort: 'manual', collapsed: false, members: [] }
    config.groups.unshift(pinned)
  }
  return pinned
}

// Gives the new group's ID.
function createGroup(config, name) {
  const group = { id: randomUUID(), name: checkName(config, name), sort: 'recent', collapsed: false, members: [] }
  config.groups.push(group)
  return group.id
}

function renameGroup(config, id, name) {
  if (id === PINNED) throw new Error("Pinned can't be renamed")
  findGroup(config, id).name = checkName(config, name, id)
}

// Its workspaces stay in the list, under Other.
function deleteGroup(config, id) {
  if (id === PINNED) throw new Error("Pinned can't be deleted")
  findGroup(config, id)
  config.groups = config.groups.filter((group) => group.id !== id)
}

// Moves a group up (-1) or down (1). Pinned stays first.
function moveGroup(config, id, step) {
  if (id === PINNED) return
  const list = config.groups
  const index = list.findIndex((group) => group.id === id)
  if (index < 0) throw new Error('That group no longer exists')
  const target = index + step
  if (target < 0 || target >= list.length || list[target].id === PINNED) return
  ;[list[index], list[target]] = [list[target], list[index]]
}

function setGroup(config, id, changes) {
  const group = findGroup(config, id)
  if ('sort' in changes) group.sort = changes.sort === 'manual' ? 'manual' : 'recent'
  if ('collapsed' in changes) group.collapsed = Boolean(changes.collapsed)
}

// Moves a workspace to the group, or out of every group when `id` is null.
// With `before`, it goes in front of that workspace, and the group's order
// becomes manual.
function moveToGroup(config, workspace, id, before = null) {
  const target = id === PINNED ? pinnedGroup(config) : id ? findGroup(config, id) : null
  for (const group of config.groups) group.members = group.members.filter((item) => item !== workspace)
  if (!target) return
  const index = before ? target.members.indexOf(before) : -1
  if (index < 0) target.members.push(workspace)
  else target.members.splice(index, 0, workspace)
  if (before) target.sort = 'manual'
}

// Saves the order the group is shown in, for example after a workspace was
// moved in it. Members not shown, such as hidden ones, keep their place at the end.
function orderGroup(config, id, shown) {
  const group = findGroup(config, id)
  const known = shown.filter((item) => group.members.includes(item))
  group.members = [...known, ...group.members.filter((item) => !known.includes(item))]
  group.sort = 'manual'
}

// Splits the workspaces, already sorted by recent use, into the sections of the
// list. Empty groups are left out. Without any groups in use, gives a single
// section with no name, so that the list looks as it did before groups.
function arrange(workspaces, groups) {
  const byPath = new Map(workspaces.map((item) => [item.path, item]))
  const placed = new Set()
  const sections = []
  for (const group of groups) {
    const members = group.members.filter((path) => byPath.has(path) && !placed.has(path))
    if (!members.length) continue
    for (const path of members) placed.add(path)
    const list = group.sort === 'manual'
      ? members.map((path) => byPath.get(path))
      : workspaces.filter((item) => members.includes(item.path))
    sections.push({ id: group.id, name: group.name, sort: group.sort, collapsed: group.collapsed, workspaces: list })
  }
  const rest = workspaces.filter((item) => !placed.has(item.path))
  if (!sections.length) return [{ id: null, name: null, sort: 'recent', collapsed: false, workspaces: rest }]
  if (rest.length) sections.push({ id: null, name: 'Other', sort: 'recent', collapsed: false, workspaces: rest })
  return sections
}

module.exports = {
  PINNED,
  arrange,
  createGroup,
  deleteGroup,
  groupOf,
  moveGroup,
  moveToGroup,
  orderGroup,
  renameGroup,
  setGroup
}
