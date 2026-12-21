const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { pathToFileURL } = require('node:url')
const { deleteLink, findLink, linkFile, listLinks, renameLinkProfile, resolveLink, saveLink } = require('../src/lib/links')

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher links-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'Työtila')
  fs.mkdirSync(path.join(dir, 'dashboard'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'dashboard', 'index.html'), '<p>hi</p>')
  fs.writeFileSync(path.join(root, 'outside.html'), '<p>out</p>')
  return dir
}

test('a web address is kept, and a name is made from it when none is given', (t) => {
  const dir = workspace(t)
  const link = saveLink(dir, { name: ' ', target: ' www.example.com/report?id=1 ' })
  assert.deepEqual(listLinks(dir), [{ id: link.id, name: 'example.com', target: 'https://www.example.com/report?id=1' }])
  assert.deepEqual(resolveLink(dir, link.target), { url: 'https://www.example.com/report?id=1' })
  assert.ok(fs.existsSync(linkFile(dir)))
})

test('a file inside the workspace is saved relative to it with forward slashes', (t) => {
  const dir = workspace(t)
  const file = path.join(dir, 'dashboard', 'index.html')
  for (const target of [file, pathToFileURL(file).href, 'dashboard\\index.html']) {
    const link = saveLink(dir, { name: '', target })
    assert.equal(link.target, 'dashboard/index.html')
    assert.equal(link.name, 'dashboard')
    assert.deepEqual(resolveLink(dir, link.target), { file })
  }
})

test('a file outside the workspace keeps its full path', (t) => {
  const dir = workspace(t)
  const file = path.join(path.dirname(dir), 'outside.html')
  assert.equal(saveLink(dir, { name: 'Out', target: file }).target, file)
})

test('missing files, unsafe addresses and empty targets are refused', (t) => {
  const dir = workspace(t)
  assert.throws(() => saveLink(dir, { name: 'x', target: ' ' }), /Enter an address/)
  assert.throws(() => saveLink(dir, { name: 'x', target: 'missing.html' }), /doesn't exist/)
  assert.throws(() => saveLink(dir, { name: 'x', target: 'javascript:alert(1)' }), /https:\/\//)
  assert.throws(() => saveLink(dir, { name: 'x', target: 'https://' }), /isn't complete/)
  assert.equal(fs.existsSync(linkFile(dir)), false)
})

test('a link can be changed in place and deleted', (t) => {
  const dir = workspace(t)
  const a = saveLink(dir, { name: 'a', target: 'https://a.example' })
  saveLink(dir, { name: 'b', target: 'https://b.example' })
  saveLink(dir, { id: a.id, name: 'A', target: 'dashboard/index.html' })
  assert.deepEqual(listLinks(dir).map((link) => link.name), ['A', 'b'])
  assert.equal(findLink(dir, a.id).target, 'dashboard/index.html')
  deleteLink(dir, a)
  assert.deepEqual(listLinks(dir).map((link) => link.name), ['b'])
  assert.throws(() => findLink(dir, a.id), /no longer saved/)
})

test('a link can show in some profiles only, and follows their new names', (t) => {
  const dir = workspace(t)
  const a = saveLink(dir, { name: 'a', target: 'https://a.example', profiles: ['Default', 'Analysis'] })
  const b = saveLink(dir, { name: 'b', target: 'https://b.example', profiles: [] })
  assert.equal('profiles' in b, false)
  renameLinkProfile(dir, 'analysis', 'Research')
  assert.deepEqual(findLink(dir, a.id).profiles, ['Default', 'Research'])
  assert.deepEqual(findLink(dir, b.id), b)
})

test('a broken file is reported and left alone', (t) => {
  const dir = workspace(t)
  fs.mkdirSync(path.dirname(linkFile(dir)), { recursive: true })
  fs.writeFileSync(linkFile(dir), '{ broken')
  assert.throws(() => saveLink(dir, { name: 'x', target: 'https://x.example' }), /Couldn't read/)
  assert.equal(fs.readFileSync(linkFile(dir), 'utf8'), '{ broken')
})
