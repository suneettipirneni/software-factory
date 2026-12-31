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
  forget,
  remember,
  prepareMemory,
  applyMemory,
} from './learning.ts'
import { approve, prepareApproval, eligibleForApproval } from './approval.ts'
import { assertConfirmation } from '../../shared/production/confirmation.ts'
import { assertGoalSource } from '../../shared/goalSource.ts'
import type { RecordItem, TeamPost } from '../../shared/contracts.ts'
import { execFileSync } from 'node:child_process'
import { basename } from 'node:path'
import type { ModelChoice } from '../../shared/models.ts'
import {
  leadQuestion,
  productionRequest,
  type ProductionState,
} from '../../shared/production/contracts.ts'
import { createLanding, exportLanding } from './lander.ts'
import { dispatch, note, type Assignment } from './operations.ts'
import { execute, interrupt, type Execution } from './run.ts'
import { lead } from './lead.ts'
import { recordReview } from './review.ts'
import { CandidateError, runCandidates } from './candidates.ts'
import type { productionStore } from '../db/production.ts'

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

function currentCommit(cwd: string) {
  try {
    const commit = execFileSync(
      'git',
      ['--no-replace-objects', 'rev-parse', '--verify', 'HEAD^{commit}'],
      {
        cwd,
        timeout: 5000,
        encoding: 'utf8',
        stdio: 'pipe',
        env: { PATH: process.env.PATH, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
      },
    ).trim()
    if (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)) return commit
  } catch {
    /* A plain folder can still collect project decisions. */
  }
  throw Error('Comparing builds requires a local Git checkout with a commit.')
}

