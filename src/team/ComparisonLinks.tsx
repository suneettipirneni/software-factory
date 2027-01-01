import { hasTeamSession } from '../tasks/teamSessions'
import { ActivityControls } from './WorkMessageRow'
import type { ActivityFilter } from './workMessages'
import { useBoard } from '../board/useBoard'
import { QaBrowser } from '../production/QaBrowser'
import { AssignedTeam } from './AssignedTeam'
import { Button } from '@/components/ui/button'
import { SignOff } from '../production/SignOff'
import { leadQuestion } from '../../shared/production/contracts'
import { Clarifications } from '../production/Clarifications'
import type { TeamPost } from '../../shared/contracts'
import { ArrowUpRight, GitCompareArrows } from 'lucide-react'
import { useProjectWork } from '../production/ProjectWork'
import type { ComparisonLink } from './comparisonThreads'

export function ComparisonLinks({
  links,
  replying,
  issueRoom,
  filter,
  change,
  openThread,
}: {
  links?: ComparisonLink[]
  replying?: string
  issueRoom?: boolean
  filter?: ActivityFilter
  change: (filter: ActivityFilter) => void
  openThread?: (post: TeamPost) => void
}) {
  const { openSession, openTicket, openLanding, desk, run } = useProjectWork()
  const planning = useBoard()
  if (!links?.length) return null
  return (
    <div
      className={'my-2 grid grid-cols-1 min-w-0 gap-1 ' + (issueRoom ? 'max-w-3xl' : 'max-w-lg')}
    >
      {links.map(({ ticket, label, detail, decision, post, managerReview }) => (
        <div key={ticket.id} className="grid grid-cols-1 min-w-0 gap-2">
          <Clarifications ticket={ticket} />
          <button
            type="button"
            className="group flex w-full min-w-0 items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() =>
              leadQuestion(ticket) && openThread
                ? openThread(post)
                : decision?.kind === 'landing'
                  ? openLanding()
                  : openTicket(ticket.id)
            }
          >
            <GitCompareArrows aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="grid grid-cols-1 min-w-0 flex-1 gap-1">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <strong
                  className="line-clamp-2 min-w-0 text-[13px] font-medium wrap-anywhere"
                  title={ticket.title}
                >
                  {ticket.title}
                </strong>
                <span
                  aria-live="polite"
                  className={decision ? 'text-amber-300' : 'text-muted-foreground'}
                >
                  {label}
                </span>
              </span>
              {!leadQuestion(ticket) && (
                <span
                  className={
                    managerReview
                      ? 'text-muted-foreground wrap-anywhere'
                      : 'line-clamp-2 text-muted-foreground wrap-anywhere'
                  }
                >
                  {detail}
                </span>
              )}
              {leadQuestion(ticket) && ticket.id !== replying && (
                <span className="wrap-anywhere">
                  {ticket.crew?.lead?.name ?? 'Lead'} · {detail}
                </span>
              )}
            </span>
            <ArrowUpRight
              aria-hidden
              className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground"
            />
          </button>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-wrap gap-x-2 items-center">
              {planning.board?.issues
                .filter((i) => i.ticket === ticket.id)
                .map((i) => (
                  <Button
                    key={i.id}
                    type="button"
                    size="xs"
                    variant="link"
                    onClick={() => planning.open(i.id)}
                  >
                    {i.id}
                  </Button>
                ))}
              {!issueRoom && hasTeamSession(ticket) && (
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  onClick={() => openSession(ticket.id)}
                >
                  Open session
                </Button>
              )}
              <AssignedTeam crew={ticket.crew} active={ticket.turn?.agents} />
            </div>

            {ticket.conversational &&
              !managerReview &&
              (ticket.phase === 'failed' || ticket.phase === 'cancelled') &&
              !desk.data?.tickets.some((t) => t.approval) && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={desk.phase === 'writing'}
                  onClick={() => run({ type: 'retry', id: ticket.id })}
                >
                  {ticket.pendingBrowser
                    ? 'Recheck browser'
                    : ticket.phase === 'failed'
                      ? 'Retry work'
                      : 'Resume work'}
                </Button>
              )}
            {ticket.conversational &&
              (ticket.phase === 'researching' || ticket.phase === 'building') && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={desk.phase === 'writing'}
                  onClick={() => run({ type: 'cancel', id: ticket.id })}
                >
                  Stop work
                </Button>
              )}
          </div>
          {managerReview && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="min-w-40 flex-1">
                Work stopped.{' '}
                {ticket.error ===
                'The isolated Codex turn failed. Check the Factory login and model selection.'
                  ? 'The agent stopped before verification finished. The cause is unknown.'
                  : 'Verification is incomplete.'}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={
                  desk.phase === 'writing' ||
                  desk.data?.tickets.some(
                    (t) => t.approval || t.phase === 'researching' || t.phase === 'building',
                  )
                }
                onClick={() => run({ type: 'retry', id: ticket.id })}
              >
                Resume verification
              </Button>
            </div>
          )}
          {!issueRoom && <ActivityControls ticket={ticket} filter={filter} change={change} />}
          {ticket.qaBrowser && <QaBrowser ticket={ticket} inline />}
          {(ticket.approval || ticket.handover) && <SignOff ticket={ticket} />}
        </div>
      ))}
    </div>
  )
}
