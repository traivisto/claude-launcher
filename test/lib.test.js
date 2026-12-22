const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { attachmentsDir, copyAttachments, newBatchDir, safeName } = require('../src/lib/attachments')
const { syncExtraFolders } = require('../src/lib/claude-settings')
const { loadConfig, saveConfig } = require('../src/lib/config')
const { buildPrompt, claudeArgs, coworkUrl, desktopUrl, macScript, needsPromptFile, windowsScript } = require('../src/lib/launch')
const { historyDirName, scanWorkspaces, suggestFolders } = require('../src/lib/workspaces')
const { MAX_LENGTH, readDescription, saveDescription } = require('../src/lib/descriptions')

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function write(file, text = '') {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

test('scan lists recent Claude workspaces first and plain folders last', async (t) => {
  const dir = tempDir(t)
  const root = path.join(dir, 'root')
  const projectsDir = path.join(dir, 'projects')
  for (const name of ['old', 'new', 'used']) write(path.join(root, name, 'CLAUDE.md'))
  for (const name of ['plain', '.hidden', 'node_modules']) fs.mkdirSync(path.join(root, name))
  write(path.join(root, 'a-file.txt'))
  const session = (name, time) => {
    const file = path.join(projectsDir, historyDirName(path.join(root, name)), 's.jsonl')
    write(file)
    fs.utimesSync(file, time, time)
  }
  session('old', 1000)
  session('new', 2000)
  const lastUsed = { [path.join(root, 'used')]: 3000 * 1000 }
  const { workspaces, unreadable } = await scanWorkspaces({
    roots: [root, path.join(dir, 'gone')], projectsDir, lastUsed
  })
  assert.deepEqual(workspaces.map((item) => item.name), ['used', 'new', 'old', 'plain'])
  assert.deepEqual(unreadable, [path.join(dir, 'gone')])
})

test('a single workspace is listed as it is, not its subfolders', async (t) => {
  const dir = tempDir(t)
  const projectsDir = path.join(dir, 'projects')
  const app = path.join(dir, 'elsewhere', 'app')
  write(path.join(app, 'CLAUDE.md'))
  fs.mkdirSync(path.join(app, 'src'))
  const root = path.join(dir, 'root')
  fs.mkdirSync(path.join(root, 'other'), { recursive: true })
  write(path.join(dir, 'a-file.txt'))
  const { workspaces, unreadable } = await scanWorkspaces({
    roots: [root],
    single: [app, path.join(dir, 'gone'), path.join(dir, 'a-file.txt')],
    projectsDir
  })
  assert.deepEqual(workspaces.map((item) => [item.name, item.isClaude]), [['app', true], ['other', false]])
  assert.deepEqual(unreadable, [path.join(dir, 'gone'), path.join(dir, 'a-file.txt')])
})

test('folders are suggested from CLAUDE.md and from files past sessions used', async (t) => {
  const dir = tempDir(t)
  const projectsDir = path.join(dir, 'projects')
  const at = (name) => path.join(dir, name)
  const workspaces = ['app', 'app-docs', 'shared', 'rare', 'api'].map((name) => ({
    path: at(name), name, isClaude: true
  }))
  write(path.join(at('app'), 'CLAUDE.md'), 'Notes live in app-docs.')
  const touch = (name) => JSON.stringify({ input: { file_path: path.join(at(name), 'x.js') } })
  write(
    path.join(projectsDir, historyDirName(at('app')), 's.jsonl'),
    [touch('shared'), touch('shared'), touch('shared'), touch('rare')].join('\n')
  )
  const found = await suggestFolders({ workspace: at('app'), workspaces, projectsDir })
  assert.deepEqual(found.sort(), [at('app-docs'), at('shared')].sort())

  // An unchanged session is remembered, also for workspaces in another order.
  const history = path.join(projectsDir, historyDirName(at('app')), 's.jsonl')
  const read = t.mock.method(fs, 'createReadStream')
  const suggest = (list) => suggestFolders({ workspace: at('app'), workspaces: list, projectsDir })
  assert.deepEqual((await suggest([...workspaces].reverse())).sort(), found)
  assert.equal(read.mock.callCount(), 0)
  // A changed session and a new workspace are both noticed.
  fs.appendFileSync(history, `\n${touch('rare')}\n${touch('rare')}\n${[1, 2, 3].map(() => touch('late')).join('\n')}`)
  assert.ok((await suggest(workspaces)).includes(at('rare')))
  const late = { path: at('late'), name: 'late', isClaude: true }
  assert.ok((await suggest([...workspaces, late])).includes(at('late')))
})

test('settings sync keeps the user\'s own settings and removes only managed folders', (t) => {
  const workspace = tempDir(t)
  const file = path.join(workspace, '.claude', 'settings.local.json')
  assert.deepEqual(syncExtraFolders({ workspace, wanted: [] }), [])
  assert.equal(fs.existsSync(file), false)

  write(file, '\uFEFF' + JSON.stringify({
    model: 'x', permissions: { allow: ['Bash(ls)'], additionalDirectories: ['mine', 'old'] }
  }))
  const managed = syncExtraFolders({ workspace, wanted: ['mine', 'new'], managed: ['old'] })
  assert.deepEqual(managed, ['new'])
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
    model: 'x', permissions: { allow: ['Bash(ls)'], additionalDirectories: ['mine', 'new'] }
  })
  syncExtraFolders({ workspace, wanted: [], managed })
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).permissions.additionalDirectories, ['mine'])

  write(file, '{ broken')
  assert.throws(() => syncExtraFolders({ workspace, wanted: ['a'] }), /Couldn't read/)
  assert.equal(fs.readFileSync(file, 'utf8'), '{ broken')
})

