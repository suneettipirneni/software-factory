import test from 'node:test'
import assert from 'node:assert/strict'
import { literalOutput, workProof } from '../server/codex/workProof.ts'

test('literal shell writes are visible without interpreting arbitrary expressions', () => {
  assert.equal(
    literalOutput(`/bin/zsh -lc "cat > inventory.regression.test.mjs <<'EOF'\nhello\nEOF"`),
    'inventory.regression.test.mjs',
  )
  for (const command of [
    'cat file',
    'cat > $path <<EOF',
    'cat > /tmp/file <<EOF',
    'echo "cat > file <<EOF"',
  ])
    assert.equal(literalOutput(command), undefined)
})
test('independent specialist checks must exercise a distinct target', () => {
  const previous = new Set(['pnpm test'])
  for (const cmd of [
    'rg assert',
    'git diff --check',
    'node --check test.mjs',
    '/bin/zsh -lc "pnpm test"',
    'grep test file',
    'rg test && pnpm test',
    'npm run check-format',
    'node -p 1',
  ])
    assert.equal(workProof(cmd, false, previous), false)
  for (const cmd of [
    'pnpm test --filter cart',
    'python -c "assert 2==2"',
    'node --test tax.test.mjs',
  ])
    assert.ok(workProof(cmd, false, previous))
})
