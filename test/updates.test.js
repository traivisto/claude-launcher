const assert = require('node:assert/strict')
const { test } = require('node:test')
const { isNewer, latestVersion } = require('../src/lib/updates')

test('versions are compared as numbers', () => {
  assert.equal(isNewer('0.5.0', '0.4.0'), true)
  assert.equal(isNewer('0.10.0', '0.9.9'), true)
  assert.equal(isNewer('1.0.0', '0.9.9'), true)
  assert.equal(isNewer('0.5.0', '0.5.0'), false)
  assert.equal(isNewer('0.4.9', '0.5.0'), false)
  assert.equal(isNewer('nonsense', '0.5.0'), false)
})

test('the latest version comes from the release tag', async () => {
  const answer = (ok, body) => async () => ({ ok, status: ok ? 200 : 403, json: async () => body })
  assert.equal(await latestVersion(answer(true, { tag_name: 'v0.5.0' })), '0.5.0')
  await assert.rejects(latestVersion(answer(true, {})), /no version/)
  await assert.rejects(latestVersion(answer(false)), /403/)
})
