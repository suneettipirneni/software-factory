import { acceptanceChecks } from '../../shared/rechecks.ts'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { and, desc, eq, sql } from 'drizzle-orm'
import { drizzle, type NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { z } from 'zod'
import { task, type LocalState } from '../../shared/contracts.ts'
import { approved } from '../../shared/deliveries.ts'
import { deliveryReceipt, type DeliveryReceipt } from '../../shared/deliveryReceipt.ts'
import { draftInput } from '../../shared/goalDrafts.ts'
import { goalInput, type Goal, type GoalInput } from '../../shared/loops.ts'
import { checkoutOverride } from './checkoutOverride.ts'
import { checkoutOwner, journalIdentity } from './ownership.ts'
import { checkoutBinding, deliveryReceipts, goalDrafts, goals, workspace } from './schema.ts'

type Checkout = { path: string; key: string }
type Journal = {
  draft?: { project: string; input: GoalInput | null }
  goals: Goal[]
  tasks: LocalState['tasks']
  deliveries?: DeliveryReceipt[]
}

function unavailable(): never {
  throw Error('Cannot verify this repair journal. Open the repair checkout and refresh.')
}
function stat(file: string) {
  return lstatSync(file, { bigint: true, throwIfNoEntry: false })
}

// workspaceFile() claims legacy journals on first use. Resolve only existing
// claims here so a status check cannot bind or create anything.
function candidates(target: string, { path, key }: Checkout) {
  const override = checkoutOverride(target, path, key)
  if (override) {
    if (override === ':memory:') unavailable()
    return [resolve(override)]
  }
  const base = join(homedir(), '.software-factory')
  const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 20)
  const legacy = join(base, hash(path) + '.sqlite')
  let owner: string | undefined
  if (stat(legacy)) {
    const claim = legacy + '.identity'
    const info = stat(claim)
    if (!info?.isFile() || info.size !== 20n) unavailable()
    owner = readFileSync(claim, 'utf8')
    if (!/^[0-9a-f]{20}$/.test(owner)) unavailable()
  }
  return [
    ...new Set(
      [key.split(':git:')[0], key].map((k) => {
        const fingerprint = hash(path + '\0' + k)
        return fingerprint === owner ? legacy : join(base, fingerprint + '.sqlite')
      }),
    ),
  ]
}

// SQLite readOnly alone creates WAL/SHM on a cold WAL database. Immutable
// avoids that, but must never be used to silently bypass pending WAL frames.
function fingerprint(file: string) {
  const info = stat(file)
  if (
    !info?.isFile() ||
    info.size === 0n ||
    ['-wal', '-shm', '-journal'].some((suffix) => stat(file + suffix)) ||
    (basename(file) === 'factory.sqlite' && dirname(dirname(file)).endsWith('.backups'))
  )
    unavailable()
  return [journalIdentity(file), info.ctimeNs, info.mtimeNs, info.size].join(':')
}

const role = z.enum(['Lead', 'Builder', 'Tester', 'Reviewer'])
const savedGoal = goalInput
  .extend({
    id: z.string().min(1),
    requestId: z.string(),
    status: z.enum(['running', 'paused', 'stopped', 'review', 'exhausted', 'blocked']),
    cycle: z.number().int(),
    next: role,
    started: z.number(),
    note: z.string(),
    feedback: z.array(z.string()),
    steps: z.array(
      z.object({
        role,
        cycle: z.number().int(),
        id: z.number().int(),
        job: z.string(),
        started: z.number(),
        outcome: z.string().optional(),
        summary: z.string().optional(),
        commands: z.array(z.string()),
        files: z.array(z.string()),
        failed: z.number(),
        prompt: z.string(),
      }),
    ),
  })
  .strip()

