import { relative, resolve } from 'node:path'
import { checkParts } from './verification.ts'
import { probeIdentity } from './probeIdentity.ts'
import { fingerprint } from './verificationHistory.ts'

type Family = 'node' | 'js' | 'python'
type FamilyKey = `${Family}:${string}`

function key(cwd: string, path: string): FamilyKey | undefined {
  const local = relative(cwd, resolve(cwd, path))
  if (!local || local.startsWith('../')) return
  const hash = fingerprint(local)
  if (/\.test\.[cm]?js$/.test(local)) return `node:${hash}`
  if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(local)) return `js:${hash}`
  if (/(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(local)) return `python:${hash}`
}

// Track explicit regression selections separately from general evidence.
// Keep identities only, and invalidate every pass after a later edit.
export function testSelection(cwd: string, prior: string[] = []) {
  const edited = new Set(prior)
  const passed = new Set<string>()
  return {
    edit(changes: { path: string; kind?: string }[]) {
      passed.clear()
      for (const change of changes) {
        if (typeof change.path !== 'string') continue
        const id = key(cwd, change.path)
        if (!id) continue
        if (change.kind === 'delete') edited.delete(id)
        else edited.add(id)
      }
    },
    pass(command: string) {
      if (!edited.size) return
      const parts = checkParts(command)
      if (parts.length !== 1) return
      const cmd = probeIdentity(parts[0])
      if (/--test-(?:name-pattern|skip-pattern|only|shard)\b/.test(cmd)) return
      const runner =
        /^(node (?:--[\w-]+(?:=\S+)? )*--test|(?:python[\d.]* -m )?pytest|(?:(?:pnpm exec|npx|yarn|bunx) )?(?:vitest(?: run)?|jest|playwright test))(?: |$)/.exec(
          cmd,
        )
      if (!runner) return
      const rest = cmd.slice(runner[0].length).trim()
      const node = runner[1].startsWith('node ')
      const python = runner[1].endsWith('pytest')
      const applies = (id: string) =>
        python
          ? id.startsWith('python:')
          : node
            ? id.startsWith('node:')
            : !id.startsWith('python:')
      if (!rest) {
        for (const id of edited) if (applies(id)) passed.add(id)
        return
      }
      const args = rest.match(/(?:[^\s'"]+|'[^']*'|"[^"]*")+/g) ?? []
      if (args.some((arg) => arg.startsWith('-') || arg.includes('::'))) return
      for (const arg of args) {
        const id = key(cwd, arg.replace(/^(['"])(.*)\1$/, '$2'))
        if (id && applies(id) && edited.has(id)) passed.add(id)
      }
    },
    pending() {
      return [...edited].filter((id) => !passed.has(id))
    },
  }
}
