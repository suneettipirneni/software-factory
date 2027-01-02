import { channelDirectory } from './codex/channelDirectory.ts'
import { boardStore } from './db/board.ts'
import { productionStore } from './db/production.ts'
import { canRecheck } from '../shared/automaticReview.ts'
import { automaticDelivery } from './db/automaticDelivery.ts'
import { artifactStore } from './db/artifacts.ts'
import { isDeepStrictEqual } from 'node:util'
import { reviewRevision } from '../shared/reviewRevision.ts'
import { readRepairRows } from './db/repairReader.ts'
import { assertReferenceSelection } from './db/referenceGate.ts'
import { admittedOwner, assertResume, guardAssociations, reservedOwner } from './db/jobOwnership.ts'
import type { JobOwner } from '../shared/approval.ts'
import { assertDelegation } from '../shared/delegation.ts'
import { bindCheckout } from './db/ownership.ts'
import { consumeGoalDraft, draftStore } from './db/goalDrafts.ts'
import { deliveryStore } from './db/deliveries.ts'
import { repairStore } from './db/repairs.ts'
import {
  admissionRow,
  includeAdmissions,
  reconcileAdmissions,
  type Admission,
} from './db/admissions.ts'
import { revisionsOf, revisionOf } from './revisions.ts'
import { validateDeliveries, assertReady } from '../shared/deliveries.ts'
import { schedulePageSize, type LocalState } from '../shared/contracts.ts'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'
import { eq, desc, gt, inArray, sql } from 'drizzle-orm'
import { events, jobs, workspace, queue, goals, notices, admissions } from './db/schema.ts'
import { tick } from './db/scheduler.ts'
import type { StateChange } from '../shared/contracts.ts'
import type { Goal } from '../shared/loops.ts'
import type { Access } from './harness.ts'

// Keep ownership on a separate SQLite connection so a second app cannot
// mark live jobs interrupted. SQLite releases the lock on process exit.
function acquireOwner(file: string) {
  if (file === ':memory:') return
  const owner = new DatabaseSync(file + '.owner')
  try {
    owner.exec('BEGIN EXCLUSIVE')
    return owner
  } catch (error) {
    owner.close()
    if (error instanceof Error && error.message.includes('locked'))
      throw Error('This workspace is open in another Factory service. Close it before switching.')
    throw error
  }
}

