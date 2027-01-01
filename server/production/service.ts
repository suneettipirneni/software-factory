import { unavailableModel } from '../../shared/production/runnerGuidance.ts'
import { agentRole } from '../../shared/pipelines.ts'
import { landingHold, sameBrief } from '../../shared/board.ts'
import type { boardService, BoardJournal } from '../board.ts'
import { qaSessions } from './qaSession.ts'
import { moveTicket } from '../../shared/production/workflow.ts'
import { checkCrew } from '../../shared/production/routing.ts'
import { experience, withExperience, learned } from './experience.ts'
import { feedbackSignal } from '../../shared/production/feedback.ts'
import {
  changeSkills,
  changeToolkit,
  correctFeedback,
  correctLesson,
  forgetLesson,
  forget,
  remember,
  prepareMemory,
  applyMemory,
} from './learning.ts'
import { approve, prepareApproval, eligibleForApproval } from './approval.ts'
import { activeClaim } from '../../shared/production/intake.ts'
import { assertConfirmation } from '../../shared/production/confirmation.ts'
import { assertGoalSource } from '../../shared/goalSource.ts'
import type { RecordItem, TeamPost } from '../../shared/contracts.ts'
import { currentCommit } from './checkout.ts'
import { basename } from 'node:path'
import type { ModelChoice } from '../../shared/models.ts'
import {
  landingPause,
  leadQuestion,
  productionRequest,
  type ProductionState,
  type Ticket,
} from '../../shared/production/contracts.ts'
import { createLanding, enqueueLanding, exportLanding } from './lander.ts'
import { dispatch, note, type Assignment } from './operations.ts'
import { lifecycleContext } from '../../shared/production/lifecycleLearning.ts'
import { execute, interrupt, type Execution } from './run.ts'
import { lead } from './lead.ts'
import { recordReview } from './review.ts'
import { CandidateError, runCandidates } from './candidates.ts'
import type { productionStore } from '../db/production.ts'

function includesOwner(
  crew: Ticket['crew'],
  owner: string,
  role: ReturnType<typeof agentRole> | undefined,
) {
  switch (role) {
    case 'Builder':
      return crew?.builders[0]?.id === owner
    case 'Lead':
      return [crew?.lead, crew?.delivery, crew?.quality].some((person) => person?.id === owner)
    case 'Reviewer':
    case 'Tester':
      return crew?.reviewers.some((person) => person.id === owner)
    default:
      return false
  }
}

function initial(): ProductionState {
  return {
    revision: 0,
    skills: { 'design-principles': '', 'project-goals': '', 'empirical-research': '' },
    tickets: [],
    trials: [],
    landing: createLanding(),
    history: [],
  }
}

type Active = {
  lifecycle?: string
  ticket?: Ticket
  startRevision: number
  id: string
  controller: AbortController
}
type Options = {
  cwd: string
  binary: string
  storage: ReturnType<typeof productionStore> & {
    readBoard: (project: string) => BoardJournal | undefined
    goalPosts: () => TeamPost[]
    profiles?: () => RecordItem[]
  }
  check: () => void
  catalog: () => Promise<ModelChoice[]>
  writing?: () => boolean
  boardIssue?: ReturnType<typeof boardService>['issue']
  inspect?: Execution['inspect']
  compare?: Execution['compare']
}