type Active = { startRevision: number; id: string; controller: AbortController }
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
  inspect = lead,
  compare = runCandidates,
}: Options) {
  const project = 'local/' + basename(cwd)
  const head = () => currentCommit(cwd)
  const sessions = qaSessions(project)
  let active: Active | undefined
  let closed = false
  function save(state: ProductionState) {
    if (closed) throw Error('Workspace closed.')
    check()
    state.revision++
    storage.saveProduction(project, state)
  }
  function read() {
    if (closed) throw Error('Workspace closed.')
    check()
    const state = storage.readProduction(project) ?? initial()
    // An exclusive SQLite owner means no other service can own these jobs.
    // Do not restart a paid or writable assignment after a crash.
    if (!active) {
      const stopped = [...state.tickets, ...state.trials].filter((t) =>
        ['researching', 'building', 'running'].includes(t.phase),
      )
      for (const item of stopped)
        interrupt(state, item, 'fail', 'Service interrupted. Retry to start a fresh assignment.')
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
      } else if (stopped.length) save(state)
    }
    return state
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
      if (active !== token || closed) throw Error('Superseded assignment.')
      check()
      if (head() !== item.base)
        throw Error('HEAD changed during the assignment. Retry against the current commit.')
    }
    function progress(message: string) {
      current()
      item.progress = message
      note(state, message, item.id)
      save(state)
    }
    try {
      const available = await catalog()
      current()
      if (
        !item.models.every((model) =>
          available.some(
            (m) => m.id === model && (!m.efforts.length || m.efforts.includes('medium')),
          ),
        )
      )
        throw Error(
          'The selected models are unavailable with medium reasoning. Check the Codex profile.',
        )
      const run = {
        cwd,
        binary,
        signal,
        progress,
        changed: () => {
          current()
          save(state)
        },
        check: current,
        inspect,
        compare,
        publish: sessions.publish,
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
      if ('claim' in item && eligibleForApproval(state, item)) {
        try {
          prepareApproval(cwd, state, item)
        } catch {
          note(state, 'Local approval unavailable. Use the landing queue.', item.id)
        }
      }
      note(state, item.error ?? assignment.kind + ' · ' + item.phase, item.id)
      save(state)
    } catch (error) {
      if (active !== token || closed) return
      // Recover from the last durable step. A failed enqueue/save must never
      // leave an unverified patch in the queue or lose the retry checkpoint.
      try {
        const saved = read()
        const record = [...saved.tickets, ...saved.trials].find((t) => t.id === item.id)!
        const message =
          error instanceof Error && !('code' in error)
            ? error.message.slice(0, 500)
            : 'The isolated run failed. Check the checkout and Codex connection.'
        if (error instanceof CandidateError) {
          const attempts = (record.attempts ??= [])
          attempts.push({ stage: assignment.kind, error: message, result: error.partial })
        }
        interrupt(saved, record, 'fail', message)
        save(saved)
      } catch {
        // If storage is unavailable, read() reconciles the reservation on recovery.
      }
    } finally {
      if (active === token) active = undefined
    }
  }
  function handle(raw: unknown) {
    const parsed = productionRequest.safeParse(raw)
    if (!parsed.success) throw Error(parsed.error.issues[0].message)
    const { project: target, action, revision } = parsed.data
    if (target !== project) throw Error('Open the matching checkout for this goal.')
    const state = read()
    if (action.type === 'read') {
      // Catch up once on the next idle visit. No paid jobs are scheduled.
      if (!active && state.auditDue !== undefined && state.auditDue <= Date.now()) {
        recordReview(state)
        save(state)
      }
      return state
    }
    // Workers publish progress while the operator types. Only a command for
    // this exact run may span those updates. Restarting replaces the token.
    const sameRun =
      (action.type === 'cancel' || action.type === 'steer') &&
      active &&
      active.id === action.id &&
      revision !== undefined &&
      revision >= active.startRevision &&
      revision <= state.revision
    if (state.revision !== revision && !sameRun)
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
    if (action.type === 'correctFeedback') {
      correctFeedback(cwd, action)
      return state
    }
    if (action.type === 'forget') {
      forget(cwd, action.id)
      return state
    }
    if (action.type === 'export') return { script: exportLanding(cwd, state.landing) }
    if (action.type === 'cancel') {
      const pending = state.tickets.find((t) => t.id === action.id)
      if (!active && pending && leadQuestion(pending)) {
        interrupt(state, pending, 'cancel', 'Stopped at your request.')
        save(state)
        return state
      }
      if (!active || active.id !== action.id) throw Error('This assignment is no longer running.')
      const item = [...state.tickets, ...state.trials].find((t) => t.id === action.id)!
      interrupt(state, item, 'cancel', 'Operator cancelled this assignment.')
      save(state)
      const token = active
      active = undefined
      token.controller.abort()
      return state
    }
    const superseded = action.type === 'steer' && active?.id === action.id ? active : undefined
    if (active && !superseded) throw Error('Wait for the current comparison or cancel it first.')
    if (action.type === 'steer' && !superseded && !action.commit)
      throw Error('This run has already finished. Refresh the goal.')
    if (
      ((action.type === 'intake' && action.start) ||
        action.type === 'research' ||
        action.type === 'build' ||
        action.type === 'retry' ||
        action.type === 'answer') &&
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
      if (
        owner &&
        !(role === 'Builder'
          ? action.crew?.builders[0]?.id === owner
          : role === 'Lead'
            ? [action.crew?.lead, action.crew?.delivery, action.crew?.quality].some(
                (p) => p?.id === owner,
              )
            : action.crew?.reviewers.some((p) => p.id === owner))
      )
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
      const issue = storage
        .readBoard(project)
        ?.board.issues.find((item) => item.id === current?.boardIssue)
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
    const assignment = dispatch(state, action, cwd, head)
    for (const ticket of state.tickets)
      if (ticket.approval && !eligibleForApproval(state, ticket)) delete ticket.approval
    if (assignment) {
      if ('claim' in assignment.item) {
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
      active = undefined
      superseded.controller.abort()
    }
    for (const ticket of state.tickets) if (merging.includes(ticket.id)) learned(cwd, ticket)
    if (assignment) {
      active = {
        startRevision: state.revision,
        id: assignment.item.id,
        controller: new AbortController(),
      }
      void work(
        state,
        assignment,
        active,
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
      return 'script' in result ? result : withExperience(cwd, result)
    },
    browser: (body: unknown) =>
      sessions.read(body, (id) => read().tickets.find((ticket) => ticket.id === id)),
    busy: () => !!active,
    close() {
      closed = true
      sessions.clear()
      active?.controller.abort()
      active = undefined
    },
  }
}