export function openStore(
  cwd: string,
  file = process.env.FACTORY_DB ||
    join(
      homedir(),
      '.software-factory',
      createHash('sha256').update(cwd).digest('hex').slice(0, 20) + '.sqlite',
    ),
  migrationsFolder = join(process.cwd(), 'server/db/migrations'),
  checkoutKey?: string,
) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const client = new DatabaseSync(file)
  const db = drizzle({ client })
  let owner: DatabaseSync | undefined
  try {
    owner = acquireOwner(file)
    client.exec('PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000')
    migrate(db, { migrationsFolder })
    if (checkoutKey) bindCheckout(db, cwd, checkoutKey)
  } catch (error) {
    client.close()
    owner?.close()
    throw error
  }
  const boards = boardStore(db)
  const assignments = productionStore(db)
  const localProject = 'local/' + basename(cwd)
  const channels = channelDirectory(localProject, {
    posts: () => goalPosts(),
    tasks: () => (collection('tasks') as LocalState['tasks'] | undefined) ?? [],
    issues: () => {
      const board = boards.readBoard(localProject)?.board
      return {
        tickets: assignments.readProduction(localProject)?.tickets ?? [],
        board: board && {
          project: localProject,
          links: board.issues.flatMap(({ id, ticket }) => (ticket ? [{ id, ticket }] : [])),
        },
      }
    },
  })
  function receipts() {
    return db
      .select()
      .from(admissions)
      .all()
      .map((row) => row.body)
  }
  function readWorkspace() {
    const data: Partial<LocalState> = Object.fromEntries(
      db
        .select()
        .from(workspace)
        .all()
        .map((row) => [row.name, row.body]),
    )
    // Revisions cover the underlying collections. The temporary launch rows
    // have independent ownership until the matching task save acknowledges them.
    const revisions = revisionsOf(data)
    const pending = receipts()
    if (pending.length) data.tasks = includeAdmissions(data.tasks ?? [], pending)
    return { data, revisions }
  }
  function savedDigest(job: string, session: number) {
    const binding = find(job)?.owner
    return binding?.id === session && binding.kind !== 'goal' ? binding.launchDigest : undefined
  }
  function save({ key: name, value: body }: StateChange, acknowledged?: string[]) {
    if (name === 'tasks') {
      validateDeliveries(body)
      const previous = collection('tasks') as LocalState['tasks'] | undefined
      guardAssociations(previous ?? [], body, (id) => find(id)?.owner)
      if (!acknowledged) {
        const pending = receipts()
        const result = reconcileAdmissions(previous ?? [], body, pending, savedDigest)
        if (result.phase === 'conflict')
          throw Error('Launch evidence changed. Reload the original session.')
        acknowledged = pending
          .filter((r) => r.reviewAutomation === 'approved' && result.accepted.includes(r.job!))
          .map((r) => r.job!)
      }
    }
    db.transaction((tx) => {
      tx.insert(workspace)
        .values({ name, body })
        .onConflictDoUpdate({ target: workspace.name, set: { body } })
        .run()
      if (acknowledged?.length)
        tx.delete(admissions).where(inArray(admissions.job, acknowledged)).run()
    })
    if (name === 'team' || name === 'tasks') channels.invalidate(name)
  }
  function collection(name: StateChange['key']) {
    return db.select().from(workspace).where(eq(workspace.name, name)).get()?.body
  }
  // The owner lock excludes other Factory services. No asynchronous boundary
  // between comparing the current collection and writing the replacement.
  function compareAndSave(change: StateChange, expected: string) {
    const current = collection(change.key)
    const revision = revisionOf(current)
    const next = revisionOf(change.value)
    // A lost acknowledgement may be retried after the write already committed.
    const pending = change.key === 'tasks' ? receipts() : []
    const conflict = () => ({
      phase: 'conflict' as const,
      revision,
      current: pending.length
        ? includeAdmissions((current ?? []) as LocalState['tasks'], pending)
        : current,
    })
    if (revision === next) return { phase: 'saved', revision } as const
    if (revision !== expected) return conflict()
    let acknowledged: string[] = []
    if (change.key === 'tasks') {
      const result = reconcileAdmissions(
        (current ?? []) as LocalState['tasks'],
        change.value,
        pending,
        savedDigest,
      )
      if (result.phase === 'conflict') return conflict()
      acknowledged = result.accepted
    }
    save(change, acknowledged)
    return { phase: 'saved', revision: next } as const
  }
  function tickets(after?: number) {
    return db
      .select()
      .from(queue)
      .where(gt(queue.id, after ?? 0))
      .orderBy(queue.id)
      .limit(after === undefined ? -1 : schedulePageSize)
      .all()
      .map((row) => ({ id: -row.id, ...row.body }))
  }
  function find(id: string) {
    return db.select().from(jobs).where(eq(jobs.id, id)).get()
  }
  function start(id: string, access: Access, input?: Admission) {
    const started = Date.now()
    db.transaction((tx) => {
      if (input)
        assertReferenceSelection(
          input,
          () => (collection('library') as LocalState['library'] | undefined) ?? [],
        )
      let binding: JobOwner | null = null
      if (input?.origin) {
        const source = input.origin.source
        if (tx.select().from(admissions).where(eq(admissions.source, source)).get())
          throw Error('This session is already starting. Reload to follow the pending run.')
        const current = collection('tasks') as LocalState['tasks'] | undefined
        const body = admissionRow(input, current ?? [], id, started)
        // Snapshot the source in the same transaction as the first job. A
        // follow-up continues that job's history even if the thread has changed.
        if (!input.id && body.delegation) assertDelegation(body.delegation, body.repo, goalPosts())
        let browserTool = !input.side && (!input.session?.handoff || !!input.browser)
        if (input.id) {
          const prior = current?.find((row) => row.id === source)
          const previous = assertResume(prior, find(input.id)?.owner ?? null)
          browserTool = previous.kind === 'delivery' && !!previous.browserTool
          if (input.browser && !browserTool)
            throw Error(
              'This older thread has no browser tool. Start a new chat to attach a browser.',
            )
          tx.update(jobs)
            .set({ owner: { ...previous, supersededBy: id } })
            .where(eq(jobs.id, input.id))
            .run()
        }
        binding = admittedOwner(body, input)
        if (binding.kind === 'delivery' && browserTool) binding.browserTool = true
        tx.insert(admissions).values({ source, job: id, body }).run()
      } else if (!input) {
        binding = reservedOwner(
          id,
          db
            .select()
            .from(goals)
            .all()
            .map((g) => g.body),
        )
      } else if (input.id && find(input.id)?.owner) {
        throw Error('Resume this job from its original session.')
      }
      tx.insert(jobs).values({ id, access, started, outcome: 'running', owner: binding }).run()
    })
  }
  function append(
    id: string,
    seq: number,
    line: string,
    thread: string | undefined,
    outcome: string,
  ) {
    db.transaction((tx) => {
      tx.insert(events).values({ job: id, seq, body: line }).run()
      if (outcome !== 'running' || seq === 0)
        tx.update(jobs).set({ thread, outcome }).where(eq(jobs.id, id)).run()
    })
  }
  function recover() {
    db.update(jobs).set({ outcome: 'interrupted' }).where(eq(jobs.outcome, 'running')).run()
    return db.select().from(jobs).orderBy(desc(jobs.started)).limit(80).all()
  }
  function replay(id: string) {
    return db
      .select()
      .from(events)
      .where(eq(events.job, id))
      .orderBy(events.seq)
      .all()
      .map((e) => e.body)
  }
  const goalPosts = () => (collection('team') as LocalState['team'] | undefined) ?? []
  // Claim the reviewed turn and its exact operator feedback together. A stale
  // catalog must never overwrite a newer cycle or reopen an approved delivery.
  function reviseGoal(previous: Goal, next: Goal) {
    db.transaction(
      (tx) => {
        const saved = tx.select().from(goals).where(eq(goals.id, previous.id)).get()?.body
        if (!saved || !isDeepStrictEqual(saved, JSON.parse(JSON.stringify(previous))))
          throw Error('The goal changed. Refresh Goals before trying again.')
        const final = saved.steps.at(-1)!
        const job = find(final.job)
        const rows =
          (collection('tasks') as LocalState['tasks'] | undefined)?.filter(
            (t) => t.id === final.id || t.job === final.job,
          ) ?? []
        const review = reviewRevision(saved, rows[0])
        if (
          rows.length !== 1 ||
          (next.verificationRetry?.job === final.job
            ? !canRecheck(saved, rows[0])
            : review.phase !== 'ready' || review.request.guidance !== next.feedback.at(-1)) ||
          job?.outcome !== 'completed' ||
          job.owner?.kind !== 'goal' ||
          job.owner.goal !== saved.id ||
          job.owner.id !== final.id ||
          job.owner.repo !== saved.repo
        )
          throw Error('The review changed. Refresh and check the saved feedback before retrying.')
        const result = tx.update(goals).set({ body: next }).where(eq(goals.id, saved.id)).run()
        if (result.changes !== 1) throw Error('Could not save the revision.')
      },
      { behavior: 'immediate' },
    )
  }
  function saveGoal(body: Goal, previous?: Goal) {
    // The durable launch receipt replaces the draft in the same commit.
    // A failed checkpoint leaves the previous state intact for recovery.
    db.transaction(
      (tx) => {
        const requestId = sql<string | null>`json_extract(${goals.body}, '$.requestId')`
        if (previous) {
          const row = tx.select().from(goals).where(eq(goals.id, body.id)).get()
          if (!row || !isDeepStrictEqual(row.body, JSON.parse(JSON.stringify(previous))))
            throw Error('This assignment changed. Refresh Goals before answering.')
        }
        const saved = tx.select({ requestId }).from(goals).where(eq(goals.id, body.id)).get()
        if (saved) {
          // Checkpoints cannot attach, remove or transfer a receipt. This
          // includes goals created before request IDs were introduced.
          if ((saved.requestId ?? undefined) !== body.requestId)
            throw Error('Cannot change the request ID of a saved goal.')
          if (
            body.status === 'review' &&
            body.factoryFlow === 'automatic-v1' &&
            !body.visualReview &&
            !body.repair
          ) {
            const prior = tx.select().from(goals).where(eq(goals.id, body.id)).get()!
            const pending = receipts()
            const rows = (collection('tasks') as LocalState['tasks'] | undefined) ?? []
            const decision = automaticDelivery(prior.body, body, rows, {
              find,
              events: replay,
            })
            if (decision && !pending.some((r) => r.id === decision.id || r.job === decision.job))
              tx.insert(admissions)
                .values({ source: decision.id, job: decision.job!, body: decision })
                .run()
          }
          tx.update(goals).set({ body }).where(eq(goals.id, body.id)).run()
          return
        }
        // Two loop catalogs can be stale even under one checkout owner.
        // Reserve the writer before checking ownership, without a unique
        // migration that would make a legacy journal with duplicates unreadable.
        if (
          body.requestId !== undefined &&
          tx.select({ id: goals.id }).from(goals).where(eq(requestId, body.requestId)).get()
        )
          throw Error('This request ID already belongs to a saved goal. Refresh goals.')
        tx.insert(goals).values({ id: body.id, body }).run()
        consumeGoalDraft(tx, body)
      },
      { behavior: 'immediate' },
    )
  }
  return {
    file,
    bindRepository: (next: string) => bindCheckout(db, cwd, next),
    readWorkspace,
    snapshot: () => readWorkspace().data,
    sessionForJob: (id: string) =>
      (collection('tasks') as LocalState['tasks'] | undefined)?.find((row) => row.job === id),
    save,
    compareAndSave,
    revision: (key: StateChange['key']) => revisionOf(collection(key)),
    goalPosts,
    recentReactions(repo: string, channel: string) {
      const rows = client
        .prepare(
          `SELECT e.body FROM events e JOIN jobs j ON j.id=e.job
        WHERE instr(e.body,'"human"')>0 AND json_valid(e.body)
        AND json_extract(e.body,'$.type')='team.update' AND json_extract(e.body,'$.update.kind')='reaction'
        AND json_extract(e.body,'$.update.repo')=? AND json_extract(e.body,'$.update.human.channel')=?
        AND json_extract(e.body,'$.update.job')=j.id AND json_extract(j.owner,'$.repo')=?
        AND json_extract(j.owner,'$.kind')='delivery'
        AND json_extract(j.owner,'$.id')=json_extract(e.body,'$.update.source')
        ORDER BY e.rowid DESC LIMIT 24`,
        )
        .all(repo, channel, repo)
      return rows.map((row) => JSON.parse(String(row.body)).update as unknown)
    },
    reacted(repo: string, agent: string, post: string) {
      return !!client
        .prepare(
          `SELECT 1 FROM events WHERE instr(body, '"human"') > 0
        AND json_valid(body) AND json_extract(body,'$.type')='team.update'
        AND json_extract(body,'$.update.repo')=? AND json_extract(body,'$.update.human.agent')=?
        AND json_extract(body,'$.update.replyTo')=? LIMIT 1`,
        )
        .get(repo, agent, post)
    },
    teamUsage: () => (collection('teamUsage') as LocalState['teamUsage'] | undefined) ?? 'Everyday',
    profiles: () =>
      (collection('library') as LocalState['library'] | undefined)?.filter(
        (a) => a.kind === 'Agents',
      ) ?? [],
    ...assignments,
    ...boards,
    saveProduction(...params: Parameters<typeof assignments.saveProduction>) {
      assignments.saveProduction(...params)
      if (params[0] === localProject) channels.invalidate('issues')
    },
    saveBoard(...params: Parameters<typeof boards.saveBoard>) {
      boards.saveBoard(...params)
      if (params[0] === localProject) channels.invalidate('issues')
    },
    readChannels(project: string, input: unknown) {
      return project === localProject ? channels.read(input) : { unavailable: true }
    },
    ...draftStore(db, goalPosts),
    ...repairStore(db),
    ...deliveryStore(db),
    ...artifactStore(db, cwd),
    repairJournal: (id: string) => readRepairRows(db, id),
    reviseGoal,
    saveGoal,
    fileNotice(body: import('../shared/friction.ts').Notice) {
      return db.insert(notices).values({ job: body.job, body }).returning({ id: notices.id }).get()
        .id
    },
    notices(after: number) {
      return db
        .select({ id: notices.id, body: notices.body })
        .from(notices)
        .where(gt(notices.id, after))
        .orderBy(notices.id)
        .limit(100)
        .all()
    },
    goals: () =>
      db
        .select()
        .from(goals)
        .all()
        .map((g) => g.body),
    find,
    // A desktop can close before the renderer acknowledges the admission.
    // Materialize only this row. Other pending launches keep their receipts.
    acknowledgePaused(id: string) {
      const pending = receipts().find((row) => row.job === id)
      if (!pending) return
      if (find(id)?.outcome !== 'paused') throw Error('Session is no longer paused.')
      const current = (collection('tasks') as LocalState['tasks'] | undefined) ?? []
      save({ key: 'tasks', value: includeAdmissions(current, [pending]) }, [id])
    },
    holdPaused(id: string) {
      const saved = find(id)
      if (saved?.outcome !== 'paused' || !saved.owner || saved.owner.supersededBy)
        throw Error('Session is no longer paused.')
      db.update(jobs)
        .set({ owner: { ...saved.owner, manualHold: true } })
        .where(eq(jobs.id, id))
        .run()
    },
    stopPaused(id: string) {
      if (find(id)?.outcome === 'paused')
        db.update(jobs).set({ outcome: 'stopped' }).where(eq(jobs.id, id)).run()
    },
    start,
    append,
    recover,
    events: replay,
    tick: (now = Date.now()) => tick(db, now),
    tickets,
    checkQueue(id: number, requestId?: string, project?: string) {
      const state = db.select().from(workspace).where(eq(workspace.name, 'tasks')).get()
      const rows = (state?.body || []) as LocalState['tasks']
      assertReady(rows, id)
      const saved = rows.find((t) => t.id === id)!
      if (project && project !== saved.repo)
        throw Error('Open the matching checkout to run this delivery.')
      if (saved.dispatchId && saved.dispatchId !== requestId)
        throw Error('Refresh this queue before launching the delivery.')
      return { saved, rows }
    },
    close() {
      client.close()
      owner?.close()
    },
  }
}
