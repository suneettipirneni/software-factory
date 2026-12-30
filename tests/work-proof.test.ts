import test from 'node:test'
import assert from 'node:assert/strict'
import { literalOutputs, workProof } from '../server/codex/workProof.ts'

test('literal shell writes are visible without interpreting arbitrary expressions', () => {
  assert.deepEqual(
    literalOutputs(`/bin/zsh -lc "cat > inventory.regression.test.mjs <<'EOF'\nhello\nEOF"`),
    ['inventory.regression.test.mjs'],
  )
  for (const command of [
    'cat file',
    'cat > $path <<EOF',
    'cat > /tmp/file <<EOF',
    'echo "cat > file <<EOF"',
  ])
    assert.deepEqual(literalOutputs(command), [])
})
test('independent specialist checks must exercise a distinct target', () => {
  const previous = new Set(['pnpm test'])
  for (const cmd of [
    'rg assert',
    'python -c "assert 2==2"',
    'python -c "assert True"',
    'node -e "assert.strictEqual(42,42)"',
    'node -e "assert(true)"',
    'node -e "assert.ok(false === false)"',
    'git diff --check',
    'node --check test.mjs',
    '/bin/zsh -lc "pnpm test"',
    'grep test file',
    'rg test && pnpm test',
    'npm run check-format',
    'node -p 1',
  ])
    assert.notEqual(workProof(cmd, false, previous), 'distinct')
  for (const cmd of [
    'pnpm test --filter cart',
    'python -c "from cart import price; assert price(2)==2"',
    'node --test tax.test.mjs',
  ])
    assert.equal(workProof(cmd, false, previous), 'distinct')
})

test('presentation changes and shell wrappers cannot manufacture independent checks', () => {
  for (const cmd of [
    'pnpm test && npm run build',
    'pnpm test # boundaries',
    'pnpm  test',
    'pnpm run test',
    'pnpm test --reporter=verbose',
    'CI=1 pnpm test',
    'pnpm test 2>&1',
    '/opt/bin/pnpm test --silent',
    'pnpm test > /tmp/result',
    'pnpm test -- --verbose',
  ]) {
    assert.equal(workProof(cmd, true, new Set(['pnpm test'])), 'repeated', cmd)
  }
  for (const cmd of [
    'node -p "require(\'node:assert\')"',
    'node -e "require(\'node:assert\')"',
    'test -f inventory.test.mjs',
    'node -p "1" # pnpm test',
    `node --input-type=module -e "import assert from 'node:assert'"`,
    'python -c "import unittest"',
    'pnpm exec eslint pytest',
  ]) {
    assert.equal(workProof(cmd, false, new Set()), 'missing', cmd)
  }
})

test('a combined shell write records both regression files and ignores code examples in their bodies', () => {
  const script = `/bin/zsh -lc "cat > queue.dedup.test.mjs <<'EOF'
cat > fake.test.mjs <<'NOT_A_COMMAND'
NOT_A_COMMAND
EOF
cat > queue.races.test.mjs <<'EOF'
import test from 'node:test'
EOF"`
  assert.deepEqual(literalOutputs(script), ['queue.dedup.test.mjs', 'queue.races.test.mjs'])
})

test('a shell-quoted negation within one inline Node assertion retains its identity', () => {
  const direct = "node --input-type=module -e 'if(!reverse) { assert.equal(dup(),B) }\n'"
  const encoded = `/bin/zsh -c "node --input-type=module -e 'if("'!reverse) { assert.equal(dup(),B) }\n'"'"`
  assert.equal(workProof(encoded, false, new Set()), 'distinct')
  assert.equal(workProof(encoded, false, new Set([direct])), 'repeated')
  for (const suffix of ['; true', ' || true', ' | cat', ' &']) {
    assert.equal(workProof(encoded.slice(0, -1) + suffix + '"', false, new Set()), 'missing')
  }
})
