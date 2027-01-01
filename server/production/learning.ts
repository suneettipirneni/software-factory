import {
  prepareLessons,
  readLessons,
  recordLesson,
  retireLesson,
  reviseLesson,
  type Evidence,
} from './lessons.ts'
import type { LessonDraft } from '../../shared/production/lessons.ts'
import { prepareSkills, readSkills, writeSkills } from './training.ts'
import type { TrainingChange } from '../../shared/production/training.ts'
import {
  safeNote,
  memoryIntent,
  resolveMemory,
  type MemoryDecision,
} from '../../shared/production/memoryConversation.ts'
import { prepareToolkits, recordToolkitUsage, readToolkits, writeToolkit } from './toolkits.ts'
import type { ToolkitChange } from '../../shared/production/toolkits.ts'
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
import {
  verification,
  type Ticket,
  type ProductionAction,
} from '../../shared/production/contracts.ts'
import {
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
    prepareLessons(db)
    prepareToolkits(db)
    prepareSkills(db)
    return run(db)
  } finally {
    if (!memory) db.close()
  }
}

// A first commit changes the checkout identity, but belongs to the same project.
export function moveProjectKnowledge(cwd: string, previous: string, next: string) {
  if (!next.startsWith(previous + ':git:') || identity(cwd) !== next)
    throw Error('Project changed during Git setup.')
  const from = checkoutId(cwd, previous)
  const to = checkoutId(cwd, next)
  store((db) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const table of ['memory', 'agent_skills', 'toolkits', 'lessons'])
        db.prepare('UPDATE ' + table + ' SET owner=? WHERE owner=?').run(to, from)
      db.prepare('UPDATE lesson_evidence SET project=? WHERE project=?').run(to, from)
      db.prepare('UPDATE toolkit_usage SET project=? WHERE project=?').run(to, from)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  })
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
export function manifest(cwd: string, name: string) {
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

export function detectStack(cwd: string) {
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
          Number(
            (ticket.result?.rounds ?? 0) > 1 ||
              (ticket.research?.rounds ?? 0) > 1 ||
              !!ticket.attempts?.length,
          ),
          Number(!!ticket.budget),
          Number(!!ticket.audit),
        )
      if (inserted.changes) {
        const add = db.prepare('INSERT INTO stacks VALUES(?,?)')
        for (const name of stack) add.run(receipt, name)
        recordToolkitUsage(db, scope(cwd), receipt, ticket)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  })
}

export function prepareMemory(cwd: string, body: string, target?: string) {
  const intent = memoryIntent(body)
  if (!intent) return
  return resolveMemory(intent, intent.type === 'remember' ? [] : learning(cwd).preferences, target)
}

export function applyMemory(cwd: string, decision: MemoryDecision) {
  if (decision.phase === 'list' || decision.phase === 'choose' || decision.phase === 'rejected')
    return false
  const project = scope(cwd)
  const owner = (scope: Memory['scope']) => (scope === 'personal' ? 'personal' : project)
  return store((db) => {
    if (decision.phase === 'save') {
      const { scope, kind, text } = decision.note
      db.prepare('INSERT OR IGNORE INTO memory VALUES(?,?,?,?)').run(
        randomUUID(),
        owner(scope),
        kind,
        text,
      )
      return true
    }
    const { id, scope, kind, text } = decision.original
    const previous = [id, owner(scope), kind, text]
    const result =
      decision.phase === 'forget'
        ? db
            .prepare('DELETE FROM memory WHERE id=? AND owner=? AND kind=? AND text=?')
            .run(...previous)
        : db
            .prepare(
              'UPDATE OR IGNORE memory SET id=?,owner=?,text=? WHERE id=? AND owner=? AND kind=? AND text=?',
            )
            .run(randomUUID(), owner(decision.note.scope), decision.note.text, ...previous)
    if (!result.changes)
      throw Error('This memory changed or already exists. Check your saved notes again.')
    return true
  })
}

export function remember(cwd: string, body: string) {
  const decision = prepareMemory(cwd, body)
  if (decision) applyMemory(cwd, decision)
}

