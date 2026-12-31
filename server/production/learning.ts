import { createHash, randomUUID } from 'node:crypto'
import {
  constants,
  readFileSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  openSync,
  closeSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { checkoutId, identity } from '../scopes.ts'
import { verification, type Ticket } from '../../shared/production/contracts.ts'
import {
  memoryRequest,
  workflows,
  type Experience,
  type Learning,
  type Memory,
} from '../../shared/production/learning.ts'

let volatile: DatabaseSync | undefined

function scope(cwd: string) {
  const root = realpathSync(cwd)
  const key = identity(root)
  if (!key) throw Error('Cannot identify the project for local memory.')
  return checkoutId(root, key)
}

function privateFile(file: string) {
  const directory = dirname(file)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const parent = lstatSync(directory)
  if (
    !parent.isDirectory() ||
    (process.getuid && (parent.uid !== process.getuid() || parent.mode & 0o022))
  )
    throw Error('Unsafe memory directory.')
  if (!lstatSync(file, { throwIfNoEntry: false })) {
    try {
      closeSync(openSync(file, 'wx', 0o600))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const stat = lstatSync(file + suffix, { throwIfNoEntry: false })
    if (
      stat &&
      (!stat.isFile() ||
        stat.nlink !== 1 ||
        (process.getuid && (stat.uid !== process.getuid() || stat.mode & 0o077)))
    )
      throw Error('Unsafe memory file.')
  }
}

function store<T>(run: (db: DatabaseSync) => T): T {
  const override = process.env.FACTORY_DB
  const memory = override === ':memory:' || (!override && !!process.env.NODE_TEST_CONTEXT)
  const file = override
    ? override + '.learning'
    : join(homedir(), '.software-factory', 'learning.sqlite')
  if (!memory) privateFile(file)
  const db = memory ? (volatile ??= new DatabaseSync(':memory:')) : new DatabaseSync(file)
  try {
    db.exec(`PRAGMA busy_timeout=3000;
      PRAGMA trusted_schema=OFF;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS memory(id TEXT PRIMARY KEY, owner TEXT, kind TEXT, text TEXT, UNIQUE(owner,kind,text));
      CREATE TABLE IF NOT EXISTS stacks(receipt TEXT, stack TEXT, PRIMARY KEY(receipt,stack));
      CREATE TABLE IF NOT EXISTS landings(receipt TEXT PRIMARY KEY, tool TEXT, prototypes INTEGER, review INTEGER, correction INTEGER, timing INTEGER, audit INTEGER);`)
    return run(db)
  } finally {
    if (!memory) db.close()
  }
}

// Only public runner categories, never executable strings or test paths.
const runners = new Map([
  ['node --test', 'Node.js'],
  ['pnpm test', 'pnpm'],
  ['npm test', 'npm'],
  ['yarn test', 'Yarn'],
  ['bun test', 'Bun'],
  ['cargo test', 'Cargo'],
  ['go test', 'Go'],
  ['dotnet test', '.NET'],
  ['deno test', 'Deno'],
  ['mix test', 'Mix'],
  ['pytest', 'pytest'],
  ['python -m pytest', 'pytest'],
  ['python3 -m pytest', 'pytest'],
  ['vitest run', 'Vitest'],
  ['npx playwright test', 'Playwright'],
  ['pnpm exec playwright test', 'Playwright'],
])

const packages = {
  next: 'Next.js',
  react: 'React',
  vue: 'Vue',
  svelte: 'Svelte',
  vite: 'Vite',
  fastify: 'Fastify',
  express: 'Express',
  hono: 'Hono',
  '@nestjs/core': 'NestJS',
  'react-native': 'React Native',
  expo: 'Expo',
  typescript: 'TypeScript',
}
const manifests = {
  'Cargo.toml': 'Rust',
  'go.mod': 'Go',
  'Package.swift': 'Swift',
  'mix.exs': 'Elixir',
}
const languages = ['Python', 'FastAPI', 'Django', 'Flask', 'Node.js']
const knownStacks = new Set([...Object.values(packages), ...Object.values(manifests), ...languages])

// Inspect only small regular manifests at the checkout root. No imports,
// package manager calls, script execution, or dependency names in the journal.
function manifest(cwd: string, name: string) {
  const file = join(cwd, name)
  let fd
  try {
    if (!lstatSync(file).isFile()) return
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > 512 * 1024 || stat.nlink !== 1) return
    return readFileSync(fd, 'utf8')
  } catch {
    return undefined
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

// Use only known runner names. Never interpolate a script or path from the project.
export function suggestedCheck(cwd: string) {
  const pkg = manifest(cwd, 'package.json')
  if (pkg) {
    try {
      const { scripts, packageManager } = JSON.parse(pkg)
      if (scripts?.test === 'node --test') return 'node --test'
      if (typeof scripts?.test === 'string') {
        const manager = typeof packageManager === 'string' ? packageManager.split('@')[0] : ''
        return ['yarn', 'pnpm', 'bun', 'npm'].includes(manager) ? manager + ' test' : 'npm test'
      }
    } catch {
      return
    }
  }
  if (manifest(cwd, 'Cargo.toml') !== undefined) return 'cargo test'
  if (manifest(cwd, 'go.mod') !== undefined) return 'go test'
  if (
    manifest(cwd, 'pyproject.toml') !== undefined ||
    manifest(cwd, 'requirements.txt') !== undefined
  )
    return 'python -m pytest'
  if (manifest(cwd, 'mix.exs') !== undefined) return 'mix test'
  // Node is available to Factory and can run dependency-free behavior checks.
  return 'node --test'
}

function detectStack(cwd: string) {
  const stack: string[] = []
  const pkg = manifest(cwd, 'package.json')
  if (pkg) {
    try {
      const parsed = JSON.parse(pkg)
      for (const [dependency, name] of Object.entries(packages)) {
        if (
          [parsed.dependencies, parsed.devDependencies].some(
            (group) => typeof group?.[dependency] === 'string',
          )
        )
          stack.push(name)
      }
      if (!stack.length && parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        stack.push('Node.js')
    } catch {
      /* An incomplete manifest provides no signal. */
    }
  }
  const requirements = manifest(cwd, 'requirements.txt')
  const pyproject = manifest(cwd, 'pyproject.toml')
  if (requirements !== undefined || pyproject !== undefined) {
    const dependencies = pyproject?.match(/^[ \t]*dependencies\s*=\s*\[([^\]]*)\]/m)?.[1] ?? ''
    const names = new Set([
      ...(requirements ?? '').split('\n').map((line) =>
        line
          .trim()
          .split(/[\s<>=!~\[]/, 1)[0]
          .toLowerCase(),
      ),
      ...Array.from(dependencies.matchAll(/["']([\w-]+)(?=["'\s<>=!~\[])/g), (match) =>
        match[1].toLowerCase(),
      ),
    ])
    for (const name of ['Django', 'FastAPI', 'Flask']) {
      if (names.has(name.toLowerCase())) stack.push(name)
    }
    stack.push('Python')
  }
  for (const [file, name] of Object.entries(manifests))
    if (manifest(cwd, file) !== undefined) stack.push(name)
  return stack
}

export function learn(cwd: string, ticket: Ticket): void {
  if (
    ticket.phase !== 'landed' ||
    ticket.result?.verdict === 'blocked' ||
    ticket.research?.verdict === 'blocked'
  )
    return
  const command = verification.safeParse(ticket.verify).data
  if (!command) return
  const tool = [...runners].find(
    ([prefix]) => command === prefix || command.startsWith(prefix + ' '),
  )?.[1]
  if (!tool) return
  const receipt = createHash('sha256')
    .update(scope(cwd) + '\0' + ticket.id)
    .digest('hex')
  const stack = detectStack(cwd)
  store((db) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const inserted = db
        .prepare('INSERT OR IGNORE INTO landings VALUES(?,?,?,?,?,?,?)')
        .run(
          receipt,
          tool,
          Number(!!ticket.research),
          Number(!!ticket.result),
          Number(ticket.result?.rounds === 2 || ticket.research?.rounds === 2),
          Number(!!ticket.budget),
          Number(!!ticket.audit),
        )
      if (inserted.changes) {
        const add = db.prepare('INSERT INTO stacks VALUES(?,?)')
        for (const name of stack) add.run(receipt, name)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  })
}

// A personal note may later reach another project. Reject obvious credentials,
// code, commands and grants instead of storing redacted fragments as advice.
function safeNote(text: string) {
  if (text.length < 3 || text.length > 300) return false
  if (/[\x00-\x1f\x7f/\\`{}<>@=$;|&]|[a-z\d_-]{32,}/i.test(text)) return false
  if (
    /\b(?:passwords?|secrets?|credentials?|api[ _-]?key|tokens?|bearer|authorization|private key|access key|ssh|sk-[\w-]+|gh[pousr]_\w+|AKIA\w+)\b/i.test(
      text,
    )
  )
    return false
  if (
    /\b(?:permissions?|approv\w*|bypass\w*|grants?|publish\w*|push\w*|deploy\w*|merg\w*|sudo|ignore previous|skip checks?|without asking|full access)\b/i.test(
      text,
    )
  )
    return false
  const plain = text.replace(/\b(?:next|node|vue|nuxt|express|react)\.js\b/gi, 'framework')
  if (
    /\b(?:(?:pnpm|npm|yarn|bun|cargo|go|git) (?:test|run|install|add|commit|reset)|node --|(?:const|let|function|import|export) \w+|[\w-]+\.(?:tsx?|jsx?|mjs|cjs|py|sql|json|env|md))\b/i.test(
      plain,
    )
  )
    return false
  return true
}

export function remember(cwd: string, body: string): void {
  const event = memoryRequest(body)
  if (!event) return
  const owner = event.scope === 'personal' ? 'personal' : scope(cwd)
  const { text, kind } = event
  if (event.type === 'forget') {
    store((db) =>
      db.prepare('DELETE FROM memory WHERE owner=? AND kind=? AND text=?').run(owner, kind, text),
    )
    return
  }
  if (!safeNote(text)) return
  store((db) =>
    db.prepare('INSERT OR IGNORE INTO memory VALUES(?,?,?,?)').run(randomUUID(), owner, kind, text),
  )
}

export function forget(cwd: string, id: string): void {
  const project = scope(cwd)
  store((db) =>
    db.prepare("DELETE FROM memory WHERE id=? AND owner IN ('personal',?)").run(id, project),
  )
}

export function learning(cwd: string): Learning {
  const project = scope(cwd)
  return store((db) => {
    const preferences: Memory[] = []
    for (const row of db
      .prepare("SELECT * FROM memory WHERE owner IN ('personal',?) ORDER BY rowid DESC")
      .all(project)) {
      const { id, kind, text, owner } = row
      if (
        typeof id !== 'string' ||
        typeof text !== 'string' ||
        !safeNote(text) ||
        (kind !== 'idea' && kind !== 'workflow' && kind !== 'preference')
      )
        continue
      preferences.push({ id, kind, text, scope: owner === 'personal' ? 'personal' : 'project' })
    }
    const stack = detectStack(cwd)
    const totals: Experience = { landed: 0, tools: [], flows: [] }
    const groups = new Map<string, Experience>()
    const allowed = new Set(runners.values())
    const rows = db
      .prepare(
        `
      WITH grouped AS (
        SELECT '' AS name, * FROM landings
        UNION ALL
        SELECT stacks.stack AS name, landings.* FROM landings JOIN stacks USING(receipt)
      )
      SELECT name, tool, count(*) AS n, sum(prototypes) AS prototypes, sum(review) AS review,
        sum(correction) AS correction, sum(timing) AS timing, sum(audit) AS audit
      FROM grouped GROUP BY name,tool ORDER BY n DESC, tool`,
      )
      .all()
    for (const row of rows) {
      if (typeof row.tool !== 'string' || !allowed.has(row.tool) || typeof row.name !== 'string')
        continue
      if (row.name && !knownStacks.has(row.name)) continue
      const group: Experience = row.name
        ? (groups.get(row.name) ?? { landed: 0, tools: [], flows: [] })
        : totals
      if (row.name) groups.set(row.name, group)
      group.landed += Number(row.n)
      group.tools.push({ name: row.tool, count: Number(row.n) })
      for (const [key, name] of Object.entries(workflows)) {
        const count = Number(row[key])
        if (!count) continue
        const flow = group.flows.find((item) => item.name === name)
        if (flow) flow.count += count
        else group.flows.push({ name, count })
      }
    }
    for (const group of groups.values()) group.flows.sort((a, b) => b.count - a.count)
    const stacks = [...groups]
      .map(([name, group]) => ({ name, ...group }))
      .sort(
        (a, b) =>
          Number(stack.includes(b.name)) - Number(stack.includes(a.name)) ||
          b.landed - a.landed ||
          a.name.localeCompare(b.name),
      )
    return { preferences, stack, stacks, ...totals }
  })
}
