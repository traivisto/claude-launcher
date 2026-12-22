const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const readline = require('node:readline')

const CLAUDE_MARKERS = ['.claude', 'CLAUDE.md']
const SKIP = new Set(['node_modules', '$RECYCLE.BIN', '__pycache__'])
const MAX_SESSIONS = 5
const MIN_FILE_TOUCHES = 3

// Claude Code names a workspace's history folder after its path, with every
// character other than a letter or digit turned into a dash.
function historyDirName(workspace) {
  return workspace.replace(/[^A-Za-z0-9]/g, '-')
}

async function recentSessions(projectsDir, workspace) {
  const dir = path.join(projectsDir, historyDirName(workspace))
  let names
  try {
    names = await fsp.readdir(dir)
  } catch {
    return []
  }
  const sessions = []
  for (const name of names) {
    if (!name.endsWith('.jsonl')) continue
    const file = path.join(dir, name)
    try {
      const { mtimeMs, size } = await fsp.stat(file)
      sessions.push({ file, time: mtimeMs, size })
    } catch {
      // Removed while we were looking.
    }
  }
  return sessions.sort((a, b) => b.time - a.time)
}

async function describeWorkspace(dir, projectsDir, lastUsed) {
  const isClaude = CLAUDE_MARKERS.some((marker) => fs.existsSync(path.join(dir, marker)))
  const [latest] = await recentSessions(projectsDir, dir)
  return {
    path: dir,
    name: path.basename(dir),
    isClaude: isClaude || Boolean(latest),
    time: Math.max(latest?.time ?? 0, lastUsed[dir] ?? 0)
  }
}

// `roots` are folders whose subfolders are workspaces, `single` workspaces
// added one by one.
async function scanWorkspaces({ roots, single = [], projectsDir, lastUsed = {} }) {
  const found = new Map()
  const unreadable = []
  for (const dir of single) {
    try {
      if (!(await fsp.stat(dir)).isDirectory()) throw new Error('Not a folder')
    } catch {
      unreadable.push(dir)
      continue
    }
    found.set(dir, await describeWorkspace(dir, projectsDir, lastUsed))
  }
  for (const root of roots) {
    let entries
    try {
      entries = await fsp.readdir(root, { withFileTypes: true })
    } catch {
      unreadable.push(root)
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue
      const dir = path.join(root, entry.name)
      if (found.has(dir)) continue
      found.set(dir, await describeWorkspace(dir, projectsDir, lastUsed))
    }
  }
  const workspaces = [...found.values()].sort(
    (a, b) => b.isClaude - a.isClaude || b.time - a.time || a.name.localeCompare(b.name)
  )
  return { workspaces, unreadable }
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// session file -> { time, size, counts }, so unchanged files are read only once
const touchCache = new Map()

// How many lines of a session use a file under each of the paths in `needles`.
async function countTouches({ file, time, size }, needles) {
  const cached = touchCache.get(file)
  if (cached?.time === time && cached.size === size && needles.every((needle) => cached.counts.has(needle))) {
    return cached.counts
  }
  const counts = new Map(needles.map((needle) => [needle, 0]))
  const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8') })
  for await (const line of lines) {
    if (!line.includes('"file_path":')) continue
    const lower = line.toLowerCase()
    for (const needle of needles) if (lower.includes(needle)) counts.set(needle, counts.get(needle) + 1)
  }
  touchCache.set(file, { time, size, counts })
  return counts
}

// Other workspaces that this one's CLAUDE.md names, or whose files its recent
// sessions worked on.
async function suggestFolders({ workspace, workspaces, projectsDir }) {
  const others = workspaces.filter((other) => other.isClaude && other.path !== workspace)
  const suggested = new Set()

  let notes = ''
  try {
    notes = await fsp.readFile(path.join(workspace, 'CLAUDE.md'), 'utf8')
  } catch {
    // No CLAUDE.md.
  }
  for (const other of others) {
    const name = new RegExp(`(^|[^\\w-])${escapeRegExp(other.name)}($|[^\\w-])`, 'i')
    if (name.test(notes)) suggested.add(other.path)
  }

  // Paths appear in the history as JSON strings, so compare in that form.
  const needles = others.map((other) => ({
    path: other.path,
    text: ('"file_path":' + JSON.stringify(other.path + path.sep).slice(0, -1)).toLowerCase(),
    count: 0
  }))
  const sessions = (await recentSessions(projectsDir, workspace)).slice(0, MAX_SESSIONS)
  const texts = needles.map((needle) => needle.text)
  for (const session of sessions) {
    try {
      const counts = await countTouches(session, texts)
      for (const needle of needles) needle.count += counts.get(needle.text)
    } catch {
      // A session we can't read only means fewer suggestions.
    }
  }
  for (const needle of needles) if (needle.count >= MIN_FILE_TOUCHES) suggested.add(needle.path)
  return [...suggested]
}

module.exports = { historyDirName, scanWorkspaces, suggestFolders }
