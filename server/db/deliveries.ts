import { and, desc, eq } from 'drizzle-orm'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import {
  deliveryAdvance,
  deliveryIdentity,
  deliveryReceipt,
  type DeliveryAdvance,
  type DeliveryIdentity,
  type DeliveryReceipt,
} from '../../shared/deliveryReceipt.ts'
import { deliveryReceipts as receipts } from './schema.ts'

const previous = {
  failed: 'creating',
  created: 'creating',
  staged: 'created',
  incomplete: 'created',
} as const satisfies Record<DeliveryAdvance['phase'], DeliveryReceipt['phase']>
const conflict = 'Delivery attempt changed or is unavailable. Refresh delivery history.'
const attemptId = deliveryIdentity.shape.attempt.toLowerCase()

function decode(row: typeof receipts.$inferSelect): DeliveryReceipt {
  const { target, ...rest } = row
  return deliveryReceipt.parse(target === null ? rest : row)
}

function scope(source: string, goal: string) {
  return and(eq(receipts.source, source), eq(receipts.goal, goal))
}

// The immediate transaction serializes timestamp allocation with the write.
// A clock rollback or a same-millisecond update cannot reorder this history.
function nextTime(db: NodeSQLiteDatabase, { source, goal }: DeliveryIdentity) {
  const last = db
    .select({ updated: receipts.updated })
    .from(receipts)
    .where(scope(source, goal))
    .orderBy(desc(receipts.updated))
    .limit(1)
    .get()
  return Math.max(Date.now(), (last?.updated ?? -1) + 1)
}

export function deliveryStore(db: NodeSQLiteDatabase) {
  function delivery(attempt: string): DeliveryReceipt | undefined {
    const row = db
      .select()
      .from(receipts)
      .where(eq(receipts.attempt, attemptId.parse(attempt)))
      .get()
    return row && decode(row)
  }

  function deliveries(source: string, goal: string): DeliveryReceipt[] {
    return db
      .select()
      .from(receipts)
      .where(
        scope(deliveryIdentity.shape.source.parse(source), deliveryIdentity.shape.goal.parse(goal)),
      )
      .orderBy(desc(receipts.updated), desc(receipts.attempt))
      .limit(50)
      .all()
      .map(decode)
  }

  function reserveDelivery(input: DeliveryIdentity): DeliveryReceipt {
    const identity = deliveryIdentity.parse(input)
    identity.attempt = attemptId.parse(identity.attempt)
    return db.transaction(
      (tx) => {
        const row = tx
          .insert(receipts)
          .values({ ...identity, phase: 'creating', updated: nextTime(tx, identity) })
          .onConflictDoNothing()
          .returning()
          .get()
        if (!row) throw Error('Delivery attempt already reserved. Refresh delivery history.')
        return decode(row)
      },
      { behavior: 'immediate' },
    )
  }

  function advanceDelivery(attempt: string, event: DeliveryAdvance): DeliveryReceipt {
    const next = deliveryAdvance.parse(event)
    const from = previous[next.phase]
    return db.transaction(
      (tx) => {
        const current = delivery(attempt)
        if (!current || current.phase !== from) throw Error(conflict)
        const row = tx
          .update(receipts)
          .set({ ...next, updated: nextTime(tx, current) })
          .where(and(eq(receipts.attempt, current.attempt), eq(receipts.phase, from)))
          .returning()
          .get()
        if (!row) throw Error(conflict)
        return decode(row)
      },
      { behavior: 'immediate' },
    )
  }

  return { reserveDelivery, advanceDelivery, delivery, deliveries }
}