// Only the final review can select a delivery revision. Earlier approval
// records can remain in the task collection after another cycle.
function approvedDeliveries(tx: NodeSQLiteDatabase, goal: Goal, tasks: Journal['tasks']) {
  const last = goal.steps.at(-1)
  if (
    !goal.repair ||
    goal.status !== 'review' ||
    goal.next !== 'Reviewer' ||
    goal.proposal ||
    goal.cycle < 1 ||
    (goal.budget !== null && goal.cycle > goal.budget) ||
    last?.role !== 'Reviewer' ||
    last.cycle !== goal.cycle ||
    !last.job.trim() ||
    last.outcome !== 'completed' ||
    last.failed !== 0 ||
    last.verification?.state === 'failed' ||
    last.verification?.state === 'incomplete' ||
    goal.steps.some((step) => step !== last && (step.id === last.id || step.job === last.job))
  )
    return
  // lookup has already rejected partial matches and duplicate task identities.
  const row = tasks.find((item) => item.id === last.id && item.job === last.job)
  if (
    !row?.repairProof ||
    row.goal !== goal.id ||
    row.repo !== goal.repo ||
    row.side ||
    row.report !== undefined ||
    row.replaces !== undefined ||
    row.requires?.length ||
    (row.profileRole !== undefined && row.profileRole !== 'Reviewer') ||
    (row.goalRole !== undefined && row.goalRole !== 'Reviewer') ||
    (row.goalCycle !== undefined && row.goalCycle !== last.cycle) ||
    !approved(row) ||
    !acceptanceChecks(goal).every((text) =>
      row.acceptance?.some((check) => check.text === text && check.done),
    )
  )
    return

  const table = deliveryReceipts
  try {
    if (!tx.get(sql`SELECT 1 FROM sqlite_schema WHERE type='table' AND name='delivery_receipts'`))
      return
    const rows = tx
      .select()
      .from(table)
      .where(
        and(
          eq(table.source, goal.repair.target),
          eq(table.goal, goal.id),
          eq(table.revision, row.repairProof.revision),
          eq(table.head, goal.repair.topic.head),
        ),
      )
      .orderBy(desc(table.updated), desc(table.attempt))
      .limit(51)
      .all()
    if (!rows.length) return
    const attempts = new Set<string>()
    const receipts: DeliveryReceipt[] = []
    for (const { target, ...rest } of rows) {
      const parsed = deliveryReceipt.safeParse(target === null ? rest : { ...rest, target })
      if (
        !parsed.success ||
        attempts.has(rest.attempt.toLowerCase()) ||
        (receipts.length && receipts[receipts.length - 1].updated <= rest.updated)
      )
        return
      attempts.add(rest.attempt.toLowerCase())
      receipts.push(parsed.data)
    }
    return receipts
  } catch {
    // Never show partial evidence or suppress ordinary progress if a legacy
    // or damaged delivery table cannot be read.
    return
  }
}

