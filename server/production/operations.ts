import { discussedFinding } from './reviewRecovery.ts'
import { testedChanges } from './acceptance.ts'
import { requireHead } from './landerGit.ts'
import { reviewPhase } from '../../shared/production/productReview.ts'
import { stopRequest } from '../../shared/production/confirmation.ts'
import { eligibleForApproval } from './approval.ts'
import { changeStaffing, teamMembers } from '../../shared/production/staffing.ts'
import { sharedPatch } from '../../shared/production/candidates.ts'
import { createHash, randomUUID } from 'node:crypto'
import type {
  Activity,
  ProductionState,
  ProductionAction,
  TicketDrafts,
  Ticket,
  Trial,
} from '../../shared/production/contracts.ts'
import {
  activeClaim,
  duplicateKey,
  sameTarget,
  sameRoster,
  originStatus,
} from '../../shared/production/intake.ts'
import { leadQuestion, skillKeys } from '../../shared/production/contracts.ts'
import {
  checkBrief,
  moveTicket,
  moveTrial,
  oneRule,
  sameSkills,
  taskSkills,
  trialWon,
} from '../../shared/production/workflow.ts'
import {
  createLanding,
  cancelLanding,
  confirmLanded,
  enqueueLanding,
  prepareLanding,
  recordLanding,
} from './lander.ts'
import { failureNames, recordReview, week } from './review.ts'

export function note(
  state: ProductionState,
  message: string,
  id?: string,
  evidence?: Pick<Activity, 'outcome' | 'failures'>,
) {
  state.history.unshift({ at: Date.now(), message, id, ...evidence })
}

function find<T extends { id: string }>(items: T[], id: string) {
  const item = items.find((i) => i.id === id)
  if (!item) throw Error('This item is unavailable. Refresh the project.')
  return item
}

// A retry may change the generated Lead wording, but not the operator's
// agreement, project decisions, assigned roles or outstanding QA obligations.
export function draftScope(
  ticket: Ticket,
  mode: TicketDrafts['mode'],
  repair?: TicketDrafts['repair'],
  copies: TicketDrafts['copies'] = [undefined, undefined],
) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        ticket.id,
        ticket.base,
        mode,
        ticket.previous,
        ticket.title,
        ticket.claim,
        ticket.goal,
        ticket.principle,
        ticket.sources,
        ticket.boardIssue,
        ticket.boardSnapshot,
        ticket.clarifications,
        ticket.verify,
        ticket.skills,
        ticket.models,
        ticket.crew,
        ticket.conversational,
        ticket.audit,
        ticket.budget,
        ticket.productReviewRequired,
        ticket.localApiRequired,
        ticket.restartRequired,
        mode === 'split'
          ? [ticket.plan, ticket.observation, ticket.research?.winner, ticket.research?.assessment]
          : undefined,
        repair,
        copies,
      ]),
    )
    .digest('hex')
}

export function compatibleDrafts(ticket: Ticket, mode: TicketDrafts['mode']) {
  const saved = ticket.drafts
  if (!saved) return
  if (
    saved.mode !== mode ||
    saved.base !== ticket.base ||
    !Array.isArray(saved.copies) ||
    saved.copies.length !== 2 ||
    saved.scope !== draftScope(ticket, mode, saved.repair, saved.copies)
  ) {
    delete ticket.drafts
    return
  }
  return saved
}

