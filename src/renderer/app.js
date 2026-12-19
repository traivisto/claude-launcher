const api = window.launcher
const $ = (id) => document.getElementById(id)
const isMac = api.platform === 'darwin'

let state = { workspaces: [], roots: [], unreadable: [] }
let selected = null
let attached = []
let launching = false

function setStatus(text, isError = false) {
  $('status').textContent = text
  $('status').classList.toggle('error', isError)
  $('escape-hint').hidden = Boolean(text)
}

// Calls the main process and shows any error in the footer.
async function call(channel, ...args) {
  try {
    return await api.call(channel, ...args)
  } catch (error) {
    setStatus(error.message, true)
    return undefined
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  svg.setAttribute('aria-hidden', 'true')
  use.setAttribute('href', `#icon-${name}`)
  svg.append(use)
  return svg
}

function removeButton(label, onClick) {
  const button = element('button', 'icon-button')
  button.append(icon('close'))
  button.setAttribute('aria-label', label)
  button.title = label
  button.onclick = onClick
  return button
}

// Workspaces

function matches() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean)
  return state.workspaces.filter((item) => words.every((word) => item.name.toLowerCase().includes(word)))
}

const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

function lastUsedText({ time, isClaude }) {
  if (!time) return isClaude ? 'Not opened yet' : 'No Claude files'
  const minutes = Math.floor((Date.now() - time) / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return relativeTime.format(-minutes, 'minute')
  if (minutes < 24 * 60) return relativeTime.format(-Math.floor(minutes / 60), 'hour')
  const text = relativeTime.format(-Math.floor(minutes / 60 / 24), 'day')
  return text[0].toUpperCase() + text.slice(1)
}

function renderWorkspaces() {
  const visible = matches()
  const rows = visible.map((item) => {
    const row = element('div', item.isClaude ? 'workspace' : 'workspace other')
    const tile = element('span', 'tile', [...item.name][0].toUpperCase())
    tile.setAttribute('aria-hidden', 'true')
    const text = element('span', 'workspace-text')
    text.append(element('span', 'workspace-name', item.name), element('span', 'small', lastUsedText(item)))
    row.append(tile, text)
    row.setAttribute('role', 'option')
    row.setAttribute('aria-selected', item.path === selected?.path)
    row.title = item.path
    row.onclick = () => select(item)
    row.ondblclick = () => launch('desktop')
    return row
  })
  if (!rows.length) {
    const text = state.workspaces.length
      ? 'No workspace matches. Try another name.'
      : 'Add a folder to scan in Settings.'
    rows.push(element('p', 'hint', text))
  }
  $('workspaces').replaceChildren(...rows)
  $('workspaces').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
}

function select(item) {
  const changed = item?.path !== selected?.path
  selected = item ?? null
  $('remembered').textContent = selected ? `Remembered for ${selected.name}` : ''
  renderWorkspaces()
  if (changed) {
    $('folders').replaceChildren()
    setStatus('')
    renderFolders()
  }
}

function move(step) {
  const visible = matches()
  if (!visible.length) return
  const index = visible.findIndex((item) => item.path === selected?.path)
  select(visible[Math.min(Math.max(index + step, 0), visible.length - 1)])
}

// Extra folders

async function renderFolders() {
  const workspace = selected
  if (!workspace) return
  const folders = await call('folders', workspace.path)
  if (!folders || workspace.path !== selected?.path) return
  const rows = folders.map((folder) => {
    const row = element('label', 'check')
    row.title = folder.path
    const box = element('input')
    box.type = 'checkbox'
    box.checked = folder.on
    box.onchange = () => call('set-folder', workspace.path, folder.path, box.checked)
    row.append(box, element('span', '', folder.name))
    return row
  })
  if (!rows.length) rows.push(element('p', 'hint', 'Add or drop folders Claude should also be able to use'))
  $('folders').replaceChildren(...rows)
}

// Attachments

function renderAttachments() {
  const chips = attached.map((item) => {
    const chip = element('div', 'chip')
    chip.title = item.name
    chip.append(
      icon(/\.(png|jpe?g|gif|webp|bmp|heic|svg)$/i.test(item.name) ? 'image' : 'file'),
      element('span', '', item.name),
      removeButton(`Remove ${item.name}`, () => {
        attached = attached.filter((other) => other.id !== item.id)
        call('remove-attachment', item.id)
        renderAttachments()
      })
    )
    return chip
  })
  if (!chips.length) chips.push(element('p', 'hint', 'Drop files anywhere in this window, or paste them'))
  $('attachments').replaceChildren(...chips)
}

async function addResult(result) {
  if (!result) return
  attached.push(...result.files)
  renderAttachments()
  if (result.folders.length && selected) {
    for (const folder of result.folders) await call('set-folder', selected.path, folder, true)
    await renderFolders()
  }
}

async function addFiles(files) {
  const paths = []
  for (const file of files) {
    const path = api.pathFor(file)
    if (path) paths.push(path)
    else {
      const item = await call('add-data', file.name || 'pasted-image.png', await file.arrayBuffer())
      if (item) attached.push(item)
    }
  }
  if (paths.length) await addResult(await call('add-paths', paths))
  renderAttachments()
}

// Launching

async function launch(mode) {
  if (launching) return
  if (!selected) return setStatus('Choose a workspace first', true)
  launching = true
  setStatus('Opening…')
  try {
    await api.call('launch', {
      workspace: selected.path,
      prompt: $('prompt').value,
      attachmentIds: attached.map((item) => item.id),
      mode
    })
    $('prompt').value = ''
    $('search').value = ''
    attached = []
    renderAttachments()
    setStatus('')
  } catch (error) {
    setStatus(error.message, true)
  } finally {
    launching = false
  }
}

// Settings

function readableHotkey(hotkey) {
  const names = isMac
    ? { Control: 'Control', Alt: 'Option', Super: 'Command' }
    : { Control: 'Ctrl', Super: 'Win' }
  return hotkey.split('+').map((key) => names[key] ?? key).join(' + ')
}

function hotkeyFrom(event) {
  const key = event.code.replace(/^(Key|Digit)/, '')
  if (!/^([A-Z0-9]|F\d{1,2}|Space)$/.test(key)) return null
  const modifiers = [
    event.ctrlKey && 'Control',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
    event.metaKey && 'Super'
  ].filter(Boolean)
  const usable = modifiers.some((name) => name !== 'Shift') || /^F\d/.test(key)
  return usable ? [...modifiers, key].join('+') : null
}

function renderSettings() {
  const rows = state.roots.map((root) => {
    const row = element('div', 'root')
    const missing = state.unreadable.includes(root)
    row.append(
      icon('folder'),
      element('span', '', missing ? `${root} (can't be opened)` : root),
      removeButton(`Remove ${root}`, async () => {
        await call('remove-root', root)
        await refresh()
      })
    )
    return row
  })
  if (!rows.length) rows.push(element('p', 'hint', 'Add the folder that holds your projects. Each folder inside it becomes a workspace.'))
  $('roots').replaceChildren(...rows)
  $('hotkey').value = readableHotkey(state.hotkey)
  $('open-at-login').checked = state.openAtLogin
  $('open-at-login').disabled = !state.canOpenAtLogin
}

function showView(view) {
  const settings = view === 'settings'
  $('settings-view').hidden = !settings
  $('launch-view').hidden = settings
  $('search-field').hidden = settings
  $('settings-title').hidden = !settings
  $('toggle-settings').hidden = settings
  $('back').hidden = !settings
  $('escape-text').textContent = settings ? 'Back' : 'Close, keep draft'
  $('terminal').hidden = settings
  $('desktop').hidden = settings
  setStatus('')
  if (settings && !state.hotkeyOk) {
    setStatus(`Another app uses ${readableHotkey(state.hotkey)}. Choose a different hotkey.`, true)
  }
  if (!settings) $('search').focus()
}

async function refresh() {
  const next = await call('state')
  if (!next) return
  state = next
  const current = state.workspaces.find((item) => item.path === selected?.path)
  select(current ?? matches()[0])
  renderSettings()
}

// Events

$('search').oninput = () => {
  const visible = matches()
  if (visible.some((item) => item.path === selected?.path)) renderWorkspaces()
  else select(visible[0])
}
$('terminal').onclick = () => launch('terminal')
$('desktop').onclick = () => launch('desktop')
$('toggle-settings').onclick = () => showView('settings')
$('back').onclick = () => showView('launch')
$('close').onclick = () => call('hide')
$('add-files').onclick = async () => addResult(await call('pick-files'))
$('add-folder').onclick = async () => {
  if (!selected) return
  await call('pick-folder', selected.path)
  await renderFolders()
}
$('add-root').onclick = async () => {
  await call('add-root')
  await refresh()
}
$('open-at-login').onchange = () => call('set-open-at-login', $('open-at-login').checked)
$('open-attachments').onclick = () => call('open-attachments')
$('hotkey').onkeydown = async (event) => {
  if (event.key === 'Tab' || event.key === 'Escape') return
  event.preventDefault()
  const hotkey = hotkeyFrom(event)
  if (!hotkey) return
  setStatus('')
  await call('set-hotkey', hotkey)
  await refresh()
}

document.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (event.key === 'Escape') {
    if (!$('settings-view').hidden) showView('launch')
    else call('hide')
    return
  }
  if (!$('settings-view').hidden) return
  if (event.key === 'Enter') {
    if (isMac ? event.metaKey : event.ctrlKey) {
      event.preventDefault()
      launch('terminal')
    } else if (!event.shiftKey && ['search', 'prompt'].includes(event.target.id)) {
      event.preventDefault()
      launch('desktop')
    }
  } else if (event.target.id === 'search' && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault()
    move(event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.target.id === 'search' && event.key === 'Tab' && !event.shiftKey) {
    event.preventDefault()
    $('prompt').focus()
  }
})

document.addEventListener('paste', (event) => {
  const files = [...event.clipboardData.files]
  if (!files.length || !$('settings-view').hidden) return
  event.preventDefault()
  addFiles(files)
})

document.addEventListener('dragover', (event) => {
  event.preventDefault()
  const usable = event.dataTransfer.types.includes('Files') && $('settings-view').hidden
  event.dataTransfer.dropEffect = usable ? 'copy' : 'none'
  $('drop').hidden = !usable
})
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) $('drop').hidden = true
})
document.addEventListener('drop', (event) => {
  event.preventDefault()
  $('drop').hidden = true
  const files = [...event.dataTransfer.files]
  if (files.length && $('settings-view').hidden) addFiles(files)
})

api.onShown(async (view) => {
  const hasDraft = $('prompt').value || $('search').value || attached.length
  if (!hasDraft) selected = null
  await refresh()
  showView(view)
})

if (isMac) {
  $('terminal-key').textContent = '⌘ Return'
  $('desktop-key').textContent = 'Return'
}
renderAttachments()
