import { sql } from 'drizzle-orm'
import {
  blob,
  check,
  index,
  integer,
  text,
  sqliteTable,
  primaryKey,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import type { StateChange, Ticket } from '../../shared/contracts.ts'
export const workspace = sqliteTable('state', {
  name: text().primaryKey().$type<StateChange['key']>(),
  body: text({ mode: 'json' }).notNull().$type<StateChange['value']>(),
})
export const jobs = sqliteTable('jobs', {
  id: text().primaryKey(),
  thread: text(),
  access: text({ enum: ['read-only', 'workspace-write'] }).notNull(),
  outcome: text().notNull(),
  started: integer().notNull(),
  owner: text({ mode: 'json' }).$type<
    import('../../shared/approval.ts').JobOwner & { manualHold?: true }
  >(),
})
export const events = sqliteTable(
  'events',
  {
    job: text().notNull(),
    seq: integer().notNull(),
    body: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.job, t.seq] })],
)
export const schedule = sqliteTable('schedule', {
  id: text().primaryKey(),
  due: integer().notNull(),
})
export const queue = sqliteTable('tickets', {
  id: integer().primaryKey({ autoIncrement: true }),
  body: text({ mode: 'json' }).$type<Ticket>().notNull(),
})

import type { Goal } from '../../shared/loops'
export const goals = sqliteTable('goals', {
  id: text().primaryKey(),
  body: text({ mode: 'json' }).$type<Goal>().notNull(),
})

// Discard clears all prompt content. Keep the ID and revision to distinguish
// an acknowledged discard from a delayed initial save after a lost response.
export const goalDrafts = sqliteTable(
  'goal_drafts',
  {
    id: text().primaryKey(),
    project: text().notNull(),
    revision: text().notNull(),
    updated: integer().notNull(),
    input: text({ mode: 'json' }).$type<import('../../shared/loops.ts').GoalInput>(),
  },
  (t) => [index('goal_drafts_project_updated').on(t.project, t.updated)],
)

// History keeps only the receipt. The retry brief lives separately so list
// queries never load selected reply bodies or instructions.
export const repairReceipts = sqliteTable(
  'repair_receipts',
  {
    id: text().primaryKey(),
    project: text().notNull(),
    root: text().notNull(),
    branch: text().notNull(),
    head: text().notNull(),
    digest: text().notNull(),
    title: text().notNull(),
    updated: integer().notNull(),
    phase: text({ enum: ['creating', 'failed', 'created', 'ready'] }).notNull(),
    target: text(),
  },
  (t) => [
    index('repair_history').on(t.project, t.root, t.updated),
    uniqueIndex('repair_active_branch')
      .on(t.project, t.root, t.branch)
      .where(sql`${t.phase} <> 'failed'`),
    check(
      'repair_target',
      sql`(${t.phase} IN ('creating', 'failed') AND ${t.target} IS NULL) OR (${t.phase} IN ('created', 'ready') AND ${t.target} IS NOT NULL)`,
    ),
  ],
)

export const repairPending = sqliteTable('repair_pending', {
  id: text()
    .primaryKey()
    .references(() => repairReceipts.id),
  payload: text({ mode: 'json' }).notNull().$type<import('../../shared/repairs.ts').Preparation>(),
})

// Append-only agent observations. Operator edits live in the friction collection
// so an older renderer snapshot cannot erase a notice filed by a running job.
export const notices = sqliteTable('agent_notices', {
  id: integer().primaryKey({ autoIncrement: true }),
  job: text().notNull(),
  body: text({ mode: 'json' }).$type<import('../../shared/friction').Notice>().notNull(),
})

// A job can reach Codex before the launching window receives its response.
// Keep its session here until the renderer saves the corresponding task and job.
export const admissions = sqliteTable('session_admissions', {
  source: integer().primaryKey(),
  job: text().notNull().unique(),
  body: text({ mode: 'json' })
    .$type<import('../../shared/contracts.ts').LocalState['tasks'][number]>()
    .notNull(),
})

// Keep the binding inside the database so a copied or renamed journal keeps
// its checkout identity. The first git init can claim a plain folder once.
export const checkoutBinding = sqliteTable('checkout_binding', {
  id: integer().primaryKey(),
  directory: text().notNull(),
  repository: text(),
})

// Local delivery attempts retain only the approved identity and target.
// Branch names can be reused after a worktree is removed, attempt IDs cannot.
export const deliveryReceipts = sqliteTable(
  'delivery_receipts',
  {
    attempt: text().primaryKey().notNull(),
    source: text().notNull(),
    goal: text().notNull(),
    revision: text().notNull(),
    head: text().notNull(),
    branch: text().notNull(),
    expected: text().notNull(),
    count: integer().notNull(),
    updated: integer().notNull(),
    phase: text({ enum: ['creating', 'failed', 'created', 'staged', 'incomplete'] }).notNull(),
    target: text(),
  },
  (t) => [
    index('delivery_history').on(t.source, t.goal, t.updated, t.attempt),
    check(
      'delivery_target',
      sql`(${t.phase} IN ('creating', 'failed') AND ${t.target} IS NULL) OR (${t.phase} IN ('created', 'staged', 'incomplete') AND ${t.target} IS NOT NULL)`,
    ),
  ],
)

export const artifacts = sqliteTable(
  'artifacts',
  {
    id: text().primaryKey(),
    job: text()
      .notNull()
      .references(() => jobs.id),
    call: text().notNull(),
    name: text().notNull(),
    caption: text().notNull(),
    bytes: integer().notNull(),
    created: integer().notNull(),
    data: blob({ mode: 'buffer' }).notNull(),
  },
  (t) => [uniqueIndex('artifact_call').on(t.job, t.call)],
)

// The renderer submits workflow events only. Never accept a client-supplied
// candidate, verdict or production journal through the general state endpoint.
export const production = sqliteTable('production', {
  project: text().primaryKey(),
  body: text({ mode: 'json' })
    .notNull()
    .$type<import('../../shared/production/contracts.ts').ProductionState>(),
})

// Board writes are independent from a long-running comparison's progress
// snapshots, so a second window can triage without losing the next update.
export const projectBoards = sqliteTable('project_boards', {
  project: text().primaryKey(),
  body: text({ mode: 'json' }).notNull().$type<import('../board.ts').BoardJournal>(),
})
