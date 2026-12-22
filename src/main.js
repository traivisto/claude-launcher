const { app, BrowserWindow, Menu, Notification, Tray, dialog, globalShortcut, ipcMain, nativeImage, nativeTheme, net, screen, shell } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadConfig, saveConfig } = require('./lib/config')
const { scanWorkspaces, suggestFolders } = require('./lib/workspaces')
const groups = require('./lib/groups')
const { readDescription, saveDescription } = require('./lib/descriptions')
const { syncExtraFolders } = require('./lib/claude-settings')
const { attachmentsDir, newBatchDir, copyAttachments } = require('./lib/attachments')
const { deletePrompt, listPrompts, renamePromptProfile, savePrompt } = require('./lib/prompts')
const { deleteLink, findLink, listLinks, renameLinkProfile, resolveLink, saveLink } = require('./lib/links')
const {
  deleteProfile,
  findProfile,
  listFolders,
  profilesOf,
  removeFolder,
  saveProfile,
  selectProfile,
  setFolder
} = require('./lib/profiles')
const { listSessions, openInDesktop, sendInBackground, sessionName, stopSession } = require('./lib/sessions')
const { SessionTracker } = require('./lib/tracker')
const { DOWNLOAD_PAGE, isNewer, latestVersion } = require('./lib/updates')
const { buildPrompt, claudeArgs, coworkUrl, desktopUrl, fitsInLink, launchTerminal, needsPromptFile } = require('./lib/launch')

const HOME = process.env.CLAUDE_LAUNCHER_HOME || path.join(os.homedir(), '.claude-launcher')
// Records launches in dry-run.json instead of opening anything.
const DRY_RUN = Boolean(process.env.CLAUDE_LAUNCHER_DRY_RUN)
const CONFIG_FILE = path.join(HOME, 'config.json')
const PROJECTS_DIR = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects')
const ASSETS = path.join(__dirname, '..', 'assets')
const DAY = 24 * 60 * 60 * 1000
const WIDTH = 800
const HEIGHT = 790

fs.mkdirSync(HOME, { recursive: true })
app.setPath('userData', path.join(HOME, 'electron'))
// Windows shows notifications only for an app with an ID.
app.setAppUserModelId('com.traivisto.claude-launcher')
// The popup is simple enough to draw without the GPU, which saves about 80 MB
// of memory. Only measured on Windows.
if (process.platform === 'win32') app.disableHardwareAcceleration()

let config
let window
let tray
let tracker
let quitting = false
let hotkeyOk = false
let workspaces = []
// The latest release, once GitHub has answered
let latest = null
let checkedAt = 0
let nextAttachment = 1
const attachments = new Map()
// Keeps notifications alive until they are used, so clicks aren't lost.
const notifications = new Set()

function save() {
  saveConfig(CONFIG_FILE, config)
}

function isDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory()
  } catch {
    return false
  }
}

// Window, tray and hotkey

function createWindow() {
  window = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e23' : '#ffffff',
    show: false,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    title: 'Claude Launcher',
    icon: path.join(ASSETS, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    window.hide()
  })
  return window.loadFile(path.join(__dirname, 'renderer', 'index.html'))
}

function showWindow(view = 'launch', error = '') {
  if (!window.isVisible()) {
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    // A small or heavily scaled screen may not have room for the full height.
    const height = Math.min(HEIGHT, workArea.height)
    window.setBounds({
      x: Math.round(workArea.x + (workArea.width - WIDTH) / 2),
      y: Math.round(workArea.y + (workArea.height - height) / 3),
      width: WIDTH,
      height
    })
  }
  window.show()
  window.focus()
  window.webContents.send('shown', view, error)
  checkForUpdate()
}

function toggleWindow() {
  if (window.isVisible() && window.isFocused()) window.hide()
  else showWindow()
}

function registerHotkey(hotkey) {
  globalShortcut.unregisterAll()
  try {
    return globalShortcut.register(hotkey, toggleWindow)
  } catch {
    return false
  }
}

function createTray() {
  const image = nativeImage.createFromPath(path.join(ASSETS, 'tray.png'))
  tray = new Tray(image)
  tray.setToolTip('Claude Launcher')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open launcher', click: () => showWindow() },
      { label: 'Settings', click: () => showWindow('settings') },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() }
    ])
  )
  if (process.platform !== 'darwin') tray.on('click', () => showWindow())
}

// Updates

function updateInfo() {
  const version = app.getVersion()
  return { version, checked: Boolean(latest), newer: latest && isNewer(latest, version) ? latest : null }
}

