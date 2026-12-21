const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { deletePrompt, listPrompts, promptFile, renamePromptProfile, savePrompt } = require('../src/lib/prompts')

function workspaces(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher prompts-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return ['one', 'two'].map((name) => {
    const dir = path.join(root, name)
    fs.mkdirSync(dir)
    return dir
  })
}

const names = (workspace) => listPrompts(workspace).map((prompt) => prompt.name)

test('a workspace sees its own prompts first, then the shared ones', (t) => {
  const [one, two] = workspaces(t)
  assert.deepEqual(listPrompts(one), [])
  savePrompt(one, { name: 'Shared', text: 's', shared: true })
  savePrompt(one, { name: ' Päivä ', text: 'line\n\n', shared: false })
  assert.deepEqual(names(one), ['Päivä', 'Shared'])
  assert.deepEqual(names(two), ['Shared'])
  assert.equal(listPrompts(one)[0].text, 'line\n\n')
  assert.ok(fs.existsSync(path.join(one, '.claude', 'launcher-prompts.json')))
})

test('a prompt can be changed in place, moved first, shared and deleted', (t) => {
  const [one, two] = workspaces(t)
  for (const name of ['a', 'b', 'c']) savePrompt(one, { name, text: name, shared: false })
  const b = listPrompts(one)[1]
  savePrompt(one, { ...b, name: 'B' })
  assert.deepEqual(names(one), ['a', 'B', 'c'])
  savePrompt(one, { ...b, first: true })
  assert.deepEqual(names(one), ['b', 'a', 'c'])
  savePrompt(one, { ...b, shared: true })
  assert.deepEqual(names(one), ['a', 'c', 'b'])
  assert.deepEqual(names(two), ['b'])
  deletePrompt(two, listPrompts(two)[0])
  assert.deepEqual(names(one), ['a', 'c'])
})

test('a prompt can show in some profiles only, but not when it is shared', (t) => {
  const [one] = workspaces(t)
  savePrompt(one, { name: 'a', text: 'a', shared: false, profiles: ['Analysis'] })
  renamePromptProfile(one, 'Analysis', 'Research')
  const [prompt] = listPrompts(one)
  assert.deepEqual(prompt.profiles, ['Research'])
  savePrompt(one, { ...prompt, shared: true })
  assert.equal('profiles' in listPrompts(one)[0], false)
})

test('empty prompts are refused and a broken file is left alone', (t) => {
  const [one] = workspaces(t)
  assert.throws(() => savePrompt(one, { name: ' ', text: 'x', shared: false }), /Enter a name/)
  assert.throws(() => savePrompt(one, { name: 'x', text: ' ', shared: false }), /Enter a prompt/)
  const shared = promptFile(one, true)
  fs.writeFileSync(shared, '{ broken')
  assert.throws(() => savePrompt(one, { name: 'x', text: 'x', shared: false }), /Couldn't read/)
  assert.equal(fs.existsSync(promptFile(one, false)), false)
  assert.equal(fs.readFileSync(shared, 'utf8'), '{ broken')
})
