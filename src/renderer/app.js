const api = window.launcher
const $ = (id) => document.getElementById(id)
const isMac = api.platform === 'darwin'

let state = { workspaces: [], sections: [], groups: [], hidden: [], roots: [], single: [], unreadable: [], sessions: [] }
let selected = null
let attached = []
let launching = false
// Settles once the workspaces have been read after the popup opens
let ready = Promise.resolve()
// All of the workspace's prompts, and those that show in the current profile
let allPrompts = []
let prompts = []
let editingPrompts = false
let openPrompt = null
let allLinks = []
let links = []
let editingLinks = false
let openLinkItem = null
// The workspace that `allPrompts` belong to, once they have been read
let promptsFor = null
let promptsReady = Promise.resolve()
let editingProfiles = false
let openProfile = null
// The workspace and profile whose folders are showing
let shownKey = null
// The prompt that came from a profile, and the workspace and profile it was filled in for
let filled = ''
let filledKey = null
// The session just sent, while the list that opened after sending is showing
let sentId = null

let openGroup = null
// the workspace to move into a group made in the dialog
let groupFor = null
let dragged = null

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

function currentProfile(item) {
  return item.profiles.list.find((profile) => profile.id === item.profile)
}

function hasProfiles(item) {
  return item.profiles.list.length > 1
}

// The profile that the search finds in a workspace, the one last used first.
function findProfile(item, words) {
  const { active, list } = item.profiles
  const last = list.find((profile) => profile.id === active) ?? list[0]
  const group = groupName(item)
  const found = (text) => words.every((word) => text.toLowerCase().includes(word)) ||
    (group && words.every((word) => `${group} ${text}`.toLowerCase().includes(word)))
  // A renamed workspace is found by both names.
  const names = [...new Set([item.label, item.name])]
  if (item.description) names.push(`${item.label} ${item.description}`)
  if (names.some(found)) return last
  if (!hasProfiles(item)) return undefined
  return [last, ...list].find((profile) => names.some((name) => found(`${name} ${profile.name}`)))
}

function sectionOf(item) {
  return state.sections.find((section) => section.paths.includes(item.path))
}

function groupName(item) {
  return sectionOf(item)?.id ? sectionOf(item).name : ''
}

function searching() {
  return Boolean($('search').value.trim())
}

// The sections of the list as shown now. A search shows one list, without groups.
function visibleSections() {
  if (searching()) return [{ id: null, name: null, workspaces: matches() }]
  const byPath = new Map(state.workspaces.map((item) => [item.path, item]))
  return state.sections.map((section) => ({ ...section, workspaces: section.paths.map((path) => byPath.get(path)) }))
}

// The workspaces that can be chosen, in the order shown.
function visibleList() {
  return visibleSections().flatMap((section) => (section.collapsed ? [] : section.workspaces))
}

// Finds workspaces by their own name and those of their profiles, and chooses
// the profile found in each.
function search() {
  const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean)
  for (const item of state.workspaces) {
    const profile = findProfile(item, words)
    item.found = Boolean(profile)
    item.profile = (profile ?? findProfile(item, [])).id
  }
}

