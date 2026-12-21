const { randomUUID } = require('node:crypto')

// A workspace has one list of extra folders, and each of its profiles is a
// named choice of the folders in use. These functions change `config`, and the
// caller saves it.

// Until a workspace gets a profile of its own, the folders ticked in earlier
// versions make up its only one.
function profilesOf(config, workspace) {
  const saved = config.profiles[workspace]
  if (saved?.list?.length) return saved
  const folders = (config.extras[workspace] ?? []).filter((folder) => folder.on).map((folder) => folder.path)
  return { active: 'default', list: [{ id: 'default', name: 'Default', folders }] }
}

// The profile with the ID, or the one last used if there is no such profile.
function findProfile(config, workspace, id) {
  const { active, list } = profilesOf(config, workspace)
  return list.find((item) => item.id === id) ?? list.find((item) => item.id === active) ?? list[0]
}

// Keeps the profiles in the config, so that they can be changed.
function keepProfiles(config, workspace) {
  const profiles = profilesOf(config, workspace)
  config.profiles[workspace] = profiles
  config.extras[workspace] = (config.extras[workspace] ?? []).map(({ path }) => ({ path }))
  return profiles
}

function selectProfile(config, workspace, id) {
  const profile = findProfile(config, workspace, id)
  const profiles = profilesOf(config, workspace)
  if (profiles.active !== profile.id) keepProfiles(config, workspace).active = profile.id
}

// Changes the profile with the ID, or adds one that starts with the folders of
// the profile `from` and selects it. Gives the profile's ID.
function saveProfile(config, workspace, { id, name, promptId, from }) {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Enter a name')
  const same = (item) => item.id !== id && item.name.toLowerCase() === trimmed.toLowerCase()
  if (profilesOf(config, workspace).list.some(same)) throw new Error('Another profile has that name. Try a different one.')

  const profiles = keepProfiles(config, workspace)
  let profile = profiles.list.find((item) => item.id === id)
  if (id && !profile) throw new Error('That profile no longer exists.')
  if (!profile) {
    profile = { id: randomUUID(), folders: [...findProfile(config, workspace, from).folders] }
    profiles.list.push(profile)
    profiles.active = profile.id
  }
  profile.name = trimmed
  if (promptId) profile.promptId = promptId
  else delete profile.promptId
  return profile.id
}

function deleteProfile(config, workspace, id) {
  const profiles = keepProfiles(config, workspace)
  const rest = profiles.list.filter((item) => item.id !== id)
  if (!rest.length) throw new Error("The last profile can't be deleted.")
  profiles.list = rest
  if (profiles.active === id) profiles.active = rest[0].id
}

function setFolder(config, workspace, id, dir, on) {
  keepProfiles(config, workspace)
  const profile = findProfile(config, workspace, id)
  const folders = config.extras[workspace]
  if (!folders.some((folder) => folder.path === dir)) folders.push({ path: dir })
  profile.folders = profile.folders.filter((item) => item !== dir)
  if (on) profile.folders.push(dir)
  // Choosing a folder again also undoes its removal.
  if (config.dismissed[workspace]) {
    config.dismissed[workspace] = config.dismissed[workspace].filter((item) => item !== dir)
  }
}

// Removes a folder from the workspace and all its profiles, and stops
// suggesting it. Gives the names of the other profiles that used it.
function removeFolder(config, workspace, id, dir) {
  const profiles = keepProfiles(config, workspace)
  const current = findProfile(config, workspace, id)
  const others = profiles.list.filter((item) => item !== current && item.folders.includes(dir))
  config.extras[workspace] = config.extras[workspace].filter((folder) => folder.path !== dir)
  for (const profile of profiles.list) profile.folders = profile.folders.filter((item) => item !== dir)
  config.dismissed[workspace] = [...new Set([...(config.dismissed[workspace] ?? []), dir])]
  return others.map((item) => item.name)
}

// The workspace's folders and the suggested ones, with those the profile uses ticked.
function listFolders(config, workspace, id, suggested) {
  const { folders } = findProfile(config, workspace, id)
  const saved = (config.extras[workspace] ?? []).map((folder) => folder.path)
  const dismissed = config.dismissed[workspace] ?? []
  const extra = suggested.filter((dir) => !dismissed.includes(dir))
  return [...new Set([...saved, ...extra])].map((dir) => ({ path: dir, on: folders.includes(dir) }))
}

// Links and prompts name the profiles they show in, or none to show in all.
// They follow the projects to other computers, where profiles have other IDs
// but usually the same names.
function profileNames({ profiles }) {
  const names = Array.isArray(profiles) ? profiles.filter((name) => typeof name === 'string') : []
  return names.length ? { profiles: names } : {}
}

// The items with the profile renamed, or null if none of them names it.
function renameInItems(items, from, to) {
  const same = (name) => name.toLowerCase() === from.toLowerCase()
  if (!items.some((item) => item.profiles?.some(same))) return null
  return items.map((item) =>
    item.profiles ? { ...item, profiles: item.profiles.map((name) => (same(name) ? to : name)) } : item
  )
}

module.exports = {
  deleteProfile,
  findProfile,
  listFolders,
  profileNames,
  profilesOf,
  renameInItems,
  removeFolder,
  saveProfile,
  selectProfile,
  setFolder
}