// Asks GitHub at most once a day. A failed check is tried again the next time
// the popup opens.
async function checkForUpdate() {
  if (Date.now() - checkedAt < DAY) return
  const before = checkedAt
  checkedAt = Date.now()
  try {
    latest = await latestVersion(net.fetch)
    window.webContents.send('update', updateInfo())
  } catch (error) {
    checkedAt = before
    console.error('update check', error.message)
  }
}

// Sessions running in the background

function createTracker() {
  tracker = new SessionTracker({
    // A dry run never asks the claude command about sessions.
    list: DRY_RUN ? async () => new Map(config.sessions.map((item) => [item.id, item])) : () => listSessions(),
    sessions: config.sessions,
    save: (sessions) => {
      config.sessions = sessions
      save()
    },
    onChange: (sessions) => {
      window.webContents.send('sessions', sessions)
      showTrayCount(sessions)
    },
    onAttention: notify
  })
  showTrayCount(tracker.sessions)
}

function showTrayCount(sessions) {
  const waiting = sessions.filter((session) => session.state === 'waiting').length
  tray.setToolTip(waiting ? `Claude Launcher: ${waiting} waiting for you` : 'Claude Launcher')
}

function notify(session) {
  const body = {
    working: 'Sent to Claude. Click to see the list.',
    waiting: 'Claude needs your answer. Click to see the options.',
    done: 'Claude is done. Click to open in the desktop app.',
    failed: 'The session ended with an error. Click to open in the desktop app.'
  }[session.state]
  const notification = new Notification({ title: session.name, body })
  const forget = () => notifications.delete(notification)
  notifications.add(notification)
  notification.on('click', () => {
    forget()
    if (['working', 'waiting'].includes(session.state)) showWindow('sent')
    else openSession(session.id).catch((error) => showWindow('sent', error.message))
  })
  notification.on('failed', (_event, error) => {
    forget()
    console.error('notification', error)
  })
  notification.show()
}

async function openSession(id) {
  const session = tracker.sessions.find((item) => item.id === id)
  if (!session) throw new Error('That session is no longer in the list.')
  if (DRY_RUN) record({ mode: 'open-session', ...session })
  else await openInDesktop(session)
  tracker.remove(id)
  window.hide()
}

async function openSessionInTerminal(id) {
  const session = tracker.sessions.find((item) => item.id === id)
  if (!session) throw new Error('That session is no longer in the list.')
  await openTerminal({ workspace: session.workspace, args: ['attach', id] })
  window.hide()
}

async function openTerminal(options) {
  if (DRY_RUN) record({ mode: 'terminal', ...options })
  else await launchTerminal({ ...options, home: HOME })
}

// Folders and attachments

async function foldersFor(workspace, profile) {
  const suggested = await suggestFolders({ workspace, workspaces, projectsDir: PROJECTS_DIR })
  return listFolders(config, workspace, profile, suggested).map((folder) => ({
    ...folder,
    name: config.names[folder.path] ?? path.basename(folder.path)
  }))
}

async function openPath(target) {
  const error = await shell.openPath(target)
  if (error) throw new Error(error)
}

async function openFolder(workspace, where) {
  if (!isDirectory(workspace)) throw new Error('That workspace no longer exists. Choose another.')
  if (DRY_RUN) record({ mode: where, workspace })
  else if (where === 'files') await openPath(workspace)
  else await launchTerminal({ workspace, home: HOME })
  window.hide()
}

// Shows the menu of a workspace in the list and gives the chosen action.
function workspaceMenu(workspace) {
  const isMac = process.platform === 'darwin'
  const current = groups.groupOf(config, workspace)?.id ?? null
  const named = config.groups.filter((group) => group.id !== groups.PINNED)
  return new Promise((resolve) => {
    const item = (label, action) => ({ label, click: () => resolve(action) })
    const choice = (label, id) => ({ label, type: 'radio', checked: current === id, click: () => resolve(`group:${id ?? ''}`) })
    Menu.buildFromTemplate([
      item(isMac ? 'Open in Finder' : 'Open in File Explorer', 'files'),
      item(isMac ? 'Open in Terminal' : 'Open in PowerShell', 'shell'),
      item('Name and description…', 'rename'),
      { type: 'separator' },
      current === groups.PINNED ? item('Unpin', 'group:') : item('Pin to top', `group:${groups.PINNED}`),
      {
        label: 'Move to group',
        submenu: [
          ...named.map((group) => choice(group.name, group.id)),
          ...(named.length ? [{ type: 'separator' }] : []),
          item('New group…', 'new-group'),
          ...(current ? [item('No group', 'group:')] : [])
        ]
      },
      { type: 'separator' },
      item('Hide workspace', 'hide')
    ]).popup({
      window,
      // The menu may close just before the click arrives.
      callback: () => setTimeout(() => resolve(null), 200)
    })
  })
}

