const api = window.launcher
const $ = (id) => document.getElementById(id)
const isMac = api.platform === 'darwin'

let state = { workspaces: [], hidden: [], roots: [], unreadable: [], sessions: [] }
let selected = null
let attached = []
let launching = false
// Settles once the workspaces have been read after the popup opens
let ready = Promise.resolve()
let prompts = []
let editingPrompts = false
let openPrompt = null
let links = []
let editingLinks = false
let openLinkItem = null
// The session just sent, while the list that opened after sending is showing
let sentId = null

function setStatus(text, isError = false) {
  $('status').textContent = text
  $('status').classList.toggle('error', isError)
  $('escape-hint').hidden = Boolean(text)
  $('review-trust').hidden = true
}

async function request(channel, ...args) {
  const { value, error, needsTrust } = await api.invoke(channel, ...args)
  if (error) throw Object.assign(new Error(error), { needsTrust })
  return value
}

// Calls the main process and shows any error in the footer.
async function call(channel, ...args) {
  try {
    return await request(channel, ...args)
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
      : state.hidden.length
        ? 'Every workspace is hidden. Show them again in Settings.'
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
  showActions()
  if (changed) {
    $('folders').replaceChildren()
    setStatus('')
    prompts = []
    showPrompts()
    loadPrompts()
    links = []
    showLinks()
    loadLinks()
    renderFolders()
  }
}

function move(step) {
  const visible = matches()
  if (!visible.length) return
  const index = visible.findIndex((item) => item.path === selected?.path)
  select(visible[Math.min(Math.max(index + step, 0), visible.length - 1)])
}

async function hideWorkspace() {
  if (!selected) return
  const { name, path } = selected
  try {
    await request('set-hidden', path, true)
    await refresh()
    $('search').focus()
    setStatus(`${name} is hidden. Show it again in Settings.`)
  } catch (error) {
    setStatus(error.message, true)
  }
}

// Saved prompts

async function loadPrompts() {
  const workspace = selected
  if (!workspace) return
  const found = await call('prompts', workspace.path)
  if (!found || workspace.path !== selected?.path) return
  prompts = found
  showPrompts()
}

function showPrompts() {
  const buttons = prompts.map((prompt, index) => {
    const button = element('button', 'saved-prompt')
    button.title = prompt.text
    if (prompt.shared) button.append(icon('globe'))
    button.append(element('span', '', prompt.name))
    if (editingPrompts) {
      button.setAttribute('aria-label', `Edit ${prompt.name}`)
      button.append(icon('edit'))
    } else if (index < 9) button.append(element('span', 'small', String(index + 1)))
    button.onclick = () => (editingPrompts ? openPromptDialog(prompt) : usePrompt(prompt))
    return button
  })
  if (!buttons.length) buttons.push(element('p', 'hint', 'Write a prompt below, then save it for next time'))
  $('prompts').replaceChildren(...buttons)
  $('edit-prompts').hidden = !prompts.length && !editingPrompts
  $('edit-prompts').textContent = editingPrompts ? 'Done' : 'Edit'
  $('edit-prompts').setAttribute('aria-pressed', editingPrompts)
  markUsedPrompt()
}

function markUsedPrompt() {
  const text = $('prompt').value
  showActions()
  ;[...$('prompts').querySelectorAll('button')].forEach((button, index) => {
    button.classList.toggle('used', !editingPrompts && prompts[index].text === text)
  })
}

function usePrompt(prompt) {
  const replaced = $('prompt').value.trim() && !prompts.some((item) => item.text === $('prompt').value)
  $('prompt').focus()
  $('prompt').select()
  // Unlike setting the value, this lets Ctrl+Z bring back the earlier text.
  document.execCommand('insertText', false, prompt.text)
  setStatus(replaced ? `${isMac ? '⌘' : 'Ctrl+'}Z brings back your text` : '')
}

function openPromptDialog(prompt) {
  openPrompt = prompt
  $('prompt-dialog-title').textContent = prompt ? 'Edit prompt' : 'Save prompt'
  $('prompt-name').value = prompt?.name ?? ''
  $('prompt-text').value = prompt?.text ?? $('prompt').value
  $('prompt-shared').checked = prompt?.shared ?? false
  $('prompt-delete').hidden = !prompt
  $('prompt-first').hidden = !prompt
  $('prompt-error').textContent = ''
  showPromptPlace()
  $('prompt-dialog').showModal()
  $('prompt-name').focus()
}

function showPromptPlace() {
  $('prompt-place').textContent = $('prompt-shared').checked
    ? 'Saved in the folder that holds your workspaces'
    : `Saved in the .claude folder of ${selected.name}`
}

async function changePrompt(channel, details) {
  try {
    await request(channel, selected.path, details)
    $('prompt-dialog').close()
    await loadPrompts()
  } catch (error) {
    $('prompt-error').textContent = error.message
  }
}

function saveOpenPrompt(first) {
  return changePrompt('save-prompt', {
    id: openPrompt?.id,
    name: $('prompt-name').value,
    text: $('prompt-text').value,
    shared: $('prompt-shared').checked,
    first
  })
}

// Links to pages the workspace has, such as a dashboard

async function loadLinks() {
  const workspace = selected
  if (!workspace) return
  const found = await call('links', workspace.path)
  if (!found || workspace.path !== selected?.path) return
  links = found
  showLinks()
}

function showLinks() {
  const buttons = links.map((link) => {
    const button = element('button', 'saved-prompt')
    button.title = link.target
    button.append(icon(/^https?:/i.test(link.target) ? 'globe' : 'file'), element('span', '', link.name))
    if (editingLinks) {
      button.setAttribute('aria-label', `Edit ${link.name}`)
      button.append(icon('edit'))
    }
    button.onclick = () => (editingLinks ? openLinkDialog(link) : openLink(link))
    return button
  })
  if (!buttons.length) buttons.push(element('p', 'hint', 'Add pages you open often, such as a dashboard'))
  $('links').replaceChildren(...buttons)
  $('edit-links').hidden = !links.length && !editingLinks
  $('edit-links').textContent = editingLinks ? 'Done' : 'Edit'
  $('edit-links').setAttribute('aria-pressed', editingLinks)
}

async function openLink(link) {
  setStatus('Opening…')
  try {
    await request('open-link', selected.path, link.id)
    setStatus('')
  } catch (error) {
    setStatus(error.message, true)
  }
}

function openLinkDialog(link) {
  openLinkItem = link
  $('link-dialog-title').textContent = link ? 'Edit link' : 'Add link'
  $('link-name').value = link?.name ?? ''
  $('link-target').value = link?.target ?? ''
  $('link-delete').hidden = !link
  $('link-error').textContent = ''
  $('link-dialog').showModal()
  $(link ? 'link-name' : 'link-target').focus()
}

async function changeLink(channel, details) {
  try {
    await request(channel, selected.path, details)
    $('link-dialog').close()
    await loadLinks()
    if (!links.length && editingLinks) {
      editingLinks = false
      showLinks()
    }
  } catch (error) {
    $('link-error').textContent = error.message
  }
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

function hasPrompt() {
  return Boolean($('prompt').value.trim())
}

function usesCowork() {
  return selected?.app === 'cowork'
}

// Enter opens the desktop app with the prompt filled in. Code can also send the
// prompt straight away, but Cowork can't.
function canSend() {
  return hasPrompt() && !usesCowork()
}

function showActions() {
  const enter = isMac ? 'Return' : 'Enter'
  $('workspace-options').hidden = !selected
  $('send').hidden = !canSend()
  $('terminal').hidden = usesCowork()
  $('desktop-label').textContent = usesCowork() ? 'Open in Cowork' : 'Open in desktop'
  document.querySelector(`[name=app][value=${usesCowork() ? 'cowork' : 'code'}]`).checked = true
  $('send-key').textContent = `${isMac ? '⌘' : 'Ctrl'} ${enter}`
  $('desktop-key').textContent = enter
}

async function launch(mode) {
  if (launching) return
  launching = true
  await ready
  if (!selected) {
    launching = false
    return setStatus('Choose a workspace first', true)
  }
  if (usesCowork()) mode = 'cowork'
  setStatus(mode === 'background' ? 'Sending…' : 'Opening…')
  try {
    const id = await request('launch', {
      workspace: selected.path,
      prompt: $('prompt').value,
      attachmentIds: attached.map((item) => item.id),
      mode
    })
    $('prompt').value = ''
    markUsedPrompt()
    $('search').value = ''
    attached = []
    renderAttachments()
    setStatus('')
    // No ID means that the popup closes instead of showing the list.
    if (mode === 'background' && id) {
      showView('sent', id)
      ready = refresh()
    }
  } catch (error) {
    setStatus(error.needsTrust ? `${error.message} Accept it once, then send again.` : error.message, true)
    $('review-trust').hidden = !error.needsTrust
  } finally {
    launching = false
  }
}

// Sessions sent to the background

const STATES = {
  working: 'Working',
  waiting: 'Needs your answer',
  done: 'Done',
  failed: 'Ended with an error',
  stopped: 'Stopped'
}

function workspaceName(path) {
  return path.split(/[\\/]/).pop()
}

async function sessionAction(channel, id, text) {
  setStatus(text)
  try {
    await request(channel, id)
    setStatus('')
  } catch (error) {
    setStatus(error.message, true)
  }
}

function sessionButton(label, channel, session, text, primary) {
  const button = element('button', primary ? 'primary' : '', label)
  button.onclick = () => sessionAction(channel, session.id, text)
  return button
}

function renderSessions(sessions) {
  const rows = sessions.map((session) => {
    const { state } = session
    const row = element('div', session.id === sentId ? 'session just-sent' : 'session')
    const text = element('div', 'session-text')
    const details = element('span', 'small')
    details.append(
      element('span', `state ${state}`, STATES[state] ?? state),
      ` · ${workspaceName(session.workspace)} · ${lastUsedText({ time: session.startedAt })}`
    )
    text.append(element('span', 'session-name', session.name), details)
    if (state === 'waiting') {
      text.append(element('span', 'small', 'In the desktop app, ask Claude to continue and it asks you again.'))
    }
    row.append(text)
    const inTerminal = (label) => sessionButton(label, 'open-session-in-terminal', session, 'Opening…')
    const inDesktop = () => sessionButton('Open in desktop', 'open-session', session, 'Opening…', true)
    if (state === 'working') row.append(sessionButton('Stop', 'stop-session', session, 'Stopping…'), inTerminal('Watch in terminal'))
    else if (state === 'waiting') row.append(inTerminal('Answer in terminal'), inDesktop())
    else row.append(inDesktop(), removeButton(`Remove ${session.name} from this list`, () => call('remove-session', session.id)))
    return row
  })
  if (!rows.length) rows.push(element('p', 'hint', 'Prompts you send appear here until you open them in the desktop app.'))
  $('sent').replaceChildren(...rows)

  const waiting = sessions.filter((session) => session.state === 'waiting').length
  $('sent-count').textContent = waiting || sessions.length
  $('sent-count').hidden = !sessions.length
  $('sent-count').classList.toggle('waiting', waiting > 0)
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
  $('hidden-group').hidden = !state.hidden.length
  $('hidden-workspaces').replaceChildren(
    ...state.hidden.map(({ name, path }) => {
      const row = element('div', 'root')
      row.title = path
      const show = element('button', 'quiet', 'Show')
      show.setAttribute('aria-label', `Show ${name}`)
      show.onclick = async () => {
        await call('set-hidden', path, false)
        await refresh()
      }
      row.append(icon('folder'), element('span', '', name), show)
      return row
    })
  )
  $('hotkey').value = readableHotkey(state.hotkey)
  $('open-at-login').checked = state.openAtLogin
  $('open-at-login').disabled = !state.canOpenAtLogin
}

function showUpdate({ version, checked, newer }) {
  $('update').hidden = !newer || $('launch-view').hidden
  $('update').title = `Version ${newer} is available`
  $('version').textContent = `Version ${version}`
  $('version-status').textContent = newer
    ? `Version ${newer} is available. Quit the launcher before you replace it.`
    : checked
      ? 'You have the latest version.'
      : "Couldn't check for updates. Tries again when you open the launcher."
  $('get-update').hidden = !newer
}

function showView(view, justSent = null) {
  sentId = justSent
  const settings = view === 'settings'
  const launching = view === 'launch'
  $('settings-view').hidden = !settings
  $('sent-view').hidden = view !== 'sent'
  $('launch-view').hidden = !launching
  $('search-field').hidden = !launching
  $('view-title').hidden = launching
  $('view-title').textContent = settings ? 'Settings' : 'Sent to Claude'
  $('toggle-settings').hidden = !launching
  $('show-sent').hidden = !launching
  if (state.update) showUpdate(state.update)
  $('back').hidden = launching
  $('escape-text').textContent = launching ? 'Close, keep draft' : sentId ? 'Close' : 'Back'
  $('launch-actions').hidden = !launching
  $('new-prompt').hidden = !sentId
  $('show-after-sending').hidden = view !== 'sent'
  setStatus('')
  if (settings && !state.hotkeyOk) {
    setStatus(`Another app uses ${readableHotkey(state.hotkey)}. Choose a different hotkey.`, true)
  }
  if (launching) $('search').focus()
  if (sentId) $('new-prompt').focus()
  if (view === 'sent') {
    renderSessions(state.sessions)
    call('sessions')
  }
}

async function refresh() {
  const next = await call('state')
  if (!next) return
  state = next
  const current = state.workspaces.find((item) => item.path === selected?.path)
  select(current ?? matches()[0])
  loadPrompts()
  loadLinks()
  renderSessions(state.sessions)
  $('show-sent-list').checked = state.showSent
  renderSettings()
  showUpdate(state.update)
}

// Events

// True while another view or a dialog covers the launch view.
function isCovered() {
  return $('launch-view').hidden || $('prompt-dialog').open || $('link-dialog').open
}

$('search').oninput = () => {
  const visible = matches()
  if (visible.some((item) => item.path === selected?.path)) renderWorkspaces()
  else select(visible[0])
}
$('terminal').onclick = () => launch('terminal')
$('desktop').onclick = () => launch('desktop')
$('app-choice').onchange = (event) => {
  if (!selected) return
  selected.app = event.target.value
  showActions()
  call('set-app', selected.path, selected.app)
}
$('send').onclick = () => launch('background')
$('hide-workspace').onclick = hideWorkspace
for (const id of ['update', 'get-update']) $(id).onclick = () => call('open-download-page')
$('review-trust').onclick = () => selected && call('review-trust', selected.path)
$('show-sent').onclick = () => showView('sent')
$('show-sent-list').onchange = (event) => call('set-show-sent', event.target.checked)
$('new-prompt').onclick = () => showView('launch')
$('prompt').oninput = markUsedPrompt
$('edit-prompts').onclick = () => {
  editingPrompts = !editingPrompts
  showPrompts()
}
$('save-prompt').onclick = () => selected && openPromptDialog(null)
$('prompt-form').onsubmit = (event) => {
  event.preventDefault()
  saveOpenPrompt(false)
}
$('prompt-form').oninput = () => {
  $('prompt-error').textContent = ''
}
$('prompt-first').onclick = () => saveOpenPrompt(true)
$('prompt-delete').onclick = () => changePrompt('delete-prompt', openPrompt)
$('prompt-cancel').onclick = () => $('prompt-dialog').close()
$('prompt-shared').onchange = showPromptPlace
$('edit-links').onclick = () => {
  editingLinks = !editingLinks
  showLinks()
}
$('add-link').onclick = () => selected && openLinkDialog(null)
$('link-form').onsubmit = (event) => {
  event.preventDefault()
  changeLink('save-link', { id: openLinkItem?.id, name: $('link-name').value, target: $('link-target').value })
}
$('link-form').oninput = () => {
  $('link-error').textContent = ''
}
$('link-pick').onclick = async () => {
  const file = await call('pick-link-file', selected.path)
  if (!file) return
  $('link-target').value = file
  $('link-error').textContent = ''
  $('link-name').focus()
}
$('link-delete').onclick = () => changeLink('delete-link', openLinkItem)
$('link-cancel').onclick = () => $('link-dialog').close()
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
  if (event.isComposing || $('prompt-dialog').open || $('link-dialog').open) return
  if (event.key === 'Escape') {
    if ($('launch-view').hidden && !sentId) showView('launch')
    else call('hide')
    return
  }
  if (isCovered()) return
  const digit = /^Digit([1-9])$/.exec(event.code)?.[1]
  if (digit && (isMac ? event.metaKey : event.ctrlKey) && !event.altKey && !event.shiftKey) {
    event.preventDefault()
    if (prompts[digit - 1]) usePrompt(prompts[digit - 1])
  } else if (event.key === 'Enter') {
    if (isMac ? event.metaKey : event.ctrlKey) {
      event.preventDefault()
      if (event.shiftKey) launch('terminal')
      else if (hasPrompt() || usesCowork()) launch('background')
      else setStatus('Write a prompt first', true)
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
  if (!files.length || isCovered()) return
  event.preventDefault()
  addFiles(files)
})

document.addEventListener('dragover', (event) => {
  event.preventDefault()
  const usable = event.dataTransfer.types.includes('Files') && !isCovered()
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
  if (files.length && !isCovered()) addFiles(files)
})

api.onSessions((sessions) => {
  state.sessions = sessions
  renderSessions(sessions)
})
api.onUpdate((update) => {
  state.update = update
  showUpdate(update)
})
api.onShown(async (view, error) => {
  const hasDraft = $('prompt').value || $('search').value || attached.length
  if (!hasDraft) selected = null
  // Don't leave the list from the last send showing while the workspaces are read.
  showView('launch')
  ready = refresh()
  await ready
  showView(view)
  if (error) setStatus(error, true)
})

$('terminal').title = `Send in a terminal (${isMac ? '⇧⌘ Return' : 'Ctrl+Shift+Enter'})`
showActions()
renderAttachments()
