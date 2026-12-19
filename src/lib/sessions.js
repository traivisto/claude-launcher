const { spawn } = require('node:child_process')
const { childEnv, psQuote } = require('./launch')

const TIMEOUT = 60000

function run(file, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      env: childEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: TIMEOUT,
      windowsHide: true,
      ...options
    })
    let out = ''
    let err = ''
    child.stdout.setEncoding('utf8').on('data', (text) => (out += text))
    child.stderr.setEncoding('utf8').on('data', (text) => (err += text))
    child.once('error', reject)
    child.once('close', (code) => resolve({ code, out, err }))
  })
}

async function runClaude(args, { cwd, command = 'claude' } = {}) {
  let result
  try {
    result =
      process.platform === 'darwin'
        ? // Apps opened from Finder don't get the shell's PATH.
          await run('/bin/zsh', ['-lic', 'exec "$0" "$@"', command, ...args], { cwd })
        : await run(command, args, { cwd })
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    throw new Error("Couldn't find the claude command. Install Claude Code, then try again.")
  }
  if (result.code === 0) return result.out
  throw claudeError(result.err || result.out)
}

function claudeError(output) {
  if (/not trusted/i.test(output)) {
    const error = new Error("Claude doesn't trust this folder yet.")
    error.needsTrust = true
    return error
  }
  if (/not logged in|\/login/i.test(output)) {
    return new Error('The claude command isn\'t signed in. Run "claude auth login" in a terminal, then try again.')
  }
  const line = output.split('\n').map((text) => text.trim()).find(Boolean)
  return new Error(line ? `Claude: ${line}` : "Claude couldn't start. Try again.")
}

function sessionName(prompt) {
  const line = prompt.trim().split('\n')[0].trim()
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line
}

async function sendInBackground({ workspace, prompt, name, command }) {
  const out = await runClaude(['--bg', `--name=${name}`, '--', prompt], { cwd: workspace, command })
  const id = /backgrounded\W+([0-9a-f]{8})\b/.exec(out)?.[1]
  if (!id) throw new Error("Claude didn't confirm the session. Run \"claude agents\" to check it.")
  return id
}

// working, waiting, done, failed or stopped
function stateOf({ state, status }) {
  return state === 'blocked' || status === 'waiting' ? 'waiting' : state
}

function parseSessions(out) {
  // Shell start-up files on a Mac may print something first.
  const list = JSON.parse(out.slice(out.search(/^\[/m)))
  return new Map(
    list
      .filter((item) => item.kind === 'background' && item.id)
      .map((item) => [
        item.id,
        { state: stateOf(item), sessionId: item.sessionId, live: Boolean(item.pid) }
      ])
  )
}

async function listSessions(command) {
  return parseSessions(await runClaude(['agents', '--json', '--all'], { command }))
}

async function stopSession(id, command) {
  await runClaude(['stop', id], { command })
}

// The claude command only hands a session over from a real terminal, so this
// gives it one that stays out of sight.
async function handOver(sessionId, workspace) {
  let result
  if (process.platform === 'darwin') {
    const script = 'exec /usr/bin/script -q /dev/null claude "$@"'
    result = await run('/bin/zsh', ['-lic', script, 'claude', '--desktop', '--resume', sessionId], { cwd: workspace })
  } else {
    const script = `Set-Location -LiteralPath ${psQuote(workspace)}; claude --desktop --resume ${psQuote(sessionId)}; exit $LASTEXITCODE`
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    const command = `start "" /min /wait powershell.exe -NoProfile -EncodedCommand ${encoded}`
    result = await run('cmd.exe', ['/d', '/s', '/c', `"${command}"`], { windowsVerbatimArguments: true })
  }
  if (result.code !== 0) {
    throw new Error("Couldn't open the session in the desktop app. Check that Claude Code is up to date.")
  }
}

async function openInDesktop({ id, workspace }) {
  const session = (await listSessions()).get(id)
  if (!session) throw new Error('That session no longer exists.')
  if (session.state === 'working') throw new Error('Claude is still working. Wait for it to finish, or stop it first.')
  // A session moves to the desktop app only when nothing else is running it.
  if (session.live) await stopSession(id)
  await handOver(session.sessionId, workspace)
}

module.exports = {
  claudeError,
  listSessions,
  openInDesktop,
  parseSessions,
  sendInBackground,
  sessionName,
  stopSession
}