// Sorts dropped or picked paths into attachments and extra folders.
function addPaths(paths) {
  const result = { files: [], folders: [] }
  for (const file of paths) {
    if (isDirectory(file)) result.folders.push(file)
    else if (fs.existsSync(file)) result.files.push(addAttachment({ name: path.basename(file), path: file }))
  }
  return result
}

function addAttachment(item) {
  const id = nextAttachment++
  attachments.set(id, item)
  return { id, name: item.name }
}

// Launching

async function launch({ workspace, profile, prompt, attachmentIds, mode }) {
  if (!isDirectory(workspace)) throw new Error('That workspace no longer exists. Choose another.')
  // The profile may have been found by searching, which alone doesn't select it.
  selectProfile(config, workspace, profile)
  const folders = [...findProfile(config, workspace, profile).folders]
  const missing = folders.find((dir) => !isDirectory(dir))
  if (missing) throw new Error(`${missing} no longer exists. Untick it, then try again.`)

  const items = attachmentIds.map((id) => attachments.get(id)).filter(Boolean)
  const shared = attachmentsDir(HOME, workspace)
  let batch
  let files = []
  if (items.length) {
    batch = newBatchDir(shared)
    files = await copyAttachments(items, batch)
  }
  if (mode === 'cowork') {
    await openInCowork({ workspace, prompt: prompt.trim(), folders, files, batch, shared })
    return finishLaunch(workspace, attachmentIds)
  }
  let text = buildPrompt(prompt, files)
  if (needsPromptFile({ mode, workspace, prompt: text })) {
    batch ??= newBatchDir(shared)
    const file = path.join(batch, 'launcher-prompt.md')
    fs.writeFileSync(file, text)
    text = `My request is too long to pass directly. Read it from this file and carry it out: ${file}`
  }
  const readable = batch ? [...folders, shared] : folders

  if (mode !== 'terminal') {
    // Earlier attachments stay readable, so older sessions keep working.
    const earlier = (config.managed[workspace] ?? []).includes(shared)
    const wanted = batch || !earlier ? readable : [...readable, shared]
    config.managed[workspace] = syncExtraFolders({
      workspace,
      wanted,
      managed: config.managed[workspace]
    })
    save()
  }

  if (mode === 'background') {
    if (!prompt.trim()) throw new Error('Write a prompt first')
    const name = sessionName(prompt)
    if (DRY_RUN) record({ mode, workspace, prompt: text, name })
    const id = DRY_RUN ? Date.now().toString(16).slice(-8) : await sendInBackground({ workspace, prompt: text, name })
    tracker.add({ id, name, workspace })
    if (config.showSent) {
      // The popup stays open and shows the session in its list.
      rememberLaunch(workspace, attachmentIds)
      return id
    }
    notify({ id, name, state: 'working' })
  } else if (mode === 'desktop') {
    const url = desktopUrl({ workspace, prompt: text })
    if (DRY_RUN) record({ mode, url })
    else await shell.openExternal(url)
  } else {
    await openTerminal({ workspace, args: claudeArgs({ prompt: text, folders: readable }) })
  }

  finishLaunch(workspace, attachmentIds)
}

async function openInCowork({ workspace, prompt, folders, files, batch, shared }) {
  let url = coworkUrl({ prompt, folders: [workspace, ...folders], files })
  if (!fitsInLink(url)) {
    // Hand over one folder that holds the request and every attachment.
    batch ??= newBatchDir(shared)
    const file = path.join(batch, 'launcher-prompt.md')
    fs.writeFileSync(file, buildPrompt(prompt, files.map((item) => path.basename(item))))
    const text = `My request is too long to pass directly. Read it from launcher-prompt.md in the folder ${path.basename(batch)} and carry it out.`
    url = coworkUrl({ prompt: text, folders: [workspace, ...folders, batch], files: [] })
  }
  if (!fitsInLink(url)) throw new Error('Too many extra folders for Cowork. Untick some, then try again.')
  if (DRY_RUN) record({ mode: 'cowork', url })
  else await shell.openExternal(url)
}