export function productionService({
  cwd,
  binary,
  storage,
  check,
  catalog,
  boardIssue,
  writing = () => false,
  inspect = lead,
  compare = runCandidates,
}: Options) {
  const project = 'local/' + basename(cwd)
  const head = () => currentCommit(cwd)
  const sessions = qaSessions(project)
  const runs = new Map<string, Active>()
  let closed = false
  // Reevaluate a sole reviewed patch when a peer stops, fails or asks a
  // question. Writer completion has no production write, so reads also reconcile.
  function reconcileApproval(state: ProductionState) {
    if (state.landing.queue.length !== 1 || landingPause(state, writing())) return false
    const ticket = state.tickets.find((t) => t.id === state.landing.queue[0].id)
    if (!ticket || ticket.approval || ticket.manualLanding || !eligibleForApproval(state, ticket))
      return false
    try {
      prepareApproval(cwd, state, ticket)
    } catch {
      ticket.manualLanding = true
      note(state, 'Local approval unavailable. Use the landing queue.', ticket.id)
    }
    return true
  }
  // Only consecutive worker checkpoints can commute with a scoped command.
  // Every operator write, journal gap and restart closes this window.
  let checkpointFloor = 0
  let checkpointTip = -1
  const lastCheckpoint = new Map<string, number>()
  function save(state: ProductionState, worker?: string) {
    if (closed) throw Error('Workspace closed.')
    check()
    reconcileApproval(state)
    state.revision++
    storage.saveProduction(project, state)
    if (!worker || checkpointTip !== state.revision - 1) {
      checkpointFloor = worker ? state.revision - 1 : state.revision
      lastCheckpoint.clear()
    }
    checkpointTip = state.revision
    if (worker) lastCheckpoint.set(worker, state.revision)
  }
  function read() {
    if (closed) throw Error('Workspace closed.')
    check()
    const state = storage.readProduction(project) ?? initial()
    // Only this SQLite owner can have live assignments. Recover each orphan
    // independently, including after a failed write while a peer is running.
    const stopped = [...state.tickets, ...state.trials].filter(
      (t) => !runs.has(t.id) && ['researching', 'building', 'running'].includes(t.phase),
    )
    for (const item of stopped)
      interrupt(state, item, 'fail', 'Service interrupted. Retry to start a fresh assignment.')
    if (stopped.length) save(state)
    if (!runs.size) {
      // Retire an older offer that preceded the browser gate. Keep
      // both independent reviews and the selected patch for a QA retry.
      const landing = state.landing
      const stale = state.tickets.find(
        (t) =>
          t.phase === 'queued' && t.approval && t.qaBrowser && t.qaBrowser.verdict !== 'passed',
      )
      if (
        stale?.qaBrowser &&
        landing.phase === 'idle' &&
        landing.queue.length === 1 &&
        landing.queue[0].id === stale.id
      ) {
        const { history, returned } = landing
        state.landing = { ...createLanding(), history, returned }
        moveTicket(stale, 'expire')
        stale.pendingBrowser = { candidate: stale.qaBrowser.candidate }
        delete stale.approval
        stale.error =
          'Browser verification is incomplete. Recheck this version without rebuilding it.'
        note(state, stale.error, stale.id)
        save(state)
      }
    }
    return state
  }
  // Overlay live updates only for display or interruption of the owning
  // generation. A peer's checkpoint must never persist these transient rows.
  function showActivity(state: ProductionState, id?: string) {
    for (const ticket of state.tickets) {
      if (id && ticket.id !== id) continue
      const live = runs.get(ticket.id)?.ticket
      if (live?.worklog) ticket.worklog = structuredClone(live.worklog)
    }
  }
  async function work(
    state: ProductionState,
    assignment: Assignment,
    token: Active,
    continuation: 'manual' | 'unanimous' | 'passing',
  ) {
    const { item } = assignment
    const { signal } = token.controller
    function current() {
      signal.throwIfAborted()
      if (runs.get(item.id) !== token || closed) throw Error('Superseded assignment.')
      check()
      if (head() !== item.base)
        throw Error('HEAD changed during the assignment. Retry against the current commit.')
    }
    // execute owns a private snapshot. Its history is a buffer of new notes.
    // Reconcile synchronously with the latest journal, never the starting roster.
    function checkpoint() {
      current()
      const latest = read()
      if ('claim' in item) {
        const index = latest.tickets.findIndex((t) => t.id === item.id)
        const saved = latest.tickets[index]
        if (
          !saved ||
          saved.startRevision !== token.startRevision ||
          saved.base !== item.base ||
          !['researching', 'building'].includes(saved.phase)
        )
          throw Error('Superseded assignment.')
        latest.tickets[index] = item
        if (item.phase === 'queued') {
          const candidate = state.landing.queue.find((entry) => entry.id === item.id)
          if (!candidate) throw Error('Missing reviewed candidate.')
          latest.landing = enqueueLanding(latest.landing, candidate)
        }
      } else {
        const index = latest.trials.findIndex((trial) => trial.id === item.id)
        if (latest.trials[index]?.phase !== 'running') throw Error('Superseded assignment.')
        latest.trials[index] = item
      }
      latest.history.unshift(...state.history)
      save(latest, item.id)
      state.history = []
    }
    function progress(message: string) {
      item.progress = message
      note(state, message, item.id)
      checkpoint()
    }
    try {
      const available = await catalog()
      current()
      const missing = item.models.find(
        (model) =>
          !available.some(
            (m) => m.id === model && (!m.efforts.length || m.efforts.includes('medium')),
          ),
      )
      if (missing) throw Error(unavailableModel(missing))
      const run = {
        lifecycle: token.lifecycle,
        cwd,
        binary,
        signal,
        progress,
        changed: checkpoint,
        check: current,
        inspect,
        compare,
        publish: (...args: Parameters<typeof sessions.publish>) => {
          if (!closed && runs.get(item.id) === token) sessions.publish(...args)
        },
      }
      await execute(state, assignment, run)
      current()
      if (
        continuation !== 'manual' &&
        assignment.kind === 'research' &&
        assignment.item.phase === 'decision' &&
        assignment.item.research &&
        assignment.item.research.verdict !== 'blocked' &&
        (continuation === 'passing' ||
          (assignment.item.research.verdict === 'winner' && assignment.item.research.unanimous))
      ) {
        // Use the same admission checks as a deliberate Build click. Save the
        // handoff before a fresh worker is allowed to spend a turn.
        const split = dispatch(state, { type: 'build', id: item.id }, cwd, head)
        if (split?.kind !== 'split') throw Error('Could not authorize the build.')
        assignment = split
        progress('Prototype checks passed. Starting the authorized build.')
        await execute(state, split, run)
        current()
      }
      note(state, item.error ?? assignment.kind + ' · ' + item.phase, item.id)
      checkpoint()
    } catch (error) {
      if (runs.get(item.id) !== token || closed) return
      // Recover from the last durable step. A failed enqueue/save must never
      // leave an unverified patch in the queue or lose the retry checkpoint.
      try {
        const saved = read()
        showActivity(saved, item.id)
        const record = [...saved.tickets, ...saved.trials].find((t) => t.id === item.id)!
        if ('claim' in record && record.startRevision !== token.startRevision) return
        const message =
          error instanceof Error && !('code' in error)
            ? error.message.slice(0, 500)
            : 'The isolated run failed. Check the checkout and Codex connection.'
        if (error instanceof CandidateError) {
          const attempts = (record.attempts ??= [])
          attempts.push({ stage: assignment.kind, error: message, result: error.partial })
        }
        interrupt(saved, record, 'fail', message)
        save(saved, item.id)
      } catch {
        // If storage is unavailable, read() reconciles the reservation on recovery.
      }
    } finally {
      if (runs.get(item.id) === token) {
        sessions.release(item.id)
        runs.delete(item.id)
      }
    }
  }
  function handle(raw: unknown) {
    const parsed = productionRequest.safeParse(raw)
    if (!parsed.success) throw Error(parsed.error.issues[0].message)
    const { project: target, action, revision } = parsed.data
    if (target !== project) throw Error('Open the matching checkout for this goal.')
    const state = read()
    if (action.type === 'read') {
      if (reconcileApproval(state)) save(state)
      // Catch up once on the next idle visit. No paid jobs are scheduled.
      if (!runs.size && state.auditDue !== undefined && state.auditDue <= Date.now()) {
        recordReview(state)
        save(state)
      }
      return state
    }
    // Workers publish progress while the operator types. Only a command for
    // this exact run may span those updates. Restarting replaces the token.
    const active = 'id' in action ? runs.get(action.id) : undefined
    const sameRun =
      (action.type === 'cancel' || action.type === 'steer') &&
      active &&
      active.id === action.id &&
      revision !== undefined &&
      revision >= active.startRevision &&
      revision <= state.revision
    const peerOnly =
      revision !== undefined &&
      revision >= checkpointFloor &&
      revision < state.revision &&
      state.revision === checkpointTip &&
      ((action.type === 'intake' && action.conversational) ||
        ((action.type === 'answer' || action.type === 'retry') &&
          state.tickets.some((t) => t.id === action.id) &&
          revision >= (lastCheckpoint.get(action.id) ?? checkpointFloor)))
    if (state.revision !== revision && !sameRun && !peerOnly)
      throw Error('Project data changed. Refresh before continuing.')
    if (action.type === 'remember') {
      const posts = storage.goalPosts().filter((p) => p.repo === project && p.id === action.post)
      const [post] = posts
      if (
        posts.length !== 1 ||
        post.author !== 'You' ||
        post.guideFor ||
        post.guideAttempt ||
        post.guideRecipient ||
        // A channel message can already own a discussion. Only the operator's
        // original body is interpreted, never replies or discussion metadata.
        post.boardReply ||
        post.github ||
        post.branch ||
        post.ci ||
        post.locations?.length ||
        post.assignment ||
        post.quoted ||
        post.task !== undefined
      )
        throw Error('Only your own messages can change memory.')
      if (action.expected !== undefined && post.body.trim() !== action.expected)
        throw Error('The message changed. Check it before saving.')
      const decision = prepareMemory(cwd, post.body, action.target)
      if (!decision || decision.phase === 'list') throw Error('Use a single memory request.')
      if (decision.phase === 'rejected') throw Error(decision.reason)
      if (decision.phase === 'choose') throw Error('Choose a matching memory first.')
      if (decision.phase === 'save') {
        if (
          action.target ||
          (post.channel.startsWith('@') &&
            decision.note.kind === 'feedback' &&
            decision.note.scope !== 'personal')
        )
          throw Error('Use an explicit memory request.')
      } else if (!action.expected || action.target !== decision.original.id)
        throw Error('Check the saved note before changing it.')
      applyMemory(cwd, decision)
      return state
    }
    if (action.type === 'training') {
      changeSkills(cwd, action, 'user')
      return state
    }
    if (action.type === 'saveToolkit' || action.type === 'forgetToolkit') {
      changeToolkit(cwd, action)
      return state
    }
    if (action.type === 'forgetLesson') {
      forgetLesson(cwd, action.id, action.revision)
      return state
    }
    if (action.type === 'correctLesson') {
      correctLesson(cwd, action)
      return state
    }
    if (action.type === 'correctFeedback') {
      correctFeedback(cwd, action)
      return state
    }
    if (action.type === 'forget') {
      forget(cwd, action.id)
      return state
    }
    if (action.type === 'cancel') {
      const pending = state.tickets.find((t) => t.id === action.id)
      if (!active && pending && leadQuestion(pending)) {
        interrupt(state, pending, 'cancel', 'Stopped at your request.')
        save(state)
        return state
      }
      if (!active || active.id !== action.id) throw Error('This assignment is no longer running.')
      showActivity(state, active.id)
      const item = [...state.tickets, ...state.trials].find((t) => t.id === action.id)!
      interrupt(state, item, 'cancel', 'Operator cancelled this assignment.')
      save(state)
      sessions.release(active.id)
      runs.delete(active.id)
      active.controller.abort()
      return state
    }
    const superseded = action.type === 'steer' && active?.id === action.id ? active : undefined
    const independent =
      action.type === 'intake' ||
      (action.type === 'steer' && superseded) ||
      (!active &&
        (action.type === 'answer' ||
          action.type === 'research' ||
          action.type === 'build' ||
          (action.type === 'retry' && state.tickets.some((ticket) => ticket.id === action.id))))
    if (runs.size && (!independent || state.trials.some((trial) => trial.phase === 'running')))
      throw Error('Wait for the current comparison or cancel it first.')
    if (
      ['prepare', 'export', 'receipt', 'cancelLanding', 'confirm', 'approve'].includes(action.type)
    ) {
      const pause = landingPause(state, writing())
      if (pause) throw Error(pause)
    }
    if (action.type === 'export') return { script: exportLanding(cwd, state.landing) }
    if (action.type === 'steer' && !superseded && !action.commit)
      throw Error('This run has already finished. Refresh the goal.')
    if (
      ((action.type === 'intake' && action.start && !action.conversational) ||
        action.type === 'research' ||
        action.type === 'build' ||
        (action.type === 'retry' &&
          !state.tickets.some((t) => t.id === action.id && t.conversational))) &&
      state.tickets.some((t) => t.approval)
    )
      throw Error('A change is ready. Request changes or finish reviewing it first.')
    if (
      action.type === 'intake' &&
      action.conversational &&
      (action.start !== 'compare' || action.origin?.kind !== 'team')
    )
      throw Error('Confirm this proposal in Team first.')
    if (action.type === 'intake' && action.origin?.kind === 'team') {
      const posts = storage.goalPosts()
      assertGoalSource(action.origin.thread, project, posts)
      if (action.conversational) {
        const thread = action.origin.thread
        const references = assertConfirmation(
          thread,
          posts,
          project,
          action.claim,
          thread.messages.length === 2 ? storage.readBoard(project)?.board : undefined,
        )
        if (!references || references.length > 1 || references[0] !== action.boardIssue)
          throw Error('Confirm one current issue in Team before starting.')
        if (
          state.tickets.some((ticket) =>
            ticket.origins?.some(
              (origin) => origin.kind === 'team' && origin.thread.selected === thread.selected,
            ),
          )
        )
          throw Error('This reply has already been used. Check the existing goal.')
      }
    }
    if (
      action.type === 'intake' &&
      action.conversational &&
      storage.profiles &&
      !action.crew?.builders.length
    )
      throw Error('Bring an engineer onto this project first.')
    if ((action.type === 'intake' || action.type === 'steer') && action.crew && storage.profiles)
      checkCrew(action.crew, storage.profiles(), project, experience(cwd)?.skills)
    if (action.type === 'intake' && (action.boardIssue || action.boardSnapshot)) {
      if (!boardIssue || !action.conversational || !action.boardIssue || !action.boardSnapshot)
        throw Error('Confirm this issue in Team.')
      const { item, role } = boardIssue(action.boardIssue)
      if (
        action.origin?.kind === 'team' &&
        action.origin.thread.messages.length === 2 &&
        ![action.crew?.delivery, action.crew?.lead, action.crew?.quality].some(
          (a) => a && a.id === item.triage?.manager && a.name === item.triage?.author,
        )
      )
        throw Error('The manager changed. Review this issue with the project team.')
      const snapshot = action.boardSnapshot
      if (
        item.title !== snapshot.title ||
        item.description !== snapshot.description ||
        item.assignee !== snapshot.assignee
      )
        throw Error('This issue changed. Review the latest brief in Team.')
      const owner = item.assignee
      if (owner && !includesOwner(action.crew, owner, role))
        throw Error('Verify the assigned teammate before starting.')
    }
    const merging = action.type === 'confirm' ? state.landing.passed : []
    if (action.type === 'approve' || action.type === 'confirm') {
      const ids = action.type === 'approve' ? [action.id] : merging
      const board = storage.readBoard(project)?.board
      const hold = landingHold(board, state.tickets, ids)
      if (hold) throw Error(hold.reason)
    }
    if (action.type === 'steer' && action.revisedBrief) {
      const current = state.tickets.find((item) => item.id === action.id)
      const board = storage.readBoard(project)?.board
      const issue = board?.issues.find((item) => item.id === current?.boardIssue)
      if (current && !current.approval) {
        const pause = landingPause(state, writing())
        if (pause) throw Error(pause)
        const hold = landingHold(board, state.tickets, [current.id])
        if (hold?.kind !== 'revised') throw Error('This issue no longer needs a revised brief.')
      }
      if (
        !current?.boardSnapshot ||
        !action.commit ||
        !issue ||
        !sameBrief(issue, action.revisedBrief) ||
        issue.assignee !== action.revisedBrief.assignee
      )
        throw Error('This issue changed again. Open Request changes to review the latest brief.')
    }
    if (action.type === 'approve') {
      const ticket = state.tickets.find((t) => t.id === action.id)
      if (!ticket) throw Error('This change is no longer available.')
      check()
      approve(cwd, state, ticket, action.commit)
      save(state)
      learned(cwd, ticket)
      return state
    }
    // Sources participate in the draft fingerprint. Never change a running
    // brief by linking another report, even if the requested claim matches.
    if (action.type === 'intake') {
      const existing = activeClaim(state.tickets, action.claim)
      if (existing && runs.has(existing.id)) throw Error('This comparison is already running.')
    }
    const assignment = dispatch(state, action, cwd, head)
    for (const ticket of state.tickets)
      if (ticket.approval && (assignment || !eligibleForApproval(state, ticket)))
        delete ticket.approval
    if (assignment) {
      if ('claim' in assignment.item) {
        const { boardIssue, boardSnapshot, crew } = assignment.item
        if (boardIssue && action.type !== 'intake') {
          const issue = storage
            .readBoard(project)
            ?.board.issues.find((row) => row.id === boardIssue)
          const owner = issue ? issue.assignee : boardSnapshot?.assignee
          if (owner) {
            const profiles = storage
              .profiles?.()
              .filter((p) => p.id === owner && (!p.repo || p.repo === project))
            const role = profiles?.length === 1 ? agentRole(profiles[0]) : undefined
            if (!includesOwner(crew, owner, role))
              throw Error('The assigned teammate changed. Refresh the board and review the team.')
          }
        }
        if (
          boardIssue &&
          [...runs.values()].some(
            (run) => run !== superseded && run.ticket?.boardIssue === boardIssue,
          )
        )
          throw Error('This issue already has an active assignment.')
        assignment.item.startRevision = state.revision + 1
        if (assignment.kind === 'research') delete assignment.item.worklog
        delete assignment.item.qaBrowser
        delete assignment.item.productReview
      }
      assignment.item.progress = 'Checking available Codex models'
      note(state, 'Started ' + assignment.kind + ' on ' + assignment.item.base, assignment.item.id)
    }
    save(state)
    if (action.type === 'steer' && feedbackSignal(action.changes)) {
      // Learning must not invalidate an accepted change or stop the live job.
      try {
        remember(cwd, action.changes)
      } catch {
        /* Memory is optional. */
      }
    }
    // Only transfer ownership after the new brief has been validated and saved.
    // Late worker responses check the token before every write.
    if (superseded) {
      sessions.release(superseded.id)
      runs.delete(superseded.id)
      superseded.controller.abort()
    }
    for (const ticket of state.tickets) if (merging.includes(ticket.id)) learned(cwd, ticket)
    if (assignment) {
      // Keep the response frozen even for direct service clients. The worker
      // needs its own ticket, settings and landing context, never peer evidence.
      const worker = structuredClone(assignment)
      const token = {
        ticket: 'claim' in worker.item ? worker.item : undefined,
        lifecycle: 'claim' in worker.item ? lifecycleContext(state, worker.item.claim) : undefined,
        startRevision: state.revision,
        id: assignment.item.id,
        controller: new AbortController(),
      }
      runs.set(token.id, token)
      void work(
        { ...state, tickets: token.ticket ? [token.ticket] : [], trials: [], history: [] },
        worker,
        token,
        action.type === 'steer' ||
          action.type === 'answer' ||
          (action.type === 'retry' &&
            assignment.kind !== 'instructions' &&
            assignment.item.conversational) ||
          (action.type === 'intake' && action.start === 'compare')
          ? 'passing'
          : action.type === 'research' && action.continueBuild === true
            ? 'unanimous'
            : 'manual',
      )
    }
    return state
  }
  return {
    handle(raw: unknown) {
      const result = handle(raw)
      if ('script' in result) return result
      if (writing()) result.writerActive = true
      if (landingPause(result)) for (const ticket of result.tickets) delete ticket.approval
      showActivity(result)
      return withExperience(cwd, result)
    },
    browser: (body: unknown) =>
      sessions.read(body, (id) => read().tickets.find((ticket) => ticket.id === id)),
    busy: () => runs.size > 0,
    activeCount: () => runs.size,
    close() {
      closed = true
      sessions.clear()
      for (const run of runs.values()) run.controller.abort()
      runs.clear()
    },
  }
}
