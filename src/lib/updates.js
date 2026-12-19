const REPO = 'traivisto/claude-launcher'
const DOWNLOAD_PAGE = `https://github.com/${REPO}/releases/latest`

function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text)
  return match && match.slice(1).map(Number)
}

function isNewer(latest, current) {
  const [a, b] = [parseVersion(latest), parseVersion(current)]
  if (!a || !b) return false
  const index = a.findIndex((number, i) => number !== b[i])
  return index >= 0 && a[index] > b[index]
}

async function latestVersion(fetch) {
  const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    signal: AbortSignal.timeout(15000)
  })
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
  const { tag_name: tag } = await response.json()
  const version = parseVersion(String(tag))
  if (!version) throw new Error('GitHub gave no version')
  return version.join('.')
}

module.exports = { DOWNLOAD_PAGE, isNewer, latestVersion }
