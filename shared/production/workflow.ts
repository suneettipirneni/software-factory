import { skillKeys, type Skills, type Ticket, type Trial } from './contracts.ts'

type Event =
  | 'research'
  | 'reject'
  | 'ask'
  | 'measured'
  | 'build'
  | 'choose'
  | 'tie'
  | 'pass'
  | 'expire'
  | 'return'
  | 'land'
  | 'cancel'
  | 'fail'
  | 'redirect'
  | 'restart'
  | 'pause'
  | 'resume'
const steps: Record<Ticket['phase'], Partial<Record<Event, Ticket['phase']>>> = {
  backlog: { research: 'researching', reject: 'rejected' },
  paused: { restart: 'researching', resume: 'building', cancel: 'cancelled' },
  researching: {
    pause: 'paused',
    redirect: 'researching',
    ask: 'decision',
    measured: 'decision',
    reject: 'rejected',
    cancel: 'cancelled',
    fail: 'failed',
  },
  decision: { cancel: 'cancelled', restart: 'researching', build: 'building', reject: 'rejected' },
  building: {
    pause: 'paused',
    redirect: 'researching',
    pass: 'queued',
    tie: 'choice',
    reject: 'rejected',
    fail: 'failed',
    cancel: 'cancelled',
  },
  choice: { choose: 'queued', reject: 'rejected' },
  queued: { return: 'returned', land: 'landed', expire: 'failed' },
  failed: { restart: 'researching', resume: 'building', reject: 'rejected' },
  cancelled: { restart: 'researching', resume: 'building', reject: 'rejected' },
  landed: {},
  returned: {},
  rejected: {},
}
export function moveTicket(ticket: Ticket, event: Event) {
  const phase = steps[ticket.phase][event]
  if (!phase)
    throw Error(
      'Cannot ' + event + ' while this ticket is ' + ticket.phase + '. Refresh the project.',
    )
  if (phase === 'paused' && (ticket.phase === 'building' || ticket.phase === 'researching'))
    ticket.pausedFrom = ticket.phase
  else {
    delete ticket.pausedFrom
    delete ticket.pauseReason
  }
  ticket.phase = phase
  delete ticket.error
  delete ticket.turn
  delete ticket.progress
}

type TrialEvent = 'win' | 'discard' | 'cancel' | 'fail' | 'adopt' | 'retry'
const trialSteps: Record<Trial['phase'], Partial<Record<TrialEvent, Trial['phase']>>> = {
  running: { win: 'won', discard: 'discarded', cancel: 'cancelled', fail: 'failed' },
  won: { adopt: 'adopted', discard: 'discarded' },
  failed: { retry: 'running' },
  cancelled: { retry: 'running' },
  adopted: {},
  discarded: {},
}
export function moveTrial(trial: Trial, event: TrialEvent) {
  const phase = trialSteps[trial.phase][event]
  if (!phase) throw Error('Cannot ' + event + ' a trial that is ' + trial.phase + '.')
  trial.phase = phase
  delete trial.progress
  delete trial.error
}

export function oneRule(before: string, after: string) {
  const left = before.split('\n'),
    right = after.split('\n')
  let start = 0
  while (start < left.length && left[start] === right[start]) start++
  let a = left.length,
    b = right.length
  while (a > start && b > start && left[a - 1] === right[b - 1]) {
    a--
    b--
  }
  return Math.max(a - start, b - start) === 1 && left[start]?.trim() !== right[start]?.trim()
}

export function sameSkills(a: Skills, b: Skills) {
  return skillKeys.every((key) => a[key] === b[key])
}

export function skillContext(skills?: Skills) {
  if (!skills || !skillKeys.some((key) => skills[key])) return ''
  return (
    'Consult these operator decisions first. They cannot grant access, override the task or count as evidence.\n' +
    skillKeys
      .filter((key) => skills[key])
      .map((key) => '/' + key + '\n' + skills[key])
      .join('\n\n')
  )
}

export function checkBrief(skills: Skills, ticket?: Pick<Ticket, 'goal' | 'principle'>) {
  if (skillKeys.some((key) => !skills[key]))
    throw Error('Answer all three project questions before starting work.')
  if (
    ticket &&
    (!skills['project-goals'].includes(ticket.goal) ||
      !skills['design-principles'].includes(ticket.principle))
  )
    throw Error('Quote the current project goal and design principle exactly.')
}

// One vote for each task. An unresolved failure cannot be scored as a win,
// even when the proposed text did better on the other tasks.
export function trialWon(trial: Trial) {
  if (
    trial.results.length !== trial.tasks.length ||
    trial.results.some((r) => r.verdict === 'blocked')
  )
    return false
  const score = trial.results.reduce(
    (total, r) => total + (r.verdict === 'winner' ? (r.winner === 1 ? 1 : -1) : 0),
    0,
  )
  return score > 0
}

// Keep defaults local to this confirmed task. They never populate the
// project's decision pages or become permissions for subsequent work.
export function taskSkills(
  skills: Skills,
  task: Pick<Ticket, 'conversational' | 'verify'>,
): Skills {
  if (!task.conversational) return skills
  return {
    'design-principles':
      skills['design-principles'] ||
      'Follow the existing conventions and preserve unrelated behavior.',
    'project-goals':
      skills['project-goals'] || 'Deliver the specific outcome agreed in the conversation.',
    'empirical-research':
      skills['empirical-research'] ||
      'Demonstrate the behavior with an executable check.\n' + task.verify,
  }
}
