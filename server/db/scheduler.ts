import { scheduleState } from '../../shared/libraryScope.ts'
import { identity } from '../../shared/pipelines.ts'
import { eq, lt } from 'drizzle-orm'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { workspace, queue, schedule } from './schema.ts'
import { recordItem } from '../../shared/contracts.ts'
import { afterDelivery, occurrence } from '../../shared/schedule.ts'
import { randomUUID } from 'node:crypto'
export function tick(db: NodeSQLiteDatabase, now: number) {
  const row = db.select().from(workspace).where(eq(workspace.name, 'library')).get()
  if (!row) return
  const calendar = recordItem.array().parse(row.body)
  const due = calendar.filter(
    (r) => r.kind === 'Automations' && r.enabled && r.next && r.next <= now,
  )
  if (!due.length) return
  db.transaction((tx) => {
    for (const job of due) {
      const status = scheduleState(calendar, job, now)
      if (status.state !== 'ready' || !job.next || !job.repo) continue
      const { agent, book } = status
      const accepted = tx
        .insert(schedule)
        .values({ id: job.id, due: job.next })
        .onConflictDoUpdate({
          target: schedule.id,
          set: { due: job.next },
          setWhere: lt(schedule.due, job.next),
        })
        .run()
      if (accepted.changes)
        tx.insert(queue)
          .values({
            body: {
              automation: occurrence(job, now),
              dispatchId: randomUUID(),
              title: job.name,
              repo: job.repo,
              ...(agent ? identity(agent) : { profile: book.profile || 'Builder' }),
              playbook: book.id,
              prompt: book.body,
              createdAt: now,
            },
          })
          .run()
      Object.assign(job, afterDelivery(job, now))
    }
    tx.update(workspace).set({ body: calendar }).where(eq(workspace.name, 'library')).run()
  })
}
