const assert = require('node:assert/strict')
const { test } = require('node:test')
const {
  deleteProfile,
  findProfile,
  listFolders,
  profilesOf,
  removeFolder,
  saveProfile,
  selectProfile,
  setFolder
} = require('../src/lib/profiles')

// As saved by version 0.7.0
const oldConfig = () => ({
  extras: { ws: [{ path: 'a', on: true }, { path: 'b', on: false }] },
  profiles: {},
  dismissed: {}
})
const ticked = (config, id) => findProfile(config, 'ws', id).folders
const names = (config) => profilesOf(config, 'ws').list.map((profile) => profile.name)

test('earlier ticks become the default profile, and reading changes nothing', () => {
  const config = oldConfig()
  assert.deepEqual(names(config), ['Default'])
  assert.deepEqual(listFolders(config, 'ws', undefined, ['b', 'c']), [
    { path: 'a', on: true },
    { path: 'b', on: false },
    { path: 'c', on: false }
  ])
  selectProfile(config, 'ws', 'default')
  assert.deepEqual(config, oldConfig())
  assert.deepEqual(listFolders(config, 'new', undefined, []), [])
})

test('a new profile starts from the current ticks and then changes on its own', () => {
  const config = oldConfig()
  const id = saveProfile(config, 'ws', { name: ' Analysis ', promptId: 'p1', from: 'default' })
  assert.deepEqual(names(config), ['Default', 'Analysis'])
  assert.equal(profilesOf(config, 'ws').active, id)
  setFolder(config, 'ws', id, 'b', true)
  setFolder(config, 'ws', id, 'a', false)
  assert.deepEqual(ticked(config, id), ['b'])
  assert.deepEqual(ticked(config, 'default'), ['a'])
  // Without an ID, and with an unknown one, the profile last used applies.
  assert.deepEqual(ticked(config), ['b'])
  assert.deepEqual(ticked(config, 'gone'), ['b'])
  selectProfile(config, 'ws', 'default')
  assert.deepEqual(ticked(config), ['a'])
})

test('a profile can be renamed and deleted, but the last one stays', () => {
  const config = oldConfig()
  const id = saveProfile(config, 'ws', { name: 'Analysis', promptId: 'p1' })
  assert.throws(() => saveProfile(config, 'ws', { name: ' ' }), /Enter a name/)
  assert.throws(() => saveProfile(config, 'ws', { name: 'default' }), /Another profile/)
  assert.throws(() => saveProfile(config, 'ws', { id: 'gone', name: 'x' }), /no longer exists/)
  saveProfile(config, 'ws', { id, name: 'analysis', promptId: '' })
  assert.deepEqual(findProfile(config, 'ws', id), { id, name: 'analysis', folders: ['a'] })
  deleteProfile(config, 'ws', id)
  assert.equal(profilesOf(config, 'ws').active, 'default')
  assert.throws(() => deleteProfile(config, 'ws', 'default'), /last profile/)
  assert.deepEqual(names(config), ['Default'])
})

test('a removed folder leaves every profile and is suggested again only after it is added', () => {
  const config = oldConfig()
  const id = saveProfile(config, 'ws', { name: 'Analysis' })
  assert.deepEqual(removeFolder(config, 'ws', id, 'a'), ['Default'])
  assert.deepEqual(ticked(config, 'default'), [])
  assert.deepEqual(listFolders(config, 'ws', id, ['a', 'c']).map((folder) => folder.path), ['b', 'c'])
  setFolder(config, 'ws', id, 'a', true)
  assert.deepEqual(removeFolder(config, 'ws', id, 'a'), [])
  setFolder(config, 'ws', id, 'a', true)
  assert.deepEqual(config.dismissed.ws, [])
  assert.deepEqual(ticked(config, id), ['a'])
})