function rememberLaunch(workspace, attachmentIds) {
  for (const id of attachmentIds) attachments.delete(id)
  config.lastUsed[workspace] = Date.now()
  save()
}

function finishLaunch(workspace, attachmentIds) {
  rememberLaunch(workspace, attachmentIds)
  window.hide()
}

function record(details) {
  fs.writeFileSync(path.join(HOME, 'dry-run.json'), JSON.stringify(details, null, 2))
}

// Requests from the popup. Errors come back as text the popup can show.

function handle(channel, action) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { value: await action(...args) }
    } catch (error) {
      console.error(channel, error)
      return { error: error.message, needsTrust: error.needsTrust }
    }
  })
}

handle('state', async () => {
  const scan = await scanWorkspaces({ roots: config.roots, single: config.workspaces, projectsDir: PROJECTS_DIR, lastUsed: config.lastUsed })
  workspaces = scan.workspaces
    .filter((item) => !config.hidden.includes(item.path))
    .map((item) => ({
      ...item,
      label: config.names[item.path] ?? item.name,
      description: readDescription(item.path),
      app: config.apps[item.path] ?? 'code',
      profiles: profilesOf(config, item.path)
    }))
  const sections = groups.arrange(workspaces, config.groups).map(({ workspaces: list, ...section }) => ({
    ...section,
    paths: list.map((item) => item.path)
  }))
  return {
    workspaces,
    sections,
    groups: config.groups.map(({ id, name, sort, members }) => ({
      id,
      name,
      sort,
      count: members.filter((member) => workspaces.some((item) => item.path === member)).length
    })),
    unreadable: scan.unreadable,
    hidden: config.hidden.map((dir) => ({ path: dir, name: config.names[dir] ?? path.basename(dir) })),
    update: updateInfo(),
    roots: config.roots,
    single: config.workspaces,
    hotkey: config.hotkey,
    hotkeyOk,
    sessions: tracker.sessions,
    showSent: config.showSent,
    canOpenAtLogin: app.isPackaged,
    openAtLogin: app.isPackaged && app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin
  }
})
handle('sessions', async () => {
  await tracker.refresh()
  return tracker.sessions
})
handle('open-session', openSession)
handle('open-session-in-terminal', openSessionInTerminal)
handle('stop-session', async (id) => {
  if (!DRY_RUN) await stopSession(id)
  await tracker.refresh()
})
handle('set-show-sent', (showSent) => {
  config.showSent = showSent
  save()
})
handle('remove-session', (id) => tracker.remove(id))
handle('review-trust', async (workspace) => {
  await openTerminal({ workspace, args: [] })
  window.hide()
})
handle('prompts', listPrompts)
handle('save-prompt', savePrompt)
handle('delete-prompt', deletePrompt)
handle('links', listLinks)
handle('save-link', saveLink)
handle('delete-link', deleteLink)
handle('open-link', async (workspace, id) => {
  // The address comes from the saved file, not from the popup.
  const { url, file } = resolveLink(workspace, findLink(workspace, id).target)
  if (file && !fs.existsSync(file)) throw new Error(`${file} no longer exists. Edit the link, then try again.`)
  if (DRY_RUN) record({ mode: 'link', url, file })
  else if (url) await shell.openExternal(url)
  else await openPath(file)
  window.hide()
})
handle('pick-link-file', async (workspace) => {
  const picked = await dialog.showOpenDialog(window, {
    defaultPath: workspace,
    properties: ['openFile'],
    filters: [{ name: 'Web pages', extensions: ['html', 'htm'] }, { name: 'All files', extensions: ['*'] }]
  })
  return picked.filePaths[0] ?? null
})
handle('folders', foldersFor)
handle('set-folder', (workspace, profile, dir, on) => {
  setFolder(config, workspace, profile, dir, on)
  save()
})
handle('remove-folder', (workspace, profile, dir) => {
  const others = removeFolder(config, workspace, profile, dir)
  save()
  return others
})
handle('select-profile', (workspace, id) => {
  selectProfile(config, workspace, id)
  save()
})
handle('save-profile', (workspace, details) => {
  const before = structuredClone(profilesOf(config, workspace))
  const id = saveProfile(config, workspace, details)
  const from = before.list.find((item) => item.id === id)?.name
  const to = findProfile(config, workspace, id).name
  if (from && from !== to) {
    try {
      renameLinkProfile(workspace, from, to)
      renamePromptProfile(workspace, from, to)
    } catch (error) {
      config.profiles[workspace] = before
      throw error
    }
  }
  save()
})
handle('delete-profile', (workspace, id) => {
  deleteProfile(config, workspace, id)
  save()
})
handle('open-folder', openFolder)
handle('workspace-menu', workspaceMenu)
handle('set-app', (workspace, name) => {
  if (name === 'cowork') config.apps[workspace] = name
  else delete config.apps[workspace]
  save()
})
handle('create-group', (name, workspace) => {
  const id = groups.createGroup(config, name)
  if (workspace) groups.moveToGroup(config, workspace, id)
  save()
  return id
})
handle('rename-group', (id, name) => {
  groups.renameGroup(config, id, name)
  save()
})
handle('delete-group', (id) => {
  groups.deleteGroup(config, id)
  save()
})
handle('move-group', (id, step) => {
  groups.moveGroup(config, id, step)
  save()
})
handle('set-group', (id, changes) => {
  groups.setGroup(config, id, changes)
  save()
})
handle('move-to-group', (workspace, id, before) => {
  groups.moveToGroup(config, workspace, id || null, before)
  save()
})
handle('order-group', (id, shown) => {
  groups.orderGroup(config, id, shown)
  save()
})
// An empty name, or the folder's own, shows the folder's name again. The
// description is saved in the workspace.
handle('save-details', (workspace, { name, description }) => {
  const trimmed = name.trim()
  if (!trimmed || trimmed === path.basename(workspace)) delete config.names[workspace]
  else config.names[workspace] = trimmed
  save()
  saveDescription(workspace, description)
})
handle('set-hidden', (workspace, hidden) => {
  config.hidden = config.hidden.filter((item) => item !== workspace)
  if (hidden) config.hidden.push(workspace)
  save()
})
handle('open-download-page', async () => {
  if (DRY_RUN) record({ mode: 'download-page', url: DOWNLOAD_PAGE })
  else await shell.openExternal(DOWNLOAD_PAGE)
  window.hide()
})
handle('pick-folder', async (workspace, profile) => {
  const picked = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'multiSelections'] })
  for (const dir of picked.filePaths) setFolder(config, workspace, profile, dir, true)
  save()
})
handle('pick-files', async () => {
  const picked = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'] })
  return addPaths(picked.filePaths)
})
handle('add-paths', addPaths)
handle('add-data', (name, data) => addAttachment({ name, data: Buffer.from(data) }))
handle('remove-attachment', (id) => void attachments.delete(id))
handle('launch', launch)
handle('hide', () => window.hide())
handle('add-root', async () => {
  const picked = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'multiSelections'] })
  config.roots = [...new Set([...config.roots, ...picked.filePaths])]
  save()
})
handle('remove-root', (root) => {
  config.roots = config.roots.filter((item) => item !== root)
  save()
})
handle('add-workspace', async () => {
  const picked = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'multiSelections'] })
  config.workspaces = [...new Set([...config.workspaces, ...picked.filePaths])]
  config.hidden = config.hidden.filter((dir) => !picked.filePaths.includes(dir))
  save()
})
handle('remove-workspace', (dir) => {
  config.workspaces = config.workspaces.filter((item) => item !== dir)
  save()
})
handle('set-hotkey', (hotkey) => {
  if (!registerHotkey(hotkey)) {
    hotkeyOk = registerHotkey(config.hotkey)
    throw new Error('Another app uses that hotkey. Try a different one.')
  }
  hotkeyOk = true
  config.hotkey = hotkey
  save()
})
handle('set-open-at-login', (openAtLogin) => {
  app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })
})
handle('open-attachments', async () => {
  const dir = path.join(HOME, 'attachments')
  fs.mkdirSync(dir, { recursive: true })
  await openPath(dir)
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('before-quit', () => (quitting = true))
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => {})
  // A Mac also sends this during a normal start, which must be able to stay hidden.
  app.on('activate', () => tracker && showWindow())
  const started = app.whenReady().then(async () => {
    app.dock?.hide()
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'editMenu' }]) : null)
    config = loadConfig(CONFIG_FILE)
    await createWindow()
    createTray()
    createTracker()
    hotkeyOk = registerHotkey(config.hotkey)
    const needsSetup = !(config.roots.length || config.workspaces.length) || !hotkeyOk
    const hidden = process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAtLogin
    checkForUpdate()
    if (!hidden || needsSetup) showWindow(needsSetup ? 'settings' : 'launch')
  })
  // Opening the app again while it starts waits until the popup can answer.
  app.on('second-instance', () => started.then(() => showWindow()))
}
