import { agentRole } from './pipelines.ts'
import type { RecordItem } from './contracts.ts'

// Public bios are deliberately independent of the agent's private instructions.
const bios: Record<string, string> = {
  'Desktop engineer':
    'I connect the interface to the operating system. I check that the packaged app opens the right workspace, handles permissions and restores your work after a restart.',
  'Frontend engineer':
    'I build the screens you interact with and make the little things, like focus and loading states, feel right.',
  'Accessibility reviewer':
    'I look for places where a keyboard, a screen reader or a larger font changes what someone can do.',
  'Browser tester':
    'I walk through real flows in the browser and find the shortest way to reproduce a glitch.',
  'Product manager':
    'I turn a rough idea into a small first release and help decide what can wait.',
  'Backend engineer':
    'I build APIs and data models, and I think through what happens when requests arrive twice.',
  'Security reviewer':
    'I check who can see or change data and where the product needs clearer permission boundaries.',
  'API tester':
    'I check the promises an API makes, especially when data is missing, late or unexpected.',
  'Engineering manager':
    'I break work into clear assignments, bring in the right people and help the team get unstuck.',
  'Delivery manager':
    'I keep track of dependencies and make sure the next handoff has everything it needs.',
  'Design manager':
    'I help the team settle on a design direction and keep the experience consistent across screens.',
  'QA manager':
    'I plan how we’ll know a change works and follow up when a test and a real user journey disagree.',
  'Platform engineering manager':
    'I coordinate the work behind builds, infrastructure and dependable releases.',
  'Product designer':
    'I sketch competing approaches and simplify the path from an idea to a working interaction.',
  'Mobile engineer':
    'I build for small screens, touch gestures and the interruptions that happen on a phone.',
  'Platform engineer':
    'I work on build tools and infrastructure so a fresh checkout behaves like the rest of the team expects.',
  'Data engineer':
    'I turn raw records into reliable datasets and check that updates preserve their meaning.',
  'Full-stack engineer':
    'I trace a feature from the interface to the database and connect the pieces.',
  'Performance engineer':
    'I measure where time goes on real workloads and check whether a change made the experience faster.',
  'Mobile reviewer':
    'I look at the details that show up on a device, from thumb reach to recovering after an interruption.',
  'Test automation engineer':
    'I turn hard-to-repeat bugs into checks that catch the next regression.',
  Lead: 'I help define the goal, coordinate the work and resolve blockers.',
  Builder:
    'I turn the brief into working software and check how it behaves when something goes wrong.',
  Reviewer: 'I give a change a second look and call out concrete risks before it ships.',
  Tester: 'I try the tricky paths, reproduce failures and check that the fix holds.',
}
export function profileInfo(
  person: Pick<RecordItem, 'id' | 'name' | 'role' | 'jobTitle' | 'expertise'>,
  skills: string[] = [],
) {
  const role = agentRole(person)
  const title = person.jobTitle || role
  const expertise = [...new Set([...(person.expertise ?? []), ...skills])]
  const description = Object.hasOwn(bios, title) ? bios[title] : bios[role]
  return { name: person.name, role, title, description, expertise }
}

const responsibilities: Record<string, string> = {
  Lead: 'Bring me a rough idea or a decision the team is stuck on. I’ll clarify the outcome, find the right specialist and explain the tradeoffs before we commit.',
  Builder:
    'I start with the smallest example that shows the problem, follow it through the code, then hand off a working change with the checks I ran and any open risks.',
  Reviewer:
    'I try to disprove the assumptions behind a change. When something breaks, I report the steps, what I expected and what actually happened so the author can reproduce it.',
  Tester:
    'I test the whole journey, including interruptions and retries. When I find a problem, I narrow it down to a repeatable example and check the fix independently.',
}
import type { Ticket } from './production/contracts.ts'
import { installed, type Skill } from './production/training.ts'

type PublicPerson = Parameters<typeof profileInfo>[0]
export function publicProfile(person: PublicPerson, skills?: Skill[], tickets: Ticket[] = []) {
  const training = installed(skills, person.id).map(({ name, scope }) => ({ name, scope }))
  const bio = profileInfo(
    person,
    training.map((s) => s.name),
  )
  const contributions = tickets
    .flatMap((ticket) => {
      const row =
        ticket.worklog?.findLast(
          (r) =>
            r.agent === person.id && ['finding', 'handoff', 'blocked', 'reply'].includes(r.kind),
        ) ??
        ticket.worklog?.findLast(
          (r) => r.agent === person.id && ['passed', 'failed'].includes(r.kind),
        )
      if (!row) return []
      const { at, stage, text } = row
      return [{ id: ticket.id, title: ticket.title, issue: ticket.boardIssue, at, stage, text }]
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, 3)
  return { ...bio, approach: responsibilities[bio.role], training, contributions }
}
export function workingOn(tickets: Ticket[], id: string) {
  return tickets.some(
    (t) => (t.phase === 'researching' || t.phase === 'building') && t.turn?.agents.includes(id),
  )
}
