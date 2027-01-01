import { cases } from '../codex/testCases.ts'
import { suiteVerdict } from './evidence.ts'

// Node reports a file as a failed subtest when the module never loaded.
// Once it loads, only the actual case names appear in the full run.
const filePrefix = 'Node test file: '
function safeFile(path: string) {
  return /^[\w][\w./-]*\.[cm]?[jt]s$/.test(path) && !path.includes('..')
}
export function failures(output: string, verify: string) {
  const names = cases(output, true, verify)
  if (verify !== 'node --test') return names
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '').replace(/\r/g, '')
  if (!/\b(?:ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|SyntaxError:)/.test(plain)) return names
  for (const match of plain.matchAll(
    /^test at (.+):1:1\n✖ (.+?) \([\d.]+ms\)\n\s*'test failed'$/gm,
  )) {
    const file = match[1]
    if (file === match[2] && safeFile(file) && names.delete(file)) names.add(filePrefix + file)
  }
  return names
}

export function focusedCommand(command: string, name: string) {
  if (!name.startsWith(filePrefix) || !/^(?:cd [AB] && )?node --test$/.test(command)) return
  const path = name.slice(filePrefix.length)
  if (safeFile(path)) return command + ' ' + path
}

export function focusedCases(output: string, exitCode: number, status: string, command: string) {
  const names = cases(output, false)
  // Even an empty Node file can produce a passing file summary.
  names.delete(command.split(' ').at(-1)!)
  return suiteVerdict(output, exitCode, status) === 'passed' ? names : new Set<string>()
}