function matches() {
  return state.workspaces.filter((item) => item.found)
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

function groupHeader(section) {
  // Other can't be collapsed, but takes dropped workspaces.
  const header = element(section.id ? 'button' : 'div', 'group-header')
  if (section.id) header.setAttribute('aria-expanded', String(!section.collapsed))
  header.append(icon('chevron'), element('span', '', section.name), element('span', 'group-count', String(section.workspaces.length)))
  if (section.id) {
    header.onclick = async () => {
      await call('set-group', section.id, { collapsed: !section.collapsed })
      await refresh()
    }
  }
  dropTarget(header, section, null)
  return header
}

// Dropping a workspace on a row puts it in front of that row, and on a heading
// at the end of that group.
function dropTarget(target, section, before) {
  target.ondragover = (event) => {
    if (!dragged || !event.dataTransfer.types.includes('application/x-workspace')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    target.classList.add('drop-here')
  }
  target.ondragleave = () => target.classList.remove('drop-here')
  target.ondrop = async (event) => {
    if (!dragged) return
    event.preventDefault()
    event.stopPropagation()
    target.classList.remove('drop-here')
    const item = dragged
    dragged = null
    if (before === item.path) return
    const from = sectionOf(item)
    const wasRecent = section.id && from?.id === section.id && section.sort === 'recent' && before
    try {
      await request('move-to-group', item.path, section.id)
      if (section.id && before) {
        // Keep the order that was shown, with the workspace where it was dropped.
        const paths = section.paths.filter((path) => path !== item.path)
        paths.splice(paths.indexOf(before), 0, item.path)
        await request('order-group', section.id, paths)
      }
      await refresh()
      if (wasRecent) setStatus(`${section.name} is now in the order you choose. Change it back in Settings.`)
      else if (from?.id !== section.id) setStatus(section.id ? `Moved ${item.label} to ${section.name}` : `Took ${item.label} out of ${from.name}`)
    } catch (error) {
      setStatus(error.message, true)
    }
  }
}

async function workspaceMenu(item) {
  select(item)
  const action = await call('workspace-menu', item.path)
  if (!action) return
  if (action === 'hide') return hideWorkspace(item)
  if (action === 'new-group') return openGroupDialog(null, item)
  if (action === 'rename') return openNameDialog(item)
  if (action.startsWith('group:')) {
    await call('move-to-group', item.path, action.slice(6) || null)
    return refresh()
  }
  openFolder(action, item)
}

// Moves the chosen workspace up (-1) or down (1) in its group.
async function stepInGroup(step) {
  if (!selected || searching()) return
  const section = visibleSections().find((item) => item.id && item.paths.includes(selected.path))
  if (!section) return
  const paths = [...section.paths]
  const index = paths.indexOf(selected.path)
  const target = index + step
  if (target < 0 || target >= paths.length) return
  ;[paths[index], paths[target]] = [paths[target], paths[index]]
  await call('order-group', section.id, paths)
  await refresh()
  if (section.sort === 'recent') setStatus(`${section.name} is now in the order you choose. Change it back in Settings.`)
}

function renderWorkspaces() {
  const rows = []
  for (const section of visibleSections()) {
    if (section.name) rows.push(groupHeader(section))
    if (!section.collapsed) rows.push(...section.workspaces.map((item) => workspaceRow(item, section)))
  }
  if (!rows.length) {
    const text = state.workspaces.length
      ? 'No workspace matches. Try another name.'
      : state.hidden.length
        ? 'Every workspace is hidden. Show them again in Settings.'
        : 'Add a folder to scan in Settings.'
    rows.push(element('p', 'hint', text))
  }
  $('workspaces').replaceChildren(...rows)
  for (const name of $('workspaces').querySelectorAll('.workspace-name')) shortenMiddle(name)
  $('workspaces').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
}

const measure = document.createElement('canvas').getContext('2d')

// Shortens a name that doesn't fit by leaving out its middle, as the end of a
// long folder name, such as a Teams channel, often tells it apart.
function shortenMiddle(element) {
  const full = element.dataset.full
  element.textContent = full
  const width = element.clientWidth
  if (!width || element.scrollWidth <= width) return
  measure.font = getComputedStyle(element).font
  const chars = [...full]
  const fits = (kept) => {
    const head = Math.ceil(kept * 0.3)
    const text = `${chars.slice(0, head).join('').trimEnd()}…${chars.slice(chars.length - (kept - head)).join('').trimStart()}`
    return measure.measureText(text).width <= width ? text : null
  }
  let low = 2
  let high = chars.length - 1
  let best = fits(low) ?? '…'
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const text = fits(middle)
    if (text) {
      best = text
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  element.textContent = best
}

function workspaceRow(item, section) {
  const row = element('div', item.isClaude ? 'workspace' : 'workspace other')
  const tile = element('span', 'tile', [...item.label][0].toUpperCase())
  tile.setAttribute('aria-hidden', 'true')
  // A description takes the place of the details, so that every row keeps its height.
  const details = item.description ||
    (hasProfiles(item) ? `${currentProfile(item).name} · ${lastUsedText(item)}` : lastUsedText(item))
  const text = element('span', 'workspace-text')
  const name = element('span', 'workspace-name', item.label)
  name.dataset.full = item.label
  text.append(name, element('span', 'small workspace-details', details))
  row.append(tile, text)
  row.setAttribute('role', 'option')
  row.setAttribute('aria-selected', item.path === selected?.path)
  row.title = item.label === item.name ? item.path : `${item.path}\nShown as ${item.label}`
  row.onclick = () => select(item)
  row.ondblclick = () => launch('desktop')
  row.oncontextmenu = () => workspaceMenu(item)
  const group = searching() && groupName(item)
  if (group) row.append(element('span', 'group-chip', group))
  if (!searching()) {
    row.draggable = true
    row.ondragstart = (event) => {
      dragged = item
      event.dataTransfer.setData('application/x-workspace', item.path)
      event.dataTransfer.effectAllowed = 'move'
    }
    row.ondragend = () => {
      dragged = null
    }
    dropTarget(row, section, item.path)
  }
  return row
}

function select(item) {
  const changed = item?.path !== selected?.path
  selected = item ?? null
  renderWorkspaces()
  showActions()
  if (changed) {
    setStatus('')
    clearFilled()
    editingProfiles = false
    allPrompts = []
    promptsFor = null
    promptsReady = loadPrompts()
    allLinks = []
    loadLinks()
  }
  showProfiles()
  showHeader()
  const key = selected && `${selected.path}\n${selected.profile}`
  if (changed || key !== shownKey) {
    shownKey = key
    $('folders').replaceChildren()
    renderFolders()
    showPrompts()
    showLinks()
    fillPrompt()
  }
}

function move(step) {
  const visible = visibleList()
  if (!visible.length) return
  const index = visible.findIndex((item) => item.path === selected?.path)
  select(visible[Math.min(Math.max(index + step, 0), visible.length - 1)])
}

// The chosen workspace's name, description, last use and folder.
function showHeader() {
  $('workspace-header').hidden = !selected
  if (!selected) return
  $('header-name').textContent = selected.label
  $('header-description').textContent = selected.description
  $('header-description').hidden = !selected.description
  const used = selected.time ? `Last used ${lastUsedText(selected).toLowerCase()}` : lastUsedText(selected)
  $('header-path').textContent = `${used} · ${selected.path}`
  $('header-path').title = selected.path
}

async function hideWorkspace(item) {
  if (!item) return
  const { label: name, path } = item
  try {
    await request('set-hidden', path, true)
    await refresh()
    $('search').focus()
    setStatus(`${name} is hidden. Show it again in Settings.`)
  } catch (error) {
    setStatus(error.message, true)
  }
}

// Opens the workspace's folder in the file manager ("files") or a "shell".
async function openFolder(where, item) {
  if (!item) return
  setStatus('Opening…')
  try {
    await request('open-folder', item.path, where)
    setStatus('')
  } catch (error) {
    setStatus(error.message, true)
  }
}

// Profiles

function showProfiles() {
  // A single profile shows only if it fills in a prompt, so that this can be changed.
  const visible = Boolean(selected) && (hasProfiles(selected) || Boolean(currentProfile(selected).promptId))
  $('profile-group').hidden = !visible
  $('first-profile').hidden = !selected || visible
  if (!visible) return
  const buttons = selected.profiles.list.map((profile) => {
    const current = profile.id === selected.profile
    const button = element('button', current && !editingProfiles ? 'saved-prompt used' : 'saved-prompt')
    button.append(element('span', '', profile.name))
    if (editingProfiles) {
      button.setAttribute('aria-label', `Edit ${profile.name}`)
      button.append(icon('edit'))
    } else button.setAttribute('aria-pressed', current)
    button.onclick = () => (editingProfiles ? openProfileDialog(profile) : chooseProfile(profile))
    return button
  })
  $('profiles').replaceChildren(...buttons)
  $('edit-profiles').textContent = editingProfiles ? 'Done' : 'Edit'
  $('edit-profiles').setAttribute('aria-pressed', editingProfiles)
}

// Whether a link or prompt shows in the current profile. One whose profiles
// are all missing, deleted or on another computer, shows in every profile.
function inProfile(item) {
  if (!item.profiles || !selected) return true
  const names = selected.profiles.list.map((profile) => profile.name.toLowerCase())
  const wanted = item.profiles.map((name) => name.toLowerCase())
  if (!wanted.some((name) => names.includes(name))) return true
  return wanted.includes(currentProfile(selected).name.toLowerCase())
}

// Lists the profiles a link or prompt can show in. A new one starts in the
// current profile.
function showProfileChoice(id, item) {
  $(id).hidden = !hasProfiles(selected)
  const names = selected.profiles.list.map((profile) => profile.name)
  const known = names.filter((name) => item?.profiles?.some((other) => other.toLowerCase() === name.toLowerCase()))
  const ticked = item ? (known.length ? known : names) : [currentProfile(selected).name]
  $(id).querySelector('div').replaceChildren(
    ...names.map((name) => {
      const label = element('label', 'check')
      const box = element('input')
      box.type = 'checkbox'
      box.value = name
      box.checked = ticked.includes(name)
      label.append(box, element('span', '', name))
      return label
    })
  )
}

// The chosen profiles, or none for all of them. Keeps the names of profiles
// that only another computer has.
function chosenProfiles(id, item) {
  const before = item?.profiles ?? []
  if (!hasProfiles(selected)) return before
  const boxes = [...$(id).querySelectorAll('input')]
  const chosen = boxes.filter((box) => box.checked).map((box) => box.value)
  if (!chosen.length) throw new Error('Choose at least one profile')
  const names = boxes.map((box) => box.value.toLowerCase())
  const elsewhere = before.filter((name) => !names.includes(name.toLowerCase()))
  if (chosen.length < boxes.length) return [...chosen, ...elsewhere]
  return elsewhere.length === before.length ? before : []
}

function chooseProfile(profile) {
  selected.profile = profile.id
  selected.profiles.active = profile.id
  setStatus('')
  call('select-profile', selected.path, profile.id)
  select(selected)
  $('profiles').querySelector('[aria-pressed=true]')?.focus()
}

function openProfileDialog(profile) {
  openProfile = profile
  $('profile-dialog-title').textContent = profile ? 'Edit profile' : 'Add profile'
  $('profile-name').value = profile?.name ?? ''
  const none = new Option('None', '')
  $('profile-prompt').replaceChildren(none, ...allPrompts.map((prompt) => new Option(prompt.name, prompt.id)))
  $('profile-prompt').value = allPrompts.some((prompt) => prompt.id === profile?.promptId) ? profile.promptId : ''
  $('profile-help').hidden = Boolean(profile)
  $('profile-delete').hidden = !profile || !hasProfiles(selected)
  $('profile-error').textContent = ''
  $('profile-dialog').showModal()
  $('profile-name').focus()
}

async function changeProfile(channel, details) {
  try {
    await request(channel, selected.path, details)
    $('profile-dialog').close()
    if (!openProfile || channel === 'delete-profile') editingProfiles = false
    // A search could otherwise choose another profile than the new one.
    if (!openProfile) $('search').value = ''
    filledKey = null
    await refresh()
  } catch (error) {
    $('profile-error').textContent = error.message
  }
}

function clearFilled() {
  if (filled && $('prompt').value === filled) $('prompt').value = ''
  filled = ''
  filledKey = null
}

// Fills in the profile's prompt, unless the user has written something. Runs
// once for each choice, so a prompt the user has cleared stays that way.
function fillPrompt() {
  if (!selected || promptsFor !== selected.path || filledKey === shownKey) return
  filledKey = shownKey
  const value = $('prompt').value
  if (value.trim() && value !== filled) return
  const { promptId } = currentProfile(selected)
  filled = allPrompts.find((prompt) => prompt.id === promptId)?.text ?? ''
  $('prompt').value = filled
  markUsedPrompt()
}

// Saved prompts

async function loadPrompts() {
  const workspace = selected
  if (!workspace) return
  const found = await call('prompts', workspace.path)
  if (!found || workspace.path !== selected?.path) return
  allPrompts = found
  promptsFor = workspace.path
  showPrompts()
  fillPrompt()
}

function showPrompts() {
  prompts = allPrompts.filter(inProfile)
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
  $('prompts').replaceChildren(...buttons)
  $('prompts').hidden = !buttons.length
  $('edit-prompts').hidden = !prompts.length && !editingPrompts
  $('edit-prompts').textContent = editingPrompts ? 'Done' : 'Edit saved'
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
  const replaced = $('prompt').value.trim() && !allPrompts.some((item) => item.text === $('prompt').value)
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
  showProfileChoice('prompt-profiles', prompt)
  showPromptPlace()
  $('prompt-dialog').showModal()
  $('prompt-name').focus()
}

function showPromptPlace() {
  $('prompt-profiles').hidden = $('prompt-shared').checked || !hasProfiles(selected)
  $('prompt-place').textContent = $('prompt-shared').checked
    ? 'Saved in the folder that holds your workspaces'
    : `Saved in the .claude folder of ${selected.label}`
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
  const shared = $('prompt-shared').checked
  let profiles
  try {
    profiles = shared ? [] : chosenProfiles('prompt-profiles', openPrompt)
  } catch (error) {
    $('prompt-error').textContent = error.message
    return
  }
  changePrompt('save-prompt', {
    id: openPrompt?.id,
    name: $('prompt-name').value,
    text: $('prompt-text').value,
    shared,
    first,
    profiles
  })
}

// Links to pages the workspace has, such as a dashboard

async function loadLinks() {
  const workspace = selected
  if (!workspace) return
  const found = await call('links', workspace.path)
  if (!found || workspace.path !== selected?.path) return
  allLinks = found
  showLinks()
}

function showLinks() {
  links = allLinks.filter(inProfile)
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
  showProfileChoice('link-profiles', link)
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
  if (!selected) return
  const { path, profile } = selected
  const folders = await call('folders', path, profile)
  if (!folders || path !== selected?.path || profile !== selected.profile) return
  const rows = folders.map((folder) => {
    const row = element('div', 'folder')
    const label = element('label', 'check')
    label.title = folder.path
    const box = element('input')
    box.type = 'checkbox'
    box.checked = folder.on
    box.onchange = () => call('set-folder', path, profile, folder.path, box.checked)
    label.append(box, element('span', '', folder.name))
    row.append(label, removeButton(`Remove ${folder.name} from this list`, () => removeFolder(folder)))
    return row
  })
  if (!rows.length) rows.push(element('p', 'hint', 'Add or drop folders Claude should also be able to use'))
  $('folders').replaceChildren(...rows)
}

async function removeFolder({ name, path }) {
  const others = await call('remove-folder', selected.path, selected.profile, path)
  if (!others) return
  setStatus(others.length ? `Removed ${name}, also from ${others.join(', ')}` : `Removed ${name}`)
  await renderFolders()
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
    for (const folder of result.folders) await call('set-folder', selected.path, selected.profile, folder, true)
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
  // The profile's prompt may still be on its way.
  await promptsReady
  if (!selected) {
    launching = false
    return setStatus('Choose a workspace first', true)
  }
  if (usesCowork()) mode = 'cowork'
  setStatus(mode === 'background' ? 'Sending…' : 'Opening…')
  try {
    const id = await request('launch', {
      workspace: selected.path,
      profile: selected.profile,
      prompt: $('prompt').value,
      attachmentIds: attached.map((item) => item.id),
      mode
    })
    $('prompt').value = ''
    clearFilled()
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
  return state.workspaces.find((item) => item.path === path)?.label ?? path.split(/[\\/]/).pop()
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

function folderRows(folders, removeChannel) {
  return folders.map((folder) => {
    const row = element('div', 'root')
    const missing = state.unreadable.includes(folder)
    row.append(
      icon('folder'),
      element('span', '', missing ? `${folder} (can't be opened)` : folder),
      removeButton(`Remove ${folder}`, async () => {
        await call(removeChannel, folder)
        await refresh()
      })
    )
    return row
  })
}

function renderSettings() {
  const rows = folderRows(state.roots, 'remove-root')
  if (!rows.length) rows.push(element('p', 'hint', 'Add the folder that holds your projects. Each folder inside it becomes a workspace.'))
  $('roots').replaceChildren(...rows)
  const single = folderRows(state.single, 'remove-workspace')
  if (!single.length) single.push(element('p', 'hint', 'Add a project folder that is somewhere else. It becomes a workspace as it is.'))
  $('single-workspaces').replaceChildren(...single)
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
  renderGroups()
  $('hotkey').value = readableHotkey(state.hotkey)
  $('open-at-login').checked = state.openAtLogin
  $('open-at-login').disabled = !state.canOpenAtLogin
}

let naming = null

function openNameDialog(item) {
  naming = item
  $('name-input').value = item.label === item.name ? '' : item.label
  $('name-input').placeholder = item.name
  $('name-path').textContent = item.path
  $('name-reset').hidden = item.label === item.name
  $('description-input').value = item.description
  countDescription()
  $('name-error').textContent = ''
  $('name-dialog').showModal()
  $('name-input').focus()
}

function countDescription() {
  $('description-count').textContent = `${[...$('description-input').value].length} / ${$('description-input').maxLength}`
}

async function saveName(name) {
  try {
    await request('save-details', naming.path, { name, description: $('description-input').value })
    $('name-dialog').close()
    await refresh()
  } catch (error) {
    $('name-error').textContent = error.message
  }
}

function openGroupDialog(group, workspace = null) {
  openGroup = group
  groupFor = workspace
  $('group-dialog-title').textContent = group ? 'Rename group' : 'New group'
  $('group-name').value = group?.name ?? ''
  $('group-help').hidden = !workspace
  $('group-help').textContent = workspace ? `${workspace.name} moves to the new group.` : ''
  $('group-error').textContent = ''
  $('group-dialog').showModal()
  $('group-name').focus()
}

async function groupAction(channel, ...args) {
  try {
    await request(channel, ...args)
    await refresh()
  } catch (error) {
    setStatus(error.message, true)
  }
}

function renderGroups() {
  const shown = state.groups.filter((group) => group.id !== 'pinned' || group.count)
  $('groups').replaceChildren(
    ...shown.map((group, index) => {
      const row = element('div', 'group-row')
      const pinned = group.id === 'pinned'
      const sort = element('select')
      sort.setAttribute('aria-label', `Order in ${group.name}`)
      sort.append(new Option('Most recent first', 'recent'), new Option('Your order', 'manual'))
      sort.value = group.sort
      sort.onchange = () => groupAction('set-group', group.id, { sort: sort.value })
      const step = (label, symbol, by, disabled) => {
        const button = element('button', 'icon-button')
        button.setAttribute('aria-label', `Move ${group.name} ${label}`)
        button.title = `Move ${label}`
        button.append(icon(symbol))
        button.disabled = disabled
        button.onclick = () => groupAction('move-group', group.id, by)
        return button
      }
      const first = pinned || index === 0 || shown[index - 1].id === 'pinned'
      const last = pinned || index === shown.length - 1
      const name = element('span', 'group-name', group.name)
      const count = element('span', 'small', `${group.count} ${group.count === 1 ? 'workspace' : 'workspaces'}`)
      row.append(name, count, sort)
      if (pinned) {
        row.append(element('span', 'small group-fixed', 'Always first'))
      } else {
        const rename = element('button', 'quiet', 'Rename')
        rename.onclick = () => openGroupDialog(group)
        row.append(
          step('up', 'up', -1, first),
          step('down', 'down', 1, last),
          rename,
          removeButton(`Delete ${group.name}`, () => groupAction('delete-group', group.id))
        )
      }
      return row
    })
  )
  $('groups-hint').textContent = shown.length
    ? 'Deleting a group keeps its workspaces. They move to Other.'
    : 'Right-click a workspace in the list to pin it or put it in a group.'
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
  search()
  const current = visibleList().find((item) => item.path === selected?.path)
  select(current ?? visibleList()[0])
  promptsReady = loadPrompts()
  loadLinks()
  renderSessions(state.sessions)
  $('show-sent-list').checked = state.showSent
  renderSettings()
  showUpdate(state.update)
}

// Events

// True while another view or a dialog covers the launch view.
function isCovered() {
  return $('launch-view').hidden || dialogOpen()
}

function dialogOpen() {
  return Boolean(document.querySelector('dialog[open]'))
}

$('search').oninput = () => {
  search()
  const visible = visibleList()
  select(visible.find((item) => item.path === selected?.path) ?? visible[0])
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
$('open-files').onclick = () => openFolder('files', selected)
$('open-shell').onclick = () => openFolder('shell', selected)
$('edit-profiles').onclick = () => {
  editingProfiles = !editingProfiles
  showProfiles()
}
for (const id of ['add-profile', 'first-profile']) $(id).onclick = () => selected && openProfileDialog(null)
$('profile-form').onsubmit = (event) => {
  event.preventDefault()
  changeProfile('save-profile', {
    id: openProfile?.id,
    name: $('profile-name').value,
    promptId: $('profile-prompt').value,
    from: selected.profile
  })
}
$('profile-form').oninput = () => {
  $('profile-error').textContent = ''
}
$('profile-delete').onclick = () => changeProfile('delete-profile', openProfile.id)
$('profile-cancel').onclick = () => $('profile-dialog').close()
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
  let profiles
  try {
    profiles = chosenProfiles('link-profiles', openLinkItem)
  } catch (error) {
    $('link-error').textContent = error.message
    return
  }
  changeLink('save-link', {
    id: openLinkItem?.id,
    name: $('link-name').value,
    target: $('link-target').value,
    profiles
  })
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
  await call('pick-folder', selected.path, selected.profile)
  await renderFolders()
}
$('add-root').onclick = async () => {
  await call('add-root')
  await refresh()
}
$('add-group').onclick = () => openGroupDialog(null)
$('name-form').onsubmit = (event) => {
  event.preventDefault()
  saveName($('name-input').value)
}
$('name-reset').onclick = () => {
  $('name-input').value = ''
  $('name-reset').hidden = true
  $('name-input').focus()
}
$('description-input').oninput = () => {
  // One line: a pasted line break becomes a space.
  const input = $('description-input')
  if (/\n/.test(input.value)) input.value = input.value.replace(/\s*\n\s*/g, ' ')
  countDescription()
}
$('description-input').onkeydown = (event) => {
  if (event.key !== 'Enter') return
  event.preventDefault()
  event.stopPropagation()
  $('name-form').requestSubmit()
}
$('edit-details').onclick = () => selected && openNameDialog(selected)
$('name-cancel').onclick = () => $('name-dialog').close()
// The sidebar keeps its width, but the window may change size.
window.addEventListener('resize', () => {
  for (const name of $('workspaces').querySelectorAll('.workspace-name')) shortenMiddle(name)
})
$('group-form').onsubmit = async (event) => {
  event.preventDefault()
  try {
    if (openGroup) await request('rename-group', openGroup.id, $('group-name').value)
    else await request('create-group', $('group-name').value, groupFor?.path)
    $('group-dialog').close()
    await refresh()
  } catch (error) {
    $('group-error').textContent = error.message
  }
}
$('group-form').oninput = () => {
  $('group-error').textContent = ''
}
$('group-cancel').onclick = () => $('group-dialog').close()
$('add-workspace').onclick = async () => {
  await call('add-workspace')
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
  if (event.isComposing || dialogOpen()) return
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
    const step = event.key === 'ArrowDown' ? 1 : -1
    if (isMac ? event.metaKey : event.ctrlKey) stepInGroup(step)
    else move(step)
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
  // A prompt that came from a profile is not a draft.
  const ownPrompt = $('prompt').value && $('prompt').value !== filled
  if (!ownPrompt && !$('search').value && !attached.length) {
    clearFilled()
    selected = null
  }
  // Don't leave the list from the last send showing while the workspaces are read.
  showView('launch')
  ready = refresh()
  await ready
  showView(view)
  if (error) setStatus(error, true)
})

$('terminal').title = `Send in a terminal (${isMac ? '⇧⌘ Return' : 'Ctrl+Shift+Enter'})`
for (const [id, label] of [
  ['open-files', isMac ? 'Open in Finder' : 'Open in File Explorer'],
  ['open-shell', isMac ? 'Open in Terminal' : 'Open in PowerShell']
]) {
  $(id).title = label
  $(id).setAttribute('aria-label', label)
}
showActions()
renderAttachments()
