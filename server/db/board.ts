import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { eq } from 'drizzle-orm'
import { projectBoards } from './schema.ts'
import type { BoardJournal } from '../board.ts'

export function boardStore(db: NodeSQLiteDatabase) {
  return {
    readBoard(project: string) {
      return db.select().from(projectBoards).where(eq(projectBoards.project, project)).get()?.body
    },
    saveBoard(project: string, body: BoardJournal) {
      db.insert(projectBoards)
        .values({ project, body })
        .onConflictDoUpdate({ target: projectBoards.project, set: { body } })
        .run()
    },
  }
}
