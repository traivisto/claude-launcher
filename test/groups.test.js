const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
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
} = require('../src/lib/groups')

// Sorted by recent use, as the scan gives them
const workspaces = ['a', 'b', 'c', 'd', 'e'].map((path) => ({ path, name: path }))
const shown = (config) => arrange(workspaces, config.groups).map(({ name, workspaces: list }) => [name, list.map((item) => item.path).join('')])

test('without groups the list is one section without a name', () => {
  assert.deepEqual(shown({ groups: [] }), [[null, 'abcde']])
  const config = { groups: [] }
  createGroup(config, 'Empty')
  assert.deepEqual(shown(config), [[null, 'abcde']])
})

test('groups come in their order, Pinned first, the rest under Other', () => {
  const config = { groups: [] }
  const clients = createGroup(config, 'Clients')
  const tools = createGroup(config, 'Tools')
  moveToGroup(config, 'd', clients)
  moveToGroup(config, 'b', clients)
  moveToGroup(config, 'c', tools)
  moveToGroup(config, 'e', PINNED)
  assert.deepEqual(shown(config), [['Pinned', 'e'], ['Clients', 'bd'], ['Tools', 'c'], ['Other', 'a']])
  moveGroup(config, tools, -1)
  moveGroup(config, tools, -1)
  assert.deepEqual(config.groups.map((group) => group.name), ['Pinned', 'Tools', 'Clients'])
  assert.equal(groupOf(config, 'b').name, 'Clients')
})

test('a workspace is in one group at most, and a manual order is kept', () => {
  const config = { groups: [] }
  const clients = createGroup(config, 'Clients')
  for (const path of ['a', 'b', 'c']) moveToGroup(config, path, clients)
  moveToGroup(config, 'c', clients, 'a')
  assert.deepEqual(shown(config), [['Clients', 'cab'], ['Other', 'de']])
  orderGroup(config, clients, ['a', 'c'])
  assert.deepEqual(config.groups[0].members, ['a', 'c', 'b'])
  setGroup(config, clients, { sort: 'recent' })
  assert.deepEqual(shown(config), [['Clients', 'abc'], ['Other', 'de']])
  moveToGroup(config, 'b', null)
  assert.deepEqual(shown(config), [['Clients', 'ac'], ['Other', 'bde']])
})

test('missing members are kept but not shown', () => {
  const config = { groups: [{ id: 'x', name: 'Old', sort: 'manual', collapsed: true, members: ['gone', 'a'] }] }
  assert.deepEqual(shown(config), [['Old', 'a'], ['Other', 'bcde']])
  assert.equal(arrange(workspaces, config.groups)[0].collapsed, true)
})

test('names are checked, and Pinned cannot be renamed or deleted', () => {
  const config = { groups: [] }
  const id = createGroup(config, ' Clients ')
  assert.equal(config.groups[0].name, 'Clients')
  assert.throws(() => createGroup(config, 'clients'), /already a group/)
  assert.throws(() => createGroup(config, 'Other'), /already used/)
  assert.throws(() => createGroup(config, ' '), /Enter a name/)
  renameGroup(config, id, 'Customers')
  moveToGroup(config, 'a', PINNED)
  assert.throws(() => renameGroup(config, PINNED, 'Top'))
  assert.throws(() => deleteGroup(config, PINNED))
  moveToGroup(config, 'b', id)
  deleteGroup(config, id)
  assert.deepEqual(shown(config), [['Pinned', 'a'], ['Other', 'bcde']])
})
