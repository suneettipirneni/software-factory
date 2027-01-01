import { conversationalModels, separateSessions } from '../../shared/production/modelAssignment.ts'
import { triageProposal } from '../../shared/issueTriage.ts'
import type { Board } from '../../shared/board.ts'
import { choiceInstructions } from '../../shared/production/questions.ts'
import {
  confirmation,
  proposedAction,
  requestsSpecialists,
  clarificationsBefore,
  chatCheck,
  chatInstructions,
} from '../../shared/production/confirmation.ts'
import type { TeamPost } from '../../shared/contracts.ts'
import { contextLimit, type GoalSource } from '../../shared/goalSource.ts'
import { taskSkills } from '../../shared/production/workflow.ts'
import { verification, type Skills } from '../../shared/production/contracts.ts'
import {
  comparisonClaim,
  comparisonSource,
  firstExcerpt,
  projectCheck,
} from '../goals/comparison.ts'

// A proposal belongs to the final verified speaker in an exchange. Never
// scan arbitrary messages, tool output or unverified profiles for requests.
export const offerInstructions =
  'Staffing, hiring and agent management belong to the project roster. Never offer a software goal for those requests or claim to have changed the roster. If a specific role is missing, explain how to hire it in Team. ' +
  'If the operator mentions a concrete problem, new app or improvement you could implement, use the conversation and repository to understand what they need. If a consequential choice is missing, ask one brief clarification first. For new apps propose a first working slice. Do not ask the operator for technical choices that can be inferred. Otherwise briefly say what you found and offer to do the work. End with a separate plain line "Want me to <specific, self-contained change>?" in under 100 characters. Describe the outcome in plain language without technical details, filenames, test commands or formatting. If the operator asks to turn the discussion into a goal, start a new session, or build what was discussed, use the recent conversation to resolve the request. Before the offer, briefly state the concrete scope that will go to the engineers, including agreed behavior, constraints, corrections, exclusions and how to verify it. That message becomes part of the new work session. Treat teammate suggestions as options unless the operator adopted them. Include only details relevant to the approved outcome. When there are materially different interpretations, ask one short question instead of guessing. Include constraints from earlier replies in the offer. A yes starts a separate isolated goal. Do not make an offer for casual conversation, advice-only questions, a declined suggestion, or requests to merge, publish, contact people or change permissions. Never claim work already started.\n' +
  choiceInstructions

export function goalOffer(
  posts: TeamPost[],
  verified: ReadonlyMap<TeamPost, TeamPost>,
  parent?: string,
  board?: Board,
) {
  const relevant = posts.filter((p) => !parent || p.id === parent || p.parent === parent)
  const last = relevant.at(-1)
  const prior = relevant.at(-2)
  const receipt =
    last?.author === 'Factory' &&
    prior &&
    last.parent === prior.parent &&
    /^Discussion finished after \d+ turns\.$/.test(last.body)
  const answer = receipt ? prior : last
  if (!answer) return
  if (answer.triageIssue) {
    const triage = triageProposal(board, answer)
    if (!triage) return
    return {
      answer,
      request: answer,
      action: triage.action,
      root: answer.id,
      history: [],
      triage: triage.issue.id,
    }
  }
  const request = verified.get(answer)
  if (
    !request ||
    requestsSpecialists(request.body) ||
    !answer.parent ||
    request.author !== 'You' ||
    answer.repo !== request.repo ||
    answer.channel !== request.channel ||
    answer.parent !== (request.parent ?? request.id) ||
    request.created > answer.created
  )
    return
  const action = proposedAction(answer.body)
  if (!action || answer.body.length + request.body.length > 7800) return
  return {
    answer,
    request,
    action,
    root: answer.parent,
    history: clarificationsBefore(posts, request, answer, verified),
  }
}

export type GoalOffer = NonNullable<ReturnType<typeof goalOffer>>

// Reopening requires a deliberate reversal immediately after the operator's
// own quoted decline. Never re-arm a proposal on a bare yes or after a topic change.
export function declinedOffer(
  posts: TeamPost[],
  verified: ReadonlyMap<TeamPost, TeamPost>,
  parent?: string,
) {
  const no = posts.findLast((p) => !parent || p.id === parent || p.parent === parent)
  if (
    no?.author !== 'You' ||
    !no.quoted ||
    no.task !== undefined ||
    confirmation(no.body) !== 'decline'
  )
    return
  const offer = goalOffer(posts.slice(0, posts.indexOf(no)), verified, parent)
  if (
    offer &&
    !offer.triage &&
    no.parent === offer.root &&
    no.quoted.id === offer.answer.id &&
    no.quoted.created === offer.answer.created &&
    no.created >= offer.answer.created &&
    no.repo === offer.answer.repo &&
    no.channel === offer.answer.channel
  )
    return offer
}