export function correctFeedback(
  cwd: string,
  action: Extract<ProductionAction, { type: 'correctFeedback' }>,
) {
  if (!safeNote(action.text))
    throw Error('Use short feedback without private details or permissions.')
  const project = scope(cwd)
  const owner = action.scope === 'personal' ? 'personal' : project
  // Retire the old ID so stale edits and removals cannot change a newer entry.
  store((db) => {
    const updated = db
      .prepare(
        "UPDATE OR IGNORE memory SET rowid=(SELECT max(rowid)+1 FROM memory),id=?,owner=?,text=? WHERE id=? AND owner IN ('personal',?) AND kind='feedback' AND text=?",
      )
      .run(randomUUID(), owner, action.text, action.id, project, action.previous)
    if (!updated.changes)
      throw Error('Feedback already exists or has changed. Refresh Team memory.')
  })
}

export function forget(cwd: string, id: string): void {
  const project = scope(cwd)
  store((db) => {
    db.prepare("DELETE FROM memory WHERE id=? AND owner IN ('personal',?)").run(id, project)
  })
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
        (kind !== 'idea' && kind !== 'workflow' && kind !== 'preference' && kind !== 'feedback')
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
    return {
      preferences,
      ...readLessons(db, project),
      stack,
      stacks,
      ...totals,
      skills: readSkills(db, project),
      toolkits: readToolkits(db, project),
    }
  })
}

export function changeToolkit(cwd: string, action: ToolkitChange) {
  const project = scope(cwd)
  store((db) => writeToolkit(db, project, action))
}

// Pin the matching entry before delivery. A late acceptance can only update
// this exact note. Memory is ancillary and must never reject a work receipt.
export type MemoryReceipt = { status: 'listed' | 'unconfirmed' | 'updated'; message: string }
export function steeringMemory(
  cwd: string,
  body: string,
  check: () => void,
): undefined | (() => MemoryReceipt) {
  const failure = {
    status: 'unconfirmed' as const,
    message: 'Check Team memory before retrying the note.',
  }
  try {
    const decision = prepareMemory(cwd, body)
    if (!decision) return
    return () => {
      try {
        check()
        switch (decision.phase) {
          case 'rejected':
            return { ...failure, message: decision.reason }
          case 'choose':
            return { ...failure, message: 'Which saved note? Choose the exact entry in Team.' }
          case 'list':
            return {
              status: 'listed' as const,
              message: decision.notes.length
                ? decision.notes.length +
                  ' saved ' +
                  (decision.notes.length === 1 ? 'note' : 'notes') +
                  ' · Review in Team memory.'
                : 'No matching notes on this device.',
            }
          default:
            applyMemory(cwd, decision)
            return {
              status: 'updated' as const,
              message:
                decision.phase === 'forget'
                  ? 'Memory removed.'
                  : decision.note.scope === 'project'
                    ? 'Memory updated in this project.'
                    : 'Memory updated across projects.',
            }
        }
      } catch {
        return failure
      }
    }
  } catch {
    return () => failure
  }
}

export function changeSkills(cwd: string, action: TrainingChange, source: 'agent' | 'user') {
  const project = scope(cwd)
  store((db) => writeSkills(db, project, action, source))
}
export function skillsFor(cwd: string, agent: string) {
  const project = scope(cwd)
  return store((db) => readSkills(db, project).filter((s) => s.agent === agent))
}

export function saveLesson(cwd: string, evidence: Evidence, draft: LessonDraft) {
  const project = scope(cwd)
  store((db) => recordLesson(db, project, evidence, draft))
}
export function correctLesson(
  cwd: string,
  action: Extract<ProductionAction, { type: 'correctLesson' }>,
) {
  const project = scope(cwd)
  store((db) =>
    reviseLesson(db, project, action.id, action.revision, action.previous, action.check),
  )
}

export function forgetLesson(cwd: string, id: string, revision: number) {
  const project = scope(cwd)
  store((db) => retireLesson(db, project, id, revision))
}
