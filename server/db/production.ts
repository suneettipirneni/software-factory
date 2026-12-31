import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { eq, sql } from 'drizzle-orm'
import type { ProductionState, Skills } from '../../shared/production/contracts.ts'
import { production } from './schema.ts'

export function productionStore(db: NodeSQLiteDatabase) {
  return {
    decisions(project: string) {
      // Legacy goals only need a small immutable snapshot, never candidate patches.
      const row = db
        .select({ skills: sql<string>`json_extract(${production.body}, '$.skills')` })
        .from(production)
        .where(eq(production.project, project))
        .get()
      return row ? (JSON.parse(row.skills) as Skills) : undefined
    },
    readProduction(project: string) {
      return db.select().from(production).where(eq(production.project, project)).get()?.body
    },
    saveProduction(project: string, body: ProductionState) {
      try {
        db.insert(production)
          .values({ project, body })
          .onConflictDoUpdate({ target: production.project, set: { body } })
          .run()
      } catch {
        throw Error('Could not save the production journal. Check available disk space and retry.')
      }
    },
  }
}