// A blocked preview is not a request for another design. Only recover
// the submitted code. Fresh execution and both reviews are still required.
function recoverSubmission(ticket: Ticket) {
  const saved = compatibleDrafts(ticket, 'split')
  const { result, acceptance } = ticket
  const last = ticket.attempts?.at(-1)
  const target = saved?.repair?.target
  const interrupted = target !== undefined && saved?.copies[target]
  if (
    saved &&
    target !== undefined &&
    interrupted &&
    !interrupted.feedback.length &&
    last?.stage === 'split' &&
    last.result?.verdict === 'blocked' &&
    last.result.evidence.some(
      (e) => e.role === 'builder' && e.candidate === target && e.exitCode === 0 && !e.regression,
    )
  ) {
    const discussion = discussedFinding(ticket, saved)
    if (discussion && saved.repair) {
      delete interrupted.submitted
      saved.repair.seed = interrupted.patch
      saved.repair.finding =
        'Verify this peer observation against the saved version. Correct confirmed regressions within the brief and cover related paths. If already correct preserve the submission. ' +
        discussion
      interrupted.feedback = [saved.repair.finding]
    } else interrupted.submitted = true
    saved.scope = draftScope(ticket, 'split', saved.repair, saved.copies)
    return
  }
  if (
    !saved ||
    !acceptance?.blocked ||
    acceptance.ready ||
    result?.verdict !== 'winner' ||
    !result.unanimous ||
    result.winner !== acceptance.candidate
  )
    return
  const [change] = testedChanges(ticket, result)
  if (!change) return
  const { candidate, patch } = change
  const copy = saved.copies[candidate]
  if (!copy || copy.patch !== patch || copy.feedback.length) return
  saved.repair = {
    seed: patch,
    target: candidate,
    // Keep an infrastructure gap out of the engineering defect brief.
    finding: '',
    requiredCases: [...new Set([...(saved.repair?.requiredCases ?? []), ...copy.requiredCases])],
    rechecks: saved.repair?.rechecks ?? [],
    failedChecks: saved.repair?.failedChecks ?? [],
  }
  saved.copies[candidate] = { ...copy, submitted: true }
  saved.scope = draftScope(ticket, 'split', saved.repair, saved.copies)
  ;(ticket.attempts ??= []).push({
    stage: 'Verification',
    candidate,
    error: acceptance.summary,
    result,
  })
}

export function queue(state: ProductionState, ticket: Ticket, patch: string) {
  const result = ticket.result
  if (
    !result ||
    result.verdict === 'blocked' ||
    !(result.verdict === 'winner' ? result.patch === patch : result.alternatives?.includes(patch))
  )
    throw Error('Only a reviewed comparison can be queued. Drafts must be checked first.')
  if (ticket.productReviewRequired && reviewPhase(ticket) !== 'passed')
    throw Error('An independent product review is required before landing.')
  state.landing = enqueueLanding(state.landing, {
    id: ticket.id,
    title: ticket.title,
    base: ticket.base,
    verify: ticket.verify,
    budget: ticket.budget,
    audit: ticket.audit,
    patch,
  })
  delete ticket.drafts
  note(state, 'Ready for landing checks · ' + ticket.title, ticket.id)
}

function reconcile(state: ProductionState) {
  for (const ticket of state.tickets) {
    if (ticket.phase !== 'queued' || state.landing.queue.some((c) => c.id === ticket.id)) continue
    moveTicket(ticket, 'return')
    const failed = state.landing.history.find(
      (batch) =>
        batch.status === 'failed' &&
        batch.candidateIds.length === 1 &&
        batch.candidateIds[0] === ticket.id,
    )
    ticket.error = failed?.error ?? 'Removed from the landing queue.'
    note(state, ticket.error + ' · ' + ticket.title, ticket.id, {
      outcome: 'returned',
      failures: failureNames(failed?.checks ?? [], ticket.budget),
    })
  }
}

export type Assignment =
  { kind: 'research' | 'split' | 'browser'; item: Ticket } | { kind: 'instructions'; item: Trial }