test('attachments are copied under safe, unique names', async (t) => {
  const dir = tempDir(t)
  write(path.join(dir, 'a', 'shot.png'), 'one')
  write(path.join(dir, 'b', 'shot.png'), 'two')
  const batch = newBatchDir(attachmentsDir(dir, path.join(dir, 'ws')))
  const files = await copyAttachments([
    { name: 'shot.png', path: path.join(dir, 'a', 'shot.png') },
    { name: 'shot.png', path: path.join(dir, 'b', 'shot.png') },
    { name: 'image.png', data: Buffer.from('three') }
  ], batch)
  assert.deepEqual(files.map((file) => path.basename(file)), ['shot.png', 'shot-2.png', 'image.png'])
  assert.deepEqual(files.map((file) => fs.readFileSync(file, 'utf8')), ['one', 'two', 'three'])
  assert.equal(safeName('../..'), 'attachment')
  await assert.rejects(copyAttachments([{ name: 'gone', path: path.join(dir, 'gone') }], batch), /Couldn't copy gone/)
})

test('a copy gets a composed (NFC) name even when the original is decomposed', async (t) => {
  const dir = tempDir(t)
  const name = 'Pöytäkirja ä.pdf'
  const original = path.join(dir, name.normalize('NFD'))
  write(original, 'sisältö')
  const batch = newBatchDir(attachmentsDir(dir, path.join(dir, 'ws')))
  const [file] = await copyAttachments([{ name: path.basename(original), path: original }], batch)
  assert.equal(path.basename(file), name.normalize('NFC'))
  assert.deepEqual(fs.readdirSync(batch), [name.normalize('NFC')])
  assert.equal(fs.readFileSync(path.join(batch, name.normalize('NFC')), 'utf8'), 'sisältö')
})

test('a broken config is kept and replaced with defaults', (t) => {
  const dir = tempDir(t)
  const file = path.join(dir, 'config.json')
  saveConfig(file, { ...loadConfig(file), roots: ['r'] })
  assert.deepEqual(loadConfig(file).roots, ['r'])
  fs.writeFileSync(file, '{')
  assert.deepEqual(loadConfig(file).roots, [])
  assert.equal(fs.readdirSync(dir).filter((name) => name.includes('unreadable')).length, 1)
})

test('desktop links carry the folder and prompt, and long prompts need a file', () => {
  const workspace = 'C:\\My Work\\R&D #1'
  const prompt = buildPrompt(' Fix ä & "b"\nnow ', ['C:\\x\\shot.png'])
  assert.equal(prompt, 'Fix ä & "b"\nnow\n\nAttached files:\n- C:\\x\\shot.png')
  const url = new URL(desktopUrl({ workspace, prompt }))
  assert.equal(url.searchParams.get('folder'), workspace)
  assert.equal(url.searchParams.get('q'), prompt)
  assert.equal(needsPromptFile({ mode: 'desktop', workspace, prompt }), false)
  assert.equal(needsPromptFile({ mode: 'desktop', workspace, prompt: 'x'.repeat(2500) }), true)
  assert.equal(needsPromptFile({ mode: 'background', workspace, prompt: 'x'.repeat(2500) }), false)
})

test('Cowork links carry every folder and file', () => {
  const folders = ['C:\\My Work\\R&D', 'C:\\Downloads']
  const files = ['C:\\x\\kuva ä.png', 'C:\\x\\b.pdf']
  const url = new URL(coworkUrl({ prompt: 'Lue & vertaa', folders, files }))
  assert.equal(url.host + url.pathname, 'cowork/new')
  assert.equal(url.searchParams.get('q'), 'Lue & vertaa')
  assert.deepEqual(url.searchParams.getAll('folder'), folders)
  assert.deepEqual(url.searchParams.getAll('file'), files)
  assert.equal(new URL(coworkUrl({ prompt: '', folders, files: [] })).searchParams.has('q'), false)
})

test('the PowerShell script passes every argument through unchanged', { skip: process.platform !== 'win32' }, (t) => {
  const workspace = path.join(tempDir(t), "It's; a $folder")
  fs.mkdirSync(workspace)
  const out = path.join(workspace, 'out.json')
  const echo = path.join(workspace, 'echo.js')
  write(echo, `require('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }))`)
  const folders = ['C:\\with space\\', 'C:\\plain']
  const prompts = [
    '-starts with a dash',
    'say "hi" to C:\\dir\\" and \\\\server\\',
    "it's ’curly’ $env:PATH `tick` ; & | % ! ä 日本 🎉",
    'line one\nline "two"\n\nline three',
    '"quoted"'
  ]
  for (const prompt of prompts) {
    // Node would read the leading options itself, so hand it the script first.
    const script = windowsScript({ workspace, args: claudeArgs({ prompt, folders }), command: process.execPath })
      .replace('@launchArgs', `'${echo.replace(/'/g, "''")}' @launchArgs`)
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', encoded])
    const result = JSON.parse(fs.readFileSync(out, 'utf8'))
    assert.equal(fs.realpathSync.native(result.cwd), fs.realpathSync.native(workspace))
    assert.deepEqual(result.args, claudeArgs({ prompt, folders }))
  }
})

test('without arguments the Windows script only enters the workspace', () => {
  assert.equal(windowsScript({ workspace: "C:\\It's here" }), "Set-Location -LiteralPath 'C:\\It''s here'")
})

test('the Mac script quotes the workspace and prompt', () => {
  const script = macScript({ workspace: "/Users/x/It's", args: claudeArgs({ prompt: "don't $stop", folders: ['/a b'] }) })
  assert.match(script, /^#!\/bin\/zsh -l\n/)
  assert.ok(script.includes(`cd -- '/Users/x/It'\\''s' || exit 1`))
  assert.ok(script.includes(`exec claude '--add-dir' '/a b' '--' 'don'\\''t $stop'`))
})

test('a description is one short line kept in the workspace', (t) => {
  const workspace = path.join(tempDir(t), 'app')
  fs.mkdirSync(workspace)
  assert.equal(readDescription(workspace), '')
  assert.equal(saveDescription(workspace, '  Plans,\n  forecasts  and decks '), 'Plans, forecasts and decks')
  assert.equal(readDescription(workspace), 'Plans, forecasts and decks')
  assert.equal(saveDescription(workspace, 'x'.repeat(200)).length, MAX_LENGTH)
  const file = path.join(workspace, '.claude', 'launcher-workspace.json')
  fs.writeFileSync(file, JSON.stringify({ description: 'Old', other: 1 }))
  saveDescription(workspace, '')
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { other: 1 })
  fs.writeFileSync(file, JSON.stringify({ description: 'Gone' }))
  saveDescription(workspace, ' ')
  assert.equal(fs.existsSync(file), false)
  fs.writeFileSync(file, 'not json')
  assert.equal(readDescription(workspace), '')
})
