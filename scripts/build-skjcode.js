/**
 * Builds the headless SKJ Code CLI binary and copies it into resources/skjcode
 * so electron-builder can bundle it as an extra resource.
 *
 * Requirements: the SKJcode source checkout (SKJCODE_ROOT, default
 * E:\projet app\SKJcode) and Bun installed (SKJCODE_BUN or bun on PATH).
 */
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const root = process.env.SKJCODE_ROOT || 'E:\\projet app\\SKJcode'
const cliDir = path.join(root, 'packages', 'cli')
const bun = process.env.SKJCODE_BUN || (process.platform === 'win32' ? 'bun.exe' : 'bun')

function targetName() {
  const osName =
    process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'darwin' : 'linux'
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  return `${osName}-${arch}`
}

const target = targetName()
const distDir = path.join(cliDir, 'dist', `cli-${target}`, 'bin')
const exeName = process.platform === 'win32' ? 'opencode.exe' : 'opencode'
const outName = process.platform === 'win32' ? 'skjcode.exe' : 'skjcode'
const srcBinary = path.join(distDir, exeName)
const destDir = path.join(__dirname, '..', 'resources', 'skjcode')
const destBinary = path.join(destDir, outName)

if (!fs.existsSync(cliDir)) {
  console.error(`SKJcode source not found at ${cliDir}. Set SKJCODE_ROOT to your SKJcode checkout.`)
  process.exit(1)
}

console.log(`Building SKJ Code (${target}) from ${root} ...`)
const result = spawnSync(
  bun,
  ['run', '--cwd', cliDir, 'script/build.ts', '--skip-web-ui', '--skip-install'],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, OPENCODE_TARGET: target },
    shell: process.platform === 'win32',
  }
)
if (result.status !== 0) {
  console.error('SKJ Code build failed.')
  process.exit(result.status || 1)
}
if (!fs.existsSync(srcBinary)) {
  console.error(`Built binary not found: ${srcBinary}`)
  process.exit(1)
}

fs.mkdirSync(destDir, { recursive: true })
fs.copyFileSync(srcBinary, destBinary)
const sizeMb = (fs.statSync(destBinary).size / (1024 * 1024)).toFixed(1)
console.log(`Copied ${destBinary} (${sizeMb} MB)`)