// Apply against a private copy. An exception discards the whole event, including
// changes to the landing queue and ticket roster.
export function dispatch(
  state: ProductionState,
  action: ProductionAction,
  cwd: string,
  head: () => string,
): Assignment | undefined {
  if (action.type === 'intake' || action.type === 'steer') {
    if (teamMembers(action.crew).some((member) => state.staffing?.excluded.includes(member.id)))
      throw Error('The project team changed. Refresh before starting.')
  }
  switch (action.type) {
    case 'prioritizeTeam': {
      const included = teamMembers(action.crew).map((person) => person.id)
      const excluded = state.staffing?.excluded ?? []
      if (included.some((id) => excluded.includes(id)))
        throw Error('A specialist is off project. Review the team again.')
      state.staffing = { included, excluded }
      return
    }
    case 'staff':
      state.staffing = changeStaffing(state.staffing, action)
      return
    case 'skills': {
      const changed = skillKeys.filter((key) => state.skills[key] !== action.skills[key])
      if (!changed.length) throw Error('No new decision to save.')
      for (const key of changed) {
        const old = state.skills[key]
        if (old && !action.skills[key].startsWith(old + '\n'))
          throw Error('Test changes to existing decisions in Trials.')
      }
      state.skills = action.skills
      state.auditDue ??= Date.now() + week
      note(state, 'Saved decisions in ' + changed.map((k) => '/' + k).join(', '))
      return
    }
    case 'intake': {
      checkBrief(taskSkills(state.skills, action), action)
      const existing = activeClaim(state.tickets, action.claim)
      if (existing) {
        if (existing.boardIssue !== action.boardIssue)
          throw Error('This brief is already tracked under another issue.')
        if (!sameTarget(existing, action))
          throw Error(
            'This claim already has a different acceptance target. Review the original ticket.',
          )
        if (!sameRoster(existing, action))
          throw Error(
            'This claim already has different model assignments. Review the original ticket.',
          )
        const origin = action.origin && originStatus(existing, action.origin)
        if (origin === 'conflict')
          throw Error(
            'This ticket already references a different excerpt or session version. Review the original ticket.',
          )
        const newSource = !existing.sources.includes(action.source)
        if (
          (newSource && existing.sources.length >= 20) ||
          (origin === 'new' && (existing.origins?.length ?? 0) >= 20)
        )
          throw Error('This ticket has reached its source limit.')
        if (newSource) existing.sources.push(action.source)
        if (action.origin && origin === 'new') (existing.origins ??= []).push(action.origin)
        if (newSource || origin === 'new')
          note(state, 'Linked another report · ' + existing.title, existing.id)
        return
      }
      const { type, origin, start, ...fields } = action
      const ticket: Ticket = {
        ...(origin ? { origins: [origin] } : {}),
        ...fields,
        id: randomUUID(),
        base: head(),
        sources: [action.source],
        phase: 'backlog',
      }
      state.tickets.unshift(ticket)
      note(state, 'Added to backlog · ' + ticket.title, ticket.id)
      // Only a newly admitted ticket can spend this one-shot authorization.
      // A duplicate report, including one after a lost response, only links.
      if (start === 'compare')
        return dispatch(state, { type: 'research', id: ticket.id }, cwd, head)
      return
    }
    case 'trial': {
      checkBrief(state.skills)
      if (!oneRule(state.skills[action.skill], action.proposed))
        throw Error('Change one rule on a single line.')
      if (new Set(action.tasks.map((t) => duplicateKey(t.task))).size !== action.tasks.length)
        throw Error('Use each evaluation task once.')
      const { type, ...fields } = action
      const item: Trial = {
        ...fields,
        id: randomUUID(),
        base: head(),
        skills: { ...state.skills },
        results: [],
        phase: 'running',
      }
      state.trials.unshift(item)
      return { kind: 'instructions', item }
    }
    case 'review':
      recordReview(state)
      return
    case 'discard': {
      const trial = find(state.trials, action.id)
      if (trial.phase !== 'won') throw Error('Choose a winning edit awaiting a decision.')
      moveTrial(trial, 'discard')
      note(state, 'Declined the winning change to /' + trial.skill, trial.id, {
        outcome: 'discarded',
      })
      return
    }
    case 'adopt': {
      const trial = find(state.trials, action.id)
      if (!trialWon(trial) || !sameSkills(trial.skills, state.skills) || trial.base !== head())
        throw Error('A winning comparison on the current skills and commit is required.')
      moveTrial(trial, 'adopt')
      state.skills[trial.skill] = trial.proposed
      note(state, 'Adopted the winning change to /' + trial.skill, trial.id, { outcome: 'adopted' })
      return
    }
    case 'reject': {
      const ticket = find(state.tickets, action.id)
      moveTicket(ticket, 'reject')
      delete ticket.drafts
      note(state, 'Declined · ' + ticket.title, ticket.id)
      return
    }
    case 'choose': {
      const ticket = find(state.tickets, action.id)
      const patch = ticket.result?.alternatives?.[action.winner]
      if (!patch || ticket.result?.verdict !== 'tie' || head() !== ticket.base)
        throw Error('Choose a passing patch from the current comparison.')
      moveTicket(ticket, 'choose')
      note(
        state,
        sharedPatch(ticket.result)
          ? 'Operator selected the shared patch'
          : 'Operator selected candidate ' + (action.winner === 0 ? 'A' : 'B'),
        ticket.id,
      )
      queue(state, ticket, patch)
      return
    }
    case 'steer': {
      const current = find(state.tickets, action.id)
      const changes = action.changes.trim()
      if (!current.conversational || !changes || stopRequest(changes) || current.base !== head())
        throw Error('Refresh the current goal before changing the brief.')
      let item = current
      if (current.phase === 'queued') {
        const { landing } = state
        const direct =
          current.approval &&
          current.approval.commit === action.commit &&
          eligibleForApproval(state, current)
        const batch =
          !current.approval &&
          current.boardSnapshot &&
          action.revisedBrief &&
          landing.phase === 'ready' &&
          landing.tip &&
          landing.tip === action.commit &&
          landing.passed.includes(current.id)
        const candidate = landing.queue.find((c) => c.id === current.id)
        if ((!direct && !batch) || !candidate)
          throw Error('This version is no longer available to revise.')
        if (batch) requireHead(cwd, landing.base, landing.branch)
        // Retire the combined commit and its checks. Only the changed issue
        // returns to research. Peers keep their reviewed patches in FIFO order.
        const queue = landing.queue.filter((c) => c.id !== current.id)
        state.landing = {
          ...createLanding(),
          history: landing.history,
          returned: [...landing.returned, candidate],
          queue,
          base: queue.length ? landing.base : '',
          branch: queue.length ? landing.branch : null,
        }
        moveTicket(current, 'return')
        delete current.approval
        const next = dispatch(state, { type: 'retry', id: current.id }, cwd, head)
        if (next?.kind !== 'research') throw Error('Could not restart the changed goal.')
        item = next.item
      } else {
        if (action.commit) throw Error('That version was already replaced.')
        moveTicket(item, 'redirect')
        if (item.research)
          (item.attempts ??= []).push({
            stage: 'research',
            error: 'Superseded by requested changes.',
            result: item.research,
          })
        delete item.research
        delete item.observation
        delete item.plan
        delete item.pendingBrowser
        delete item.productReview
        delete item.result
        delete item.acceptance
      }
      delete item.drafts
      if (action.crew) item.crew = action.crew
      // Only the explicit revision form can replace the original agreement.
      if (action.revisedBrief) item.boardSnapshot = action.revisedBrief
      ;(item.clarifications ??= []).push({ question: 'Requested changes', answer: changes })
      note(state, 'Updated the brief and restarted verification · ' + item.title, item.id)
      return { kind: 'research', item }
    }
    case 'answer':
    case 'resume':
    case 'retry':
    case 'research':
    case 'build': {
      const trial = state.trials.find((t) => t.id === action.id)
      if (trial && action.type === 'retry') {
        if (!sameSkills(state.skills, trial.skills) || trial.base !== head())
          throw Error('Start a new comparison on the current commit and skills.')
        moveTrial(trial, 'retry')
        return { kind: 'instructions', item: trial }
      }
      let item = find(state.tickets, action.id)
      const context = taskSkills(state.skills, item)
      const base = head()
      if (action.type === 'resume' || item.phase === 'paused') {
        if (action.type !== 'resume' || item.phase !== 'paused' || !item.pausedFrom)
          throw Error('Refresh the session before resuming.')
        if (item.base !== base || !item.skills || !sameSkills(context, item.skills))
          throw Error(
            'The commit or project decisions changed. Stop this paused session and retry against the current project.',
          )
      }
      if (action.type === 'retry' && item.phase === 'returned') {
        if (state.tickets.some((t) => t.previous === item.id))
          throw Error('This correction already has a ticket.')
        if (activeClaim(state.tickets, item.claim))
          throw Error('This claim already has an active comparison. Open the existing goal.')
        const {
          title,
          claim,
          source,
          sources,
          goal,
          principle,
          verify,
          models,
          id,
          audit,
          budget,
        } = item
        item = {
          title,
          claim,
          source,
          sources: [...sources],
          origins: item.origins?.slice(),
          clarifications: item.clarifications?.slice(),
          conversational: item.conversational,
          independentSessions: item.independentSessions,
          boardIssue: item.boardIssue,
          boardSnapshot: item.boardSnapshot,
          crew: item.crew,
          goal,
          principle,
          verify,
          models,
          id: randomUUID(),
          phase: 'backlog',
          audit,
          budget,
          previous: id,
          base,
        }
        state.tickets.unshift(item)
        note(state, 'Opened a correction after landing checks · ' + title, item.id)
        moveTicket(item, 'research')
      } else if (action.type === 'answer') {
        if (!action.question || leadQuestion(item) !== action.question)
          throw Error('This question is no longer open. Refresh the conversation.')
        if (base !== item.base || !item.skills || !sameSkills(item.skills, context))
          throw Error('Project context changed. Retry research before answering.')
        if (!action.answer.trim() || stopRequest(action.answer))
          throw Error('Enter a reply or stop the goal.')
        ;(item.clarifications ??= []).push({
          question: action.question,
          answer: action.answer.trim(),
        })
        note(state, 'Answered the Lead · ' + item.title, item.id)
        moveTicket(item, 'restart')
      } else if (action.type === 'build') {
        if (
          !item.research ||
          item.research.verdict === 'blocked' ||
          !item.plan ||
          !item.observation
        )
          throw Error('Complete prototype verification before building.')
        if (base !== item.base || !item.skills || !sameSkills(item.skills, context))
          throw Error('The commit or skills changed. Retry research before building.')
        moveTicket(item, 'build')
        delete item.drafts
        return { kind: 'split', item }
      } else if (action.type === 'retry' || action.type === 'resume') {
        const current = item.base === base && item.skills && sameSkills(context, item.skills)
        if (current && item.phase === 'decision')
          throw Error('Save the missing decision or use the current research.')
        if (item.pendingBrowser) {
          if (!current) throw Error('Project changed. Start a fresh goal to check the new version.')
          moveTicket(item, 'resume')
          delete item.drafts
          return { kind: 'browser', item }
        }
        if (
          current &&
          item.pausedFrom !== 'researching' &&
          item.research &&
          item.research.verdict !== 'blocked'
        ) {
          moveTicket(item, 'resume')
          recoverSubmission(item)
          delete item.qaBrowser
          delete item.result
          delete item.acceptance
          delete item.productReview
          return { kind: 'split', item }
        }
        moveTicket(item, 'restart')
      } else moveTicket(item, 'research')
      checkBrief(context, item)
      item.base = base
      item.skills = { ...context }
      if (action.type === 'retry' || action.type === 'resume') compatibleDrafts(item, 'research')
      else delete item.drafts
      if (item.research) {
        const attempts = (item.attempts ??= [])
        attempts.push({
          stage: 'research',
          error: 'Superseded after the commit or project decisions changed.',
          result: item.research,
        })
      }
      delete item.research
      delete item.observation
      delete item.plan
      return { kind: 'research', item }
    }
    case 'prepare':
      state.landing = prepareLanding(cwd, state.landing)
      break
    case 'receipt':
      state.landing = recordLanding(cwd, state.landing, action.receipt, action.trusted)
      break
    case 'cancelLanding':
      state.landing = cancelLanding(state.landing)
      break
    case 'confirm': {
      const { passed } = state.landing
      state.landing = confirmLanded(cwd, state.landing, action.commit)
      for (const id of passed) {
        moveTicket(find(state.tickets, id), 'land')
        note(state, 'Confirmed the operator’s local fast-forward to ' + action.commit, id, {
          outcome: 'landed',
        })
      }
      return
    }
    default:
      throw Error('This action requires a different workflow state.')
  }
  reconcile(state)
  note(state, 'Landing · ' + state.landing.phase)
}
