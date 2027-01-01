import { workLabel } from './workMessages'
import { Reactions, WorkContext } from './Reactions'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { teamMembers } from '../../shared/production/staffing'
import type { Ticket } from '../../shared/production/contracts'
import { Portrait } from '../workspace/Crew'
import { MessageTime } from './MessageTime'
import { WorkMessage as Body } from './WorkCards'
import { resolveLinks, type WorkIndex } from './workLinks'
import { workConversation, type WorkMessage, type ActivityFilter } from './workMessages'
import { useProjectWork } from '../production/ProjectWork'

export function WorkMessageRow({
  adjacent,
  message,
  links,
  consecutive,
}: {
  adjacent: boolean
  message: WorkMessage
  links: WorkIndex
  consecutive: boolean
}) {
  const { activity: row, ticket } = message
  const person = teamMembers(ticket.crew).find((p) => p.id === row.agent)
  const tool = row.kind === 'action' || row.kind === 'passed' || row.kind === 'failed'
  return (
    <article
      className="team-message"
      data-continuation={consecutive || undefined}
      data-message-id={message.id}
      data-work-event={row.kind}
    >
      <div className="portrait" data-person={row.name}>
        {!consecutive && <Portrait name={person?.role ?? row.role} />}
      </div>
      <div className="min-w-0">
        <header className={consecutive ? 'sr-only' : 'team-message-heading'}>
          <div className="team-byline">
            <strong>{row.name}</strong>
            {row.to && !message.original && (
              <>
                <ArrowRight size={12} aria-label="to" />
                <strong>{row.to}</strong>
              </>
            )}
            <span className="truncate text-xs text-muted-foreground">{row.role}</span>
            <MessageTime timestamp={new Date(row.at)} />
          </div>
        </header>
        {row.kind === 'reply' && !adjacent && <WorkContext original={message.original} />}
        {tool ? (
          <p
            className={
              row.kind === 'failed' ? 'text-sm text-amber-300' : 'text-sm text-muted-foreground'
            }
          >
            {row.text}
          </p>
        ) : (
          <Body references={resolveLinks(links, row.text, undefined, 'markdown')} mode="static">
            {row.text}
          </Body>
        )}
        <Reactions items={message.reactions} />
      </div>
    </article>
  )
}

export function ActivityControls({
  ticket,
  filter,
  change,
}: {
  ticket: Ticket
  filter?: ActivityFilter
  change: (next: ActivityFilter) => void
}) {
  const { desk, run } = useProjectWork()
  const { rows } = workConversation(ticket.worklog ?? [])
  const speakers = new Map(rows.map((row) => [row.agent, row.name]))
  const current =
    filter?.ticket === ticket.id ? filter : { ticket: ticket.id, agent: '', details: false }
  const active = ticket.phase === 'researching' || ticket.phase === 'building'
  const failed = desk.phase === 'error'
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      {active && (
        <span role="status" className="mr-auto flex items-center gap-2">
          {failed ? (
            <Button
              size="xs"
              variant="ghost"
              aria-label={workLabel(ticket, 'Refresh updates')}
              onClick={() => run({ type: 'read' })}
            >
              Refresh updates
            </Button>
          ) : desk.missedReads ? (
            'Reconnecting…'
          ) : (
            <>
              <i aria-hidden />
              {ticket.phase === 'researching' ? 'Research' : 'Build'}
            </>
          )}
        </span>
      )}
      {!!speakers.size && (
        <Button
          size="xs"
          variant="ghost"
          aria-label={workLabel(ticket, current.details ? 'Hide activity' : 'Show activity')}
          aria-pressed={current.details}
          onClick={() => change({ ...current, details: !current.details })}
        >
          {current.details ? 'Hide activity' : 'Show activity'}
        </Button>
      )}
      {speakers.size > 1 && (
        <select
          aria-label={workLabel(ticket, 'Follow teammate')}
          className="min-h-7 max-w-32 truncate bg-transparent"
          value={speakers.has(current.agent) ? current.agent : ''}
          onChange={(e) => change({ ...current, agent: e.target.value })}
        >
          <option value="">Everyone</option>
          {[...speakers].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      )}
      {ticket.conversational && active && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={desk.phase === 'writing'}
          data-work-command={ticket.id}
          aria-label={workLabel(ticket, 'Stop work')}
          onClick={() => run({ type: 'cancel', id: ticket.id })}
        >
          Stop work
        </Button>
      )}
    </div>
  )
}
