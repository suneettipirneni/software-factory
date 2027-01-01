import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

test('team controls and application selects use the shared UI primitives', () => {
  const violations: string[] = []
  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.tsx') || file.startsWith('components/ui/')) continue
    const source = readFileSync(join('src', file), 'utf8')
    const tags =
      file.startsWith('team/') || ['production/Forms.tsx', 'production/WorkLog.tsx'].includes(file)
        ? /<(button|select|input|textarea)(?=[\s/>])/g
        : /<(select)(?=[\s/>])/g
    for (const match of source.matchAll(tags)) {
      violations.push(
        file + ':' + source.slice(0, match.index).split('\n').length + ' <' + match[1] + '>',
      )
    }
  }
  assert.deepEqual(
    violations,
    [],
    'Use Button, Pressable, NativeSelect, Input or Textarea from components/ui',
  )
})
