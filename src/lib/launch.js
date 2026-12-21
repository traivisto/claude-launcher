const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')

// Windows refuses to open links longer than about 2,080 characters.
const MAX_URL = 2000
// Keeps the encoded command under the 8,191 characters that cmd.exe allows.
const MAX_TERMINAL_PROMPT = 2000
// Keeps the whole command well under Windows' 32,767 character limit.
const MAX_BACKGROUND_PROMPT = 10000

function buildPrompt(prompt, files) {
  const text = prompt.trim()
  if (!files.length) return text
  const list = ['Attached files:', ...files.map((file) => `- ${file}`)].join('\n')
  return text ? `${text}\n\n${list}` : list
}

function desktopUrl({ workspace, prompt }) {
  const query = [`folder=${encodeURIComponent(workspace)}`]
  if (prompt) query.push(`q=${encodeURIComponent(prompt)}`)
  return `claude://code/new?${query.join('&')}`
}

// Cowork takes several folders and real attachments.
function coworkUrl({ prompt, folders, files }) {
  const query = [
    ...(prompt ? [['q', prompt]] : []),
    ...folders.map((folder) => ['folder', folder]),
    ...files.map((file) => ['file', file])
  ]
  return `claude://cowork/new?${query.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&')}`
}

function fitsInLink(url) {
  return url.length <= MAX_URL
}

function needsPromptFile({ mode, workspace, prompt }) {
  if (mode === 'desktop') return !fitsInLink(desktopUrl({ workspace, prompt }))
  return prompt.length > (mode === 'terminal' ? MAX_TERMINAL_PROMPT : MAX_BACKGROUND_PROMPT)
}

// A launcher started from inside a Claude session must not make the sessions
// it starts look like part of that one.
function childEnv() {
  if (!process.env.CLAUDECODE) return process.env
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(CLAUDECODE$|CLAUDE_(CODE|AGENT|PID))/.test(name))
  )
}

function claudeArgs({ prompt, folders }) {
  const args = []
  if (folders.length) args.push('--add-dir', ...folders)
  // "--" ends the folder list and lets a prompt start with a dash.
  if (prompt) args.push('--', prompt)
  return args
}

function psQuote(text) {
  return `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`
}

// Windows PowerShell 5.1 doesn't escape quotes when it starts a program.
function psNativeArg(text) {
  let escaped = text.replace(/(\\*)"/g, '$1$1\\"')
  if (/\s/.test(text)) escaped = escaped.replace(/(\\+)$/, '$1$1')
  return psQuote(escaped)
}

// Without arguments, only opens the shell in the workspace.
function windowsScript({ workspace, args, command = 'claude' }) {
  const enter = `Set-Location -LiteralPath ${psQuote(workspace)}`
  if (!args) return enter
  return [
    enter,
    `$launchArgs = @(${args.map(psNativeArg).join(', ')})`,
    `& ${psQuote(command)} @launchArgs`
  ].join('\n')
}

function shQuote(text) {
  return `'${text.replace(/'/g, `'\\''`)}'`
}

function macScript({ workspace, args }) {
  return [
    '#!/bin/zsh -l',
    'rm -f -- "$0"',
    `cd -- ${shQuote(workspace)} || exit 1`,
    `exec claude ${args.map(shQuote).join(' ')}`,
    ''
  ].join('\n')
}

function start(file, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore', env: childEnv(), ...options })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

// Opens a terminal in the workspace and runs claude there with the arguments,
// or nothing if there are none.
async function launchTerminal({ workspace, args, home, command }) {
  if (process.platform === 'darwin') {
    if (!args) return start('open', ['-a', 'Terminal', workspace])
    const file = path.join(home, `launch-${Date.now()}.command`)
    fs.writeFileSync(file, macScript({ workspace, args }), { mode: 0o700 })
    return start('open', ['-a', 'Terminal', file])
  }
  if (process.platform !== 'win32') throw new Error('Terminal launch works on Windows and Mac only.')

  const script = windowsScript({ workspace, args, command })
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const shell = ['-NoLogo', '-NoExit', '-EncodedCommand', encoded]
  try {
    await start('wt.exe', ['powershell.exe', ...shell])
  } catch {
    // No Windows Terminal. "start" gives PowerShell a window of its own.
    const line = `"start "" powershell.exe ${shell.join(' ')}"`
    await start('cmd.exe', ['/d', '/s', '/c', line], { windowsVerbatimArguments: true, windowsHide: true })
  }
}

module.exports = {
  buildPrompt,
  childEnv,
  claudeArgs,
  coworkUrl,
  desktopUrl,
  fitsInLink,
  launchTerminal,
  macScript,
  needsPromptFile,
  psQuote,
  windowsScript
}
