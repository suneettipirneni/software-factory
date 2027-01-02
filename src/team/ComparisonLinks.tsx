import { pausedGuidance } from '../../shared/production/runnerGuidance'
import { hasTeamSession } from '../tasks/teamSessions'
import { ActivityControls } from './WorkMessageRow'
import { workLabel, type ActivityFilter } from './workMessages'
import { useBoard } from '../board/useBoard'
import { QaBrowser } from '../production/QaBrowser'
import { AssignedTeam } from './AssignedTeam'
import { Button, Pressable } from '@/components/ui/button'
import { SignOff } from '../production/SignOff'
import { leadQuestion } from '../../shared/production/contracts'
import { Clarifications } from '../production/Clarifications'
import type { TeamPost } from '../../shared/contracts'
import { ArrowUpRight, GitCompareArrows } from 'lucide-react'
import { useProjectWork } from '../production/ProjectWork'
import type { ComparisonLink } from './comparisonThreads'

export function BrowserPreviews({ ticket }: { ticket: ComparisonLink['ticket'] }) {
  if (!ticket.qaBrowser && !ticket.comparisonBrowsers?.length) return null
  return (
    <section
      aria-label="QA previews"
      className="grid min-w-0 gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))] max-w-2xl [&_button.qa-thumbnail-trigger]:max-w-xs"
    >
      {ticket.comparisonBrowsers?.map((preview) => (
        <QaBrowser
          key={ticket.startRevision + '-' + preview.slot}
          ticket={ticket}
          preview={preview}
          inline
        />
      ))}
      {ticket.qaBrowser && <QaBrowser ticket={ticket} inline />}
    </section>
  )
}

function resumeLabel(ticket: ComparisonLink['ticket']) {
  return ticket.pendingBrowser
    ? 'Recheck browser'
    : ticket.phase === 'failed'
      ? 'Retry work'
      : 'Resume work'
}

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
          <GoalHistory ticket={ticket} compact={issueRoom} />
          <Pressable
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
          </Pressable>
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
              (ticket.phase === 'failed' || ticket.phase === 'cancelled') && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={
                    desk.phase === 'writing' || desk.data?.trials.some((t) => t.phase === 'running')
                  }
                  data-work-command={ticket.id}
                  aria-label={workLabel(ticket, resumeLabel(ticket))}
                  onClick={() => run({ type: 'retry', id: ticket.id })}
                >
                  {resumeLabel(ticket)}
                </Button>
              )}
          </div>
          {managerReview && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="min-w-40 flex-1">
                Work stopped. {pausedGuidance(ticket.error, ticket.models)}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={
                  desk.phase === 'writing' || desk.data?.trials.some((t) => t.phase === 'running')
                }
                data-work-command={ticket.id}
                aria-label={workLabel(ticket, 'Resume verification')}
                onClick={() => run({ type: 'retry', id: ticket.id })}
              >
                Resume verification
              </Button>
            </div>
          )}
          {!issueRoom && <ActivityControls ticket={ticket} filter={filter} change={change} />}
          {!issueRoom && <BrowserPreviews ticket={ticket} />}
          {(ticket.approval || ticket.handover) && <SignOff ticket={ticket} />}
        </div>
      ))}
    </div>
  )
}

function GoalHistory({ ticket, compact }: { ticket: ComparisonLink['ticket']; compact?: boolean }) {
  const count = (ticket.clarifications?.length ?? 0) + Number(!!ticket.teamUpdate)
  if (!count) return null
  const history = (
    <>
      <Clarifications ticket={ticket} />
      {ticket.teamUpdate && (
        <p className="text-[13px] text-muted-foreground wrap-anywhere">
          <strong className="font-medium text-foreground">You</strong> · {ticket.teamUpdate.request}
          <span className="block">Team updated for this goal.</span>
        </p>
      )}
    </>
  )
  if (!compact) return history
  return (
    <details className="min-w-0 text-[13px]">
      <summary className="cursor-pointer py-1 text-muted-foreground hover:text-foreground focus-visible:outline-ring">
        Changes to this goal · {count}
      </summary>
      <div className="mt-1 grid max-h-64 gap-3 overflow-auto pb-2">{history}</div>
    </details>
  )
}
