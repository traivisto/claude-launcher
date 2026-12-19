// Removes parts of Electron that the popup never uses from the Windows build.
const fs = require('node:fs')
const path = require('node:path')

const app = path.join(__dirname, '..', 'dist', 'Claude Launcher-win32-x64')
const locales = path.join(app, 'locales')

// The interface is in English only. Chromium falls back to en-US.
if (!fs.existsSync(path.join(locales, 'en-US.pak'))) throw new Error('en-US.pak is missing from the build')
for (const name of fs.readdirSync(locales)) {
  if (name !== 'en-US.pak') fs.rmSync(path.join(locales, name))
}
// Only WebGPU needs these.
for (const name of ['dxcompiler.dll', 'dxil.dll']) fs.rmSync(path.join(app, name), { force: true })