function lookup(tx: NodeSQLiteDatabase, id: string): Journal {
  const drafts = tx
    .select({ project: goalDrafts.project, input: goalDrafts.input })
    .from(goalDrafts)
    .where(eq(goalDrafts.id, id))
    .limit(2)
    .all()
  const draft = drafts[0]
  if (
    drafts.length > 1 ||
    (draft &&
      (!draft.project ||
        (draft.input !== null &&
          (draft.input.repo !== draft.project || !draftInput.safeParse(draft.input).success))))
  )
    unavailable()
  const matches = tx
    .select()
    .from(goals)
    .where(sql`json_extract(${goals.body}, '$.requestId') = ${id}`)
    .all()
    .map(({ id: key, body }) => {
      if (!savedGoal.safeParse(body).success || body.id !== key || body.requestId !== id)
        unavailable()
      return body
    })
  const tasks: Journal['tasks'] = []
  if (matches.length) {
    const rows = tx
      .select({ type: sql<string>`json_type(${workspace.body})` })
      .from(workspace)
      .where(eq(workspace.name, 'tasks'))
      .limit(2)
      .all()
    if (rows.length > 1 || (rows.length && rows[0].type !== 'array')) unavailable()
    const reviewers = matches.flatMap((goal) => {
      const step = goal.steps.at(-1)
      return step?.role === 'Reviewer' ? [{ goal: goal.id, id: step.id, job: step.job }] : []
    })
    // A damaged task can lose its goal reference while retaining one
    // half of the final reviewer's identity. Never interpret that as no decision.
    const goalIds = JSON.stringify(matches.map((g) => g.id))
    const reviewerIds = JSON.stringify(reviewers.map((r) => r.id))
    const jobs = JSON.stringify(reviewers.map((r) => r.job))
    const results = tx.all<{ body: string }>(sql`
          SELECT entry.value AS body FROM ${workspace}, json_each(${workspace.body}) AS entry
          WHERE ${workspace.name} = 'tasks' AND (
            json_extract(entry.value,'$.goal') IN (SELECT value FROM json_each(${goalIds}))
            OR json_extract(entry.value,'$.id') IN (SELECT value FROM json_each(${reviewerIds}))
            OR json_extract(entry.value,'$.job') IN (SELECT value FROM json_each(${jobs}))
          )
        `)
    const seen = new Set<string>()
    for (const row of results) {
      const item = task.parse(JSON.parse(row.body))
      for (const reviewer of reviewers) {
        if (item.id !== reviewer.id && item.job !== reviewer.job) continue
        if (
          item.goal !== reviewer.goal ||
          item.id !== reviewer.id ||
          item.job !== reviewer.job ||
          seen.has(reviewer.goal)
        )
          unavailable()
        seen.add(reviewer.goal)
      }
      tasks.push(item)
    }
  }
  const journal: Journal = { ...(draft ? { draft } : {}), goals: matches, tasks }
  if (!draft && matches.length === 1) {
    const deliveries = approvedDeliveries(tx, matches[0], tasks)
    if (deliveries) journal.deliveries = deliveries
  }
  return journal
}

export function readRepairRows(db: NodeSQLiteDatabase, id: string): Journal {
  return db.transaction((tx) => lookup(tx, id))
}

function inspect(file: string, checkout: Checkout, id: string): Journal | undefined {
  const client = new DatabaseSync(pathToFileURL(file).href + '?mode=ro&immutable=1', {
    readOnly: true,
  })
  try {
    client.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY')
    const db = drizzle({ client })
    return db.transaction((tx) => {
      const bindings = tx.select().from(checkoutBinding).limit(2).all()
      const saved = bindings[0]
      const owner = checkoutOwner(checkout.path, checkout.key)
      if (
        bindings.length !== 1 ||
        saved.id !== 1 ||
        !/^[0-9a-f]{64}$/.test(saved.directory) ||
        (saved.repository !== null && !/^[0-9a-f]{64}$/.test(saved.repository))
      )
        unavailable()
      // A directory-only owner would be upgraded by checkoutStore. A reader
      // must not claim it or skip past it to an unrelated fallback.
      if (saved.directory === owner.directory && !saved.repository && owner.repository)
        unavailable()
      if (saved.directory !== owner.directory || saved.repository !== owner.repository)
        return undefined
      return lookup(tx, id)
    })
  } finally {
    client.close()
  }
}

export function readRepairJournal(target: string, checkout: Checkout, id: string): Journal {
  try {
    const files = candidates(target, checkout)
    const stamps = files.map((file) => (stat(file) ? fingerprint(file) : undefined))
    // checkoutStore only falls back after an explicit primary owner mismatch.
    if (!stamps[0]) unavailable()
    const matches: Journal[] = []
    for (const [i, file] of files.entries()) {
      if (!stamps[i]) continue
      const journal = inspect(file, checkout, id)
      if (journal) matches.push(journal)
    }
    const current = candidates(target, checkout)
    if (
      matches.length !== 1 ||
      current.length !== files.length ||
      files.some(
        (file, i) =>
          file !== current[i] || (stat(file) ? fingerprint(file) : undefined) !== stamps[i],
      )
    )
      unavailable()
    return matches[0]
  } catch {
    return unavailable()
  }
}
