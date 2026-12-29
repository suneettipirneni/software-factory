import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { and, asc, count, desc, eq, isNotNull, sql } from 'drizzle-orm'
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite'
import { draftRequest, type GoalDraft } from '../../shared/goalDrafts.ts'
import { assertGoalSource } from '../../shared/goalSource.ts'
import { goalInput, type Goal, type GoalInput } from '../../shared/loops.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import { goalDrafts as drafts, goals } from './schema.ts'

const limit = 30
const launchInput = goalInput.strip()
const visible = (project: string) => and(eq(drafts.project, project), isNotNull(drafts.input))
const conflict = 'This draft changed or is no longer available. Refresh drafts before continuing.'
type DraftState =
  | { phase: 'new' | 'consumed' }
  | { phase: 'discarded'; revision: string }
  | { phase: 'saved'; revision: string; input: GoalInput }

// SQLite stores JSON, omitting undefined optional keys. Ignore object key
// ordering, but retain the exact text and order of checks, steps and messages.
function sameInput(saved: GoalInput, incoming: GoalInput) {
  return isDeepStrictEqual(saved, JSON.parse(JSON.stringify(incoming)))
}

export function draftStore(db: NodeSQLiteDatabase, posts: () => TeamPost[]) {
  function state(project: string, id: string): DraftState {
    const row = db.select().from(drafts).where(eq(drafts.id, id)).get()
    if (row) {
      if (row.project !== project) throw Error(conflict)
      return row.input === null
        ? { phase: 'discarded', revision: row.revision }
        : { phase: 'saved', revision: row.revision, input: row.input }
    }
    // Also recognizes launches from before the draft migration.
    const launched = db
      .select({ id: goals.id })
      .from(goals)
      .where(sql`json_extract(${goals.body}, '$.requestId') = ${id}`)
      .get()
    return { phase: launched ? 'consumed' : 'new' }
  }

  function list(project: string): GoalDraft[] {
    return db
      .select()
      .from(drafts)
      .where(visible(project))
      .orderBy(desc(drafts.updated), asc(drafts.id))
      .limit(limit)
      .all()
      .map(({ id, revision, updated, input }) => ({ id, revision, updated, input: input! }))
  }

  function apply(project: string, raw: unknown, origin: 'editor' | 'repair'): GoalDraft[] {
    const request = draftRequest.parse(raw)
    if (request.action === 'list') return list(project)
    const { id, revision } = request
    // Acquire the writer reservation before reading the revision or counting
    // slots, so admission and mutation observe the same checkout snapshot.
    return db.transaction(
      () => {
        const current = state(project, id)
        if (request.action === 'discard') {
          if (current.phase === 'discarded' && current.revision === revision) return list(project)
          if (current.phase !== 'saved' || current.revision !== revision) throw Error(conflict)
          db.update(drafts).set({ input: null }).where(eq(drafts.id, id)).run()
          return list(project)
        }

        const { input } = request
        if (
          input.repo !== project ||
          (input.pipeline?.repo !== undefined && input.pipeline.repo !== project)
        )
          throw Error('Open the matching project to save this draft.')
        if (current.phase === 'saved' && !isDeepStrictEqual(current.input.repair, input.repair))
          throw Error('The original repair context must stay with this draft.')
        if (current.phase === 'new' && input.repair && origin !== 'repair')
          throw Error('Create this repair from its Team thread.')
        if (current.phase === 'saved' && sameInput(current.input, input)) return list(project)
        if (current.phase === 'new') {
          if (revision !== undefined) throw Error(conflict)
          if (db.select({ n: count() }).from(drafts).where(visible(project)).get()!.n >= limit)
            throw Error('Discard a draft before saving more than 30 drafts.')
        } else if (current.phase !== 'saved' || current.revision !== revision) {
          throw Error(conflict)
        }
        if (input.source) assertGoalSource(input.source, project, posts())
        const values = { revision: randomUUID(), updated: Date.now(), input }
        if (current.phase === 'new')
          db.insert(drafts)
            .values({ id, project, ...values })
            .run()
        else db.update(drafts).set(values).where(eq(drafts.id, id)).run()
        return list(project)
      },
      { behavior: 'immediate' },
    )
  }

  function goalDrafts(
    project: string,
    raw: unknown,
    origin: 'editor' | 'repair' = 'editor',
  ): GoalDraft[] {
    try {
      return apply(project, raw, origin)
    } catch (error) {
      // Drizzle failures include the bound prompt text. Never send it back
      // through an error message or toast.
      if (error instanceof Error && ('cause' in error || 'code' in error))
        throw Error('Draft storage unavailable. Check local storage and retry.', { cause: error })
      throw error
    }
  }

  function assertGoalDraft(project: string, id: string, revision: string, input: GoalInput) {
    const current = state(project, id)
    if (
      current.phase !== 'saved' ||
      current.revision !== revision ||
      !sameInput(current.input, input)
    )
      throw Error(conflict)
  }

  function assertNoGoalDraft(project: string, id: string) {
    if (state(project, id).phase !== 'new') throw Error(conflict)
  }

  function repairDraft(id: string) {
    return db
      .select({ project: drafts.project, input: drafts.input })
      .from(drafts)
      .where(eq(drafts.id, id))
      .get()
  }
  return { goalDrafts, assertGoalDraft, assertNoGoalDraft, repairDraft }
}

// Only call inside the launch transaction. A mismatch must roll back both
// the draft deletion and the receipt, including on direct storage calls.
export function consumeGoalDraft(db: NodeSQLiteDatabase, goal: Goal) {
  if (!goal.requestId) return
  const row = db.delete(drafts).where(eq(drafts.id, goal.requestId)).returning().get()
  if (
    row &&
    (row.project !== goal.repo || !row.input || !sameInput(row.input, launchInput.parse(goal)))
  )
    throw Error(conflict)
}
