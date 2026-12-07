/**
 * patch-node-pty.js
 *
 * node-pty 1.1.0 ships `conpty_console_list_agent.js`, a helper process that
 * enumerates the processes attached to a ConPTY console when a terminal is
 * killed. On some Windows setups `AttachConsole` fails (the shell already
 * exited, PID 0, etc.), the helper throws an uncaught error and prints a big
 * stack trace to the console. The parent then waits for its 5 second timeout.
 *
 * This script wraps that native call in a try/catch so the helper always
 * reports a (possibly empty) process list and exits cleanly.
 *
 * It is idempotent and safe to run on every `npm install`.
 */

const fs = require('fs')
const path = require('path')

const file = path.join(
  __dirname,
  '..',
  'node_modules',
  'node-pty',
  'lib',
  'conpty_console_list_agent.js'
)

const MARKER = '[skj-ide patch]'

if (!fs.existsSync(file)) {
  console.log('[patch-node-pty] node-pty not installed, skipping.')
  process.exit(0)
}

let source = fs.readFileSync(file, 'utf8')

if (source.includes(MARKER)) {
  console.log('[patch-node-pty] already patched.')
  process.exit(0)
}

const original = 'var consoleProcessList = getConsoleProcessList(shellPid);'
if (!source.includes(original)) {
  console.warn('[patch-node-pty] expected line not found, skipping.')
  process.exit(0)
}

const patched = [
  '// ' + MARKER + ' AttachConsole can fail when the shell already exited.',
  'var consoleProcessList = [];',
  'try {',
  '  consoleProcessList = getConsoleProcessList(shellPid) || [];',
  '} catch (err) {',
  '  // No console to attach to any more: report an empty list.',
  '  consoleProcessList = [];',
  '}',
].join('\n')

source = source.replace(original, patched)
fs.writeFileSync(file, source, 'utf8')
console.log('[patch-node-pty] patched conpty_console_list_agent.js')
