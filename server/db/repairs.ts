import { and, desc, eq, lt, or } from 'drizzle-orm'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import {
  repairAdvance,
  previousPhase,
  repairCursor as pageCursor,
  repairIdentity,
  repairReceipt,
  type RepairAdvance,
  type RepairIdentity,
  type RepairReceipt,
} from '../../shared/repairReceipt.ts'
import { branchTopicId } from '../../shared/branchTopic.ts'
import { prepareRepair, type Preparation } from '../../shared/repairs.ts'
import { revisionOf } from '../revisions.ts'
import { repairPending, repairReceipts as receipts } from './schema.ts'

const conflict = 'Repair receipt changed or is unavailable. Refresh the thread before continuing.'
const pageSize = 12

function verifiedBrief(identity: RepairIdentity, raw: unknown): Preparation {
  const parsed = prepareRepair.safeParse(raw)
  if (!parsed.success) throw Error(conflict)
  const brief = parsed.data
  if (
    brief.id !== identity.id ||
    brief.root !== identity.root ||
    branchTopicId(identity.project, brief.topic) !== identity.root ||
    brief.topic.head !== identity.head ||
    brief.title !== identity.title ||
    brief.branch !== identity.branch ||
    revisionOf(brief) !== identity.digest
  )
    throw Error(conflict)
  return brief
}

function decode(row: typeof receipts.$inferSelect): RepairReceipt {
  const { target, ...rest } = row
  return repairReceipt.parse(target === null ? rest : row)
}

function scope(project: string, root: string) {
  return and(eq(receipts.project, project), eq(receipts.root, root))
}

// Within a writer transaction, keep order stable even for same-ms events or
// a clock adjustment. Only this thread's receipts influence its timestamps.
function nextTime(db: NodeSQLiteDatabase, { project, root }: RepairIdentity) {
  const latest = db
    .select({ updated: receipts.updated })
    .from(receipts)
    .where(scope(project, root))
    .orderBy(desc(receipts.updated))
    .limit(1)
    .get()
  return Math.max(Date.now(), (latest?.updated ?? -1) + 1)
}

export function repairStore(db: NodeSQLiteDatabase) {
  function repairPage(
    project: string,
    before?: { updated: number; id: string },
  ): { rows: RepairReceipt[]; more: boolean } {
    const scope = repairIdentity.shape.project.parse(project)
    const cursor = pageCursor.optional().parse(before)
    // Compare the original sort keys even if the boundary receipt has since
    // advanced to a newer phase. A refresh picks up newer receipts.
    const older =
      cursor &&
      or(
        lt(receipts.updated, cursor.updated),
        and(eq(receipts.updated, cursor.updated), lt(receipts.id, cursor.id)),
      )
    const page = db
      .select()
      .from(receipts)
      .where(and(eq(receipts.project, scope), older))
      .orderBy(desc(receipts.updated), desc(receipts.id))
      .limit(pageSize + 1)
      .all()
    return { rows: page.slice(0, pageSize).map(decode), more: page.length > pageSize }
  }

  function repairs(project: string, root: string): RepairReceipt[] {
    return db
      .select()
      .from(receipts)
      .where(scope(project, root))
      .orderBy(desc(receipts.updated), desc(receipts.id))
      .all()
      .map(decode)
  }

  function repair(id: string): RepairReceipt | undefined {
    const row = db
      .select()
      .from(receipts)
      .where(eq(receipts.id, repairIdentity.shape.id.parse(id)))
      .get()
    return row && decode(row)
  }

  function pendingRepair(id: string): Preparation | undefined {
    const key = repairIdentity.shape.id.parse(id)
    try {
      // Read the phase and payload in the same snapshot. A reservation alone
      // cannot authorize retry, even if creation was interrupted by a crash.
      const row = db
        .select({ receipt: receipts, payload: repairPending.payload })
        .from(receipts)
        .innerJoin(repairPending, eq(repairPending.id, receipts.id))
        .where(and(eq(receipts.id, key), eq(receipts.phase, 'created')))
        .get()
      return row && verifiedBrief(decode(row.receipt), row.payload)
    } catch {
      // Malformed stored JSON can include private text in parser errors.
      throw Error(conflict)
    }
  }

  function reserveRepair(input: RepairIdentity, pending?: Preparation): RepairReceipt {
    const identity = repairIdentity.parse(input)
    const payload = pending === undefined ? undefined : verifiedBrief(identity, pending)
    return db.transaction(
      (tx) => {
        // The primary key never becomes reusable. Only a failed attempt
        // releases the separate (project, root, branch) reservation.
        const row = tx
          .insert(receipts)
          .values({ ...identity, updated: nextTime(tx, identity), phase: 'creating' })
          .onConflictDoNothing()
          .returning()
          .get()
        if (!row)
          throw Error('This repair request or branch is already reserved. Refresh the thread.')
        if (payload) {
          try {
            const saved = tx
              .insert(repairPending)
              .values({ id: identity.id, payload })
              .returning({ id: repairPending.id })
              .get()
            if (!saved) throw Error(conflict)
          } catch {
            // Drizzle query errors include the complete bound brief.
            throw Error('Cannot save the pending repair brief. Check local storage and retry.')
          }
        }
        return decode(row)
      },
      { behavior: 'immediate' },
    )
  }

  function advanceRepair(
    id: string,
    from: 'creating' | 'created',
    to: RepairAdvance,
  ): RepairReceipt {
    const event = repairAdvance.parse(to)
    if (previousPhase[event.phase] !== from) throw Error(conflict)
    return db.transaction(
      (tx) => {
        const current = repair(id)
        if (!current || current.phase !== from) throw Error(conflict)
        const row = tx
          .update(receipts)
          .set({ ...event, updated: nextTime(tx, current) })
          .where(and(eq(receipts.id, current.id), eq(receipts.phase, from)))
          .returning()
          .get()
        if (!row) throw Error(conflict)
        if (event.phase === 'ready' || event.phase === 'failed') {
          const match = eq(repairPending.id, current.id)
          tx.delete(repairPending).where(match).run()
          // Old receipts legitimately have no brief. Reject a skipped deletion
          // if private content would survive the terminal transition.
          if (tx.select({ id: repairPending.id }).from(repairPending).where(match).get())
            throw Error(conflict)
        }
        return decode(row)
      },
      { behavior: 'immediate' },
    )
  }

  return { repairPage, repairs, repair, reserveRepair, advanceRepair, pendingRepair }
}
