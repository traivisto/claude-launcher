const { app, BrowserWindow, Menu, Tray, dialog, globalShortcut, ipcMain, nativeImage, nativeTheme, screen, shell } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadConfig, saveConfig } = require('./lib/config')
const { scanWorkspaces, suggestFolders } = require('./lib/workspaces')
const { syncExtraFolders } = require('./lib/claude-settings')
const { attachmentsDir, newBatchDir, copyAttachments } = require('./lib/attachments')
const { deletePrompt, listPrompts, savePrompt } = require('./lib/prompts')
const { buildPrompt, desktopUrl, launchTerminal, needsPromptFile } = require('./lib/launch')

const HOME = process.env.CLAUDE_LAUNCHER_HOME || path.join(os.homedir(), '.claude-launcher')
// Records launches in dry-run.json instead of opening anything.
const DRY_RUN = Boolean(process.env.CLAUDE_LAUNCHER_DRY_RUN)
const CONFIG_FILE = path.join(HOME, 'config.json')
const PROJECTS_DIR = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects')
const ASSETS = path.join(__dirname, '..', 'assets')

fs.mkdirSync(HOME, { recursive: true })
app.setPath('userData', path.join(HOME, 'electron'))

let config
let window
let tray
let quitting = false
let hotkeyOk = false
let workspaces = []
let nextAttachment = 1
const attachments = new Map()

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
    width: 800,
    height: 650,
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

function showWindow(view = 'launch') {
  if (!window.isVisible()) {
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const [width, height] = window.getSize()
    window.setPosition(
      Math.round(workArea.x + (workArea.width - width) / 2),
      Math.round(workArea.y + (workArea.height - height) / 3)
    )
  }
  window.show()
  window.focus()
  window.webContents.send('shown', view)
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

// Folders and attachments

async function foldersFor(workspace) {
  const saved = config.extras[workspace] ?? []
  const suggested = await suggestFolders({ workspace, workspaces, projectsDir: PROJECTS_DIR })
  const extra = suggested
    .filter((dir) => !saved.some((folder) => folder.path === dir))
    .map((dir) => ({ path: dir, on: false }))
  return [...saved, ...extra].map((folder) => ({ ...folder, name: path.basename(folder.path) }))
}

function setFolder(workspace, dir, on) {
  const saved = (config.extras[workspace] ??= [])
  const folder = saved.find((item) => item.path === dir)
  if (folder) folder.on = on
  else saved.push({ path: dir, on })
  save()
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

async function launch({ workspace, prompt, attachmentIds, mode }) {
  if (!isDirectory(workspace)) throw new Error('That workspace no longer exists. Choose another.')
  const folders = (config.extras[workspace] ?? []).filter((folder) => folder.on).map((folder) => folder.path)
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
  let text = buildPrompt(prompt, files)
  if (needsPromptFile({ mode, workspace, prompt: text })) {
    batch ??= newBatchDir(shared)
    const file = path.join(batch, 'launcher-prompt.md')
    fs.writeFileSync(file, text)
    text = `My request is too long to pass directly. Read it from this file and carry it out: ${file}`
  }
  const readable = batch ? [...folders, shared] : folders

  if (mode === 'desktop') {
    // Earlier attachments stay readable, so older sessions keep working.
    const earlier = (config.managed[workspace] ?? []).includes(shared)
    const wanted = batch || !earlier ? readable : [...readable, shared]
    config.managed[workspace] = syncExtraFolders({
      workspace,
      wanted,
      managed: config.managed[workspace]
    })
    save()
    const url = desktopUrl({ workspace, prompt: text })
    if (DRY_RUN) record({ mode, url })
    else await shell.openExternal(url)
  } else {
    const options = { workspace, prompt: text, folders: readable, home: HOME }
    if (DRY_RUN) record({ mode, ...options })
    else await launchTerminal(options)
  }

  for (const id of attachmentIds) attachments.delete(id)
  config.lastUsed[workspace] = Date.now()
  save()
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
      return { error: error.message }
    }
  })
}

handle('state', async () => {
  const scan = await scanWorkspaces({ roots: config.roots, projectsDir: PROJECTS_DIR, lastUsed: config.lastUsed })
  workspaces = scan.workspaces
  return {
    workspaces,
    unreadable: scan.unreadable,
    roots: config.roots,
    hotkey: config.hotkey,
    hotkeyOk,
    canOpenAtLogin: app.isPackaged,
    openAtLogin: app.isPackaged && app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin
  }
})
handle('prompts', listPrompts)
handle('save-prompt', savePrompt)
handle('delete-prompt', deletePrompt)
handle('folders', foldersFor)
handle('set-folder', setFolder)
handle('pick-folder', async (workspace) => {
  const picked = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'multiSelections'] })
  for (const dir of picked.filePaths) setFolder(workspace, dir, true)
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
  const error = await shell.openPath(dir)
  if (error) throw new Error(error)
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => window && showWindow())
  app.on('before-quit', () => (quitting = true))
  app.on('will-quit', () => globalShortcut.unregisterAll())
  app.on('window-all-closed', () => {})
  app.on('activate', () => window && showWindow())
  app.whenReady().then(async () => {
    app.dock?.hide()
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'editMenu' }]) : null)
    config = loadConfig(CONFIG_FILE)
    await createWindow()
    createTray()
    hotkeyOk = registerHotkey(config.hotkey)
    const needsSetup = !config.roots.length || !hotkeyOk
    const hidden = process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAtLogin
    if (!hidden || needsSetup) showWindow(needsSetup ? 'settings' : 'launch')
  })
}