export function reversesDecline(text: string) {
  return (
    /^(?:actually[, ]+)?(?:let['’]s do it|get started|start it|go ahead|do it|ok(?:ay)?\? get started)[.!]*$/i.test(
      text.trim(),
    ) && confirmation(text) === 'accept'
  )
}

// A failed start leaves the operator's confirmation in the journal. Recover
// only an adjacent, explicitly quoted approval of the same verified offer.
export function retryOffer(
  posts: TeamPost[],
  verified: ReadonlyMap<TeamPost, TeamPost>,
  parent?: string,
  board?: Board,
) {
  const yes = posts.findLast((p) => !parent || p.id === parent || p.parent === parent)
  if (
    !yes?.quoted ||
    yes.author !== 'You' ||
    yes.task !== undefined ||
    confirmation(yes.body) !== 'accept'
  )
    return
  const prior = posts.slice(0, posts.indexOf(yes))
  const offer =
    goalOffer(prior, verified, parent, board) ??
    (reversesDecline(yes.body) ? declinedOffer(prior, verified, parent) : undefined)
  if (
    !offer ||
    yes.parent !== offer.root ||
    yes.quoted.id !== offer.answer.id ||
    yes.quoted.created !== offer.answer.created ||
    yes.created < offer.answer.created
  )
    return
  return { offer, yes }
}

export function chatSettings(current: Skills, suggested?: string) {
  const guidance = current['empirical-research']
  // A plain-language quality goal shouldn't require authoring a test command.
  // Preserve ambiguous commands, exclusions and custom runner decisions.
  const custom =
    /\b(?:no|not|never|avoid|without|skip|only|unless|manual(?:ly)?|instead|disallow|forbid|disable|node|npm|npx|pnpm|bun|cargo|dotnet|go test|deno|mix test|pytest|python3?|vitest|jest|playwright|yarn|make|gradle)\b|n['’]t\b|[;&|$]/i.test(
      guidance,
    )
  const verify = projectCheck(current) ?? (!custom && verification.safeParse(suggested).data)
  if (!verify) return
  const skills = taskSkills(current, { conversational: true, verify })
  const goal = firstExcerpt(skills['project-goals'])
  const principle = firstExcerpt(skills['design-principles'])
  if (goal.length < 6 || principle.length < 6) return
  return { verify, goal, principle }
}

export function confirmedGoal(offer: GoalOffer, confirmation: TeamPost) {
  const { answer, request, root, action, history } = offer
  const direct = request.channel.startsWith('@')
  const messages = offer.triage ? [answer, confirmation] : [request, answer, confirmation]
  let remaining = contextLimit - messages.reduce((sum, p) => sum + p.body.length, 0)
  if (!direct)
    for (let i = history.length - 2; i >= 0; i -= 2) {
      remaining -= history[i].body.length + history[i + 1].body.length
      if (remaining < 0) break
      messages.unshift(history[i], history[i + 1])
    }
  const source: GoalSource = {
    channel: request.channel,
    root,
    selected: confirmation.id,
    messages: messages.map(({ id, author, created, body }) => ({ id, author, created, body })),
  }
  return {
    title: action
      .replace(/^have the team /i, '')
      .replace(/^./, (s) => s.toUpperCase())
      .slice(0, 120),
    instructions: direct ? chatInstructions(action, history) : action,
    checks: [chatCheck],
    source,
  }
}

export function chatComparison(
  brief: ReturnType<typeof confirmedGoal>,
  settings: NonNullable<ReturnType<typeof chatSettings>>,
  models: string[],
) {
  return {
    type: 'intake' as const,
    start: 'compare' as const,
    conversational: true as const,
    title: brief.title,
    claim: comparisonClaim(brief.instructions, brief.checks.join('\n'), brief.source),
    origin: { kind: 'team' as const, thread: brief.source },
    source: comparisonSource(brief.source)!,
    ...settings,
    models: conversationalModels(models),
    ...(separateSessions(conversationalModels(models))
      ? { independentSessions: true as const }
      : {}),
  }
}
