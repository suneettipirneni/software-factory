import { sourcePosts, fromTask } from './origins'
import {
  ArrowRight,
  GitMerge,
  MessagesSquare,
  SquareCheck,
  GitCompare,
  Settings2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { TeamPost } from '../../shared/contracts'
import { sessionCode } from '../../shared/sessionCode'
import type { Ticket } from '../../shared/production/contracts'
import type { Task } from '../tasks/types'
import { useProjectWork } from '../production/ProjectWork'
import { TicketView } from '../production/Proof'
import { complete } from '../production/Interview'
import { GoalTemplates } from './GoalNavigator'
import { Portrait } from '../workspace/Crew'
import type { ComponentProps } from 'react'
import '../production/production.css'
import './comparisonGoal.css'

export function GoalStart({
  disabled,
  create,
  start,
}: ComponentProps<typeof GoalTemplates> & { start: () => void }) {
  const { desk, openSkills } = useProjectWork()
  const ready = desk.data && complete(desk.data.skills)
  return (
    <section className="goal-start">
      <div className="goal-map" aria-hidden="true">
        <svg viewBox="0 0 420 124" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M34 62H71 C100 62 94 30 124 30H292 C322 30 316 62 346 62H386" />
          <path d="M71 62 C100 62 94 94 124 94H292 C322 94 316 62 346 62" />
          <path
            strokeDasharray="3 5"
            d="M160 30 C210 30 210 94 260 94M160 94 C210 94 210 30 260 30"
          />
          <circle cx="72" cy="62" r="3" fill="currentColor" />
          <circle cx="345" cy="62" r="3" fill="currentColor" />
        </svg>
        <span>
          <Portrait name="Lead" />
        </span>
        <span>
          <Portrait name="Builder" />
        </span>
        <span>
          <Portrait name="Builder" />
        </span>
        <span>
          <Portrait name="Reviewer" />
        </span>
        <span>
          <Portrait name="Reviewer" />
        </span>
        <span>
          <GitMerge />
        </span>
      </div>
      <h2>What should change?</h2>
      <p>
        Give your team a goal and a test. Run a team pipeline or compare two independent builds with
        blind review.
      </p>
      {!!desk.data && (
        <Button onClick={ready ? start : openSkills}>
          {ready ? <GitCompare /> : <Settings2 />}
          {ready ? 'Compare builds' : 'Set up project skills'}
          <ArrowRight />
        </Button>
      )}
      <div className="goal-starters">
        <h3>Start from a template</h3>
        <GoalTemplates create={create} disabled={disabled} />
      </div>
    </section>
  )
}

export function ComparisonGoal({
  ticket,
  posts,
  showPost,
  tasks,
  show,
  pick,
}: {
  ticket: Ticket
  posts: TeamPost[]
  showPost: (p: TeamPost) => void
  tasks: Task[]
  show: (t: Task) => void
  pick: (id: string) => void
}) {
  const { desk, run, openLanding, openSkills } = useProjectWork()
  const successor = desk.data?.tickets.find((t) => t.previous === ticket.id)
  const threads = sourcePosts(ticket, posts, desk.project)
  const sessions = tasks.filter((t) => fromTask(ticket, t, desk.project))
  return (
    <div className="production goal-work">
      <fieldset disabled={desk.phase === 'writing'}>
        <TicketView
          key={ticket.phase}
          corrected={!!successor}
          ticket={ticket}
          run={async (action) => {
            const result = await run(action)
            if (action.type === 'retry' && ticket.phase === 'returned') {
              const correction = result?.tickets.find((t) => t.previous === ticket.id)
              if (correction) pick(correction.id)
            }
          }}
          visit={(s) => (s === 'Skills' ? openSkills() : openLanding())}
        />
        <div className="prod-row mt-3">
          {threads.map((p) => (
            <Button key={p.id} variant="ghost" size="sm" onClick={() => showPost(p)}>
              <MessagesSquare />
              Open source thread · {p.channel}
            </Button>
          ))}
          {sessions.map((t) => (
            <Button key={t.id} variant="ghost" size="sm" onClick={() => show(t)}>
              <SquareCheck />
              Open {sessionCode(t.id)}
            </Button>
          ))}
          {successor && (
            <Button variant="outline" size="sm" onClick={() => pick(successor.id)}>
              Open correction
              <ArrowRight />
            </Button>
          )}
          {ticket.previous && (
            <Button variant="ghost" size="sm" onClick={() => pick(ticket.previous!)}>
              Original evidence
              <ArrowRight />
            </Button>
          )}
        </div>
      </fieldset>
    </div>
  )
}
