const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')

// Windows refuses to open links longer than about 2,080 characters.
const MAX_URL = 2000
// Keeps the encoded command well under Windows' 32,767 character limit.
const MAX_TERMINAL_PROMPT = 6000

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

function needsPromptFile({ mode, workspace, prompt }) {
  return mode === 'desktop'
    ? desktopUrl({ workspace, prompt }).length > MAX_URL
    : prompt.length > MAX_TERMINAL_PROMPT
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

function windowsScript({ workspace, prompt, folders, command = 'claude' }) {
  const args = claudeArgs({ prompt, folders }).map(psNativeArg)
  return [
    `Set-Location -LiteralPath ${psQuote(workspace)}`,
    `$launchArgs = @(${args.join(', ')})`,
    `& ${psQuote(command)} @launchArgs`
  ].join('\n')
}

function shQuote(text) {
  return `'${text.replace(/'/g, `'\\''`)}'`
}

function macScript({ workspace, prompt, folders }) {
  return [
    '#!/bin/zsh -l',
    'rm -f -- "$0"',
    `cd -- ${shQuote(workspace)} || exit 1`,
    `exec claude ${claudeArgs({ prompt, folders }).map(shQuote).join(' ')}`,
    ''
  ].join('\n')
}

function start(file, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

async function launchTerminal({ workspace, prompt, folders, home, command }) {
  if (process.platform === 'darwin') {
    const file = path.join(home, `launch-${Date.now()}.command`)
    fs.writeFileSync(file, macScript({ workspace, prompt, folders }), { mode: 0o700 })
    return start('open', ['-a', 'Terminal', file])
  }
  if (process.platform !== 'win32') throw new Error('Terminal launch works on Windows and Mac only.')

  const script = windowsScript({ workspace, prompt, folders, command })
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const shell = ['-NoLogo', '-NoExit', '-EncodedCommand', encoded]
  try {
    await start('wt.exe', ['powershell.exe', ...shell])
  } catch {
    // No Windows Terminal.
    await start('powershell.exe', shell)
  }
}

module.exports = {
  buildPrompt,
  claudeArgs,
  desktopUrl,
  launchTerminal,
  macScript,
  needsPromptFile,
  windowsScript
}
