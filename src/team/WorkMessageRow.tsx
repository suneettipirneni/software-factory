import { ChatTrace } from './ChatTrace'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { WorkControls } from '../production/WorkControls'
import { ChannelDiagnostics } from './ChannelDiagnostics'
import { Profile } from './Profile'
import { WorkScreen } from './WorkScreen'
import { activeNames } from './activeNames'
import { workLabel, workPhase } from './workMessages'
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
  actions,
  focusTarget,
  jumpToOriginal,
  adjacent,
  message,
  links,
  consecutive,
}: {
  actions?: React.ReactNode
  focusTarget?: React.Ref<HTMLElement>
  jumpToOriginal: (seq: number) => void
  adjacent: boolean
  message: WorkMessage
  links: WorkIndex
  consecutive: boolean
}) {
  const { activity: row, ticket } = message
  const screens = ticket.screens?.filter((item) => item.seq === row.seq)
  const person = teamMembers(ticket.crew).find((p) => p.id === row.agent)
  const tool =
    row.kind === 'started' ||
    row.kind === 'action' ||
    row.kind === 'passed' ||
    row.kind === 'failed'
  return (
    <article
      className="team-message"
      data-continuation={consecutive || undefined}
      data-message-id={message.id}
      data-work-event={row.kind}
      data-jump={focusTarget ? true : undefined}
      ref={focusTarget}
      tabIndex={focusTarget ? -1 : undefined}
    >
      <div className="work-bookmark">{actions}</div>
      <div className="portrait" data-person={row.name}>
        {!consecutive && (
          <Profile id={row.agent} preview>
            <Portrait name={person?.role ?? row.role} />
          </Profile>
        )}
      </div>
      <div className="min-w-0">
        <header className={consecutive ? 'sr-only' : 'team-message-heading'}>
          <div className="team-byline">
            <Profile id={consecutive ? undefined : row.agent}>
              <strong>{row.name}</strong>
            </Profile>
            {row.to && !message.original && (
              <>
                <ArrowRight size={12} aria-label="to" />
                <strong>{row.to}</strong>
              </>
            )}
            {row.role !== row.name && (
              <span className="truncate text-xs text-muted-foreground">{row.role}</span>
            )}
            <MessageTime timestamp={new Date(row.at)} />
          </div>
        </header>
        {!adjacent && message.original && (
          <WorkContext original={message.original} jump={jumpToOriginal} />
        )}
        {screens?.[0]?.viewed ? null : tool && message.trace ? (
          <ChatTrace
            steps={message.trace}
            active={
              row.kind === 'action' &&
              (ticket.phase === 'building' || ticket.phase === 'researching') &&
              !!ticket.turn?.agents.includes(row.agent)
            }
          />
        ) : tool ? (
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
        {!!screens?.length && (
          <WorkScreen
            key={ticket.id + screens[0].run}
            id={ticket.id}
            screens={screens}
            caption={row.text}
          />
        )}
        {!tool && message.trace && <ChatTrace steps={message.trace} />}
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
  const names = activeNames(ticket)
  const failed = desk.phase === 'error'
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      {ticket.phase === 'paused' && (
        <span className="mr-auto" role="status">
          Paused{ticket.pauseReason === 'shutdown' ? ' on close' : ''}
        </span>
      )}
      {active && (
        <span role="status" className="mr-auto flex min-w-0 max-w-full items-center gap-2">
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
              <i aria-hidden className="shrink-0" />
              <span className="truncate" title={names || undefined}>
                {workPhase(ticket)}
                {names && ' · ' + names}
              </span>
            </>
          )}
        </span>
      )}
      {(!!speakers.size || !!ticket.channelActivity) && (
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
        <NativeSelect
          aria-label={workLabel(ticket, 'Follow teammate')}
          size="sm"
          className="min-w-0 max-w-32"
          value={speakers.has(current.agent) ? current.agent : ''}
          onChange={(e) => change({ ...current, agent: e.target.value })}
        >
          <NativeSelectOption value="">Everyone</NativeSelectOption>
          {[...speakers].map(([id, name]) => (
            <NativeSelectOption key={id} value={id}>
              {name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      {ticket.conversational && <WorkControls ticket={ticket} compact />}
      {current.details && ticket.channelActivity && (
        <ChannelDiagnostics
          key={ticket.id}
          ticket={ticket}
          live={active && !failed && !desk.missedReads}
        />
      )}
    </div>
  )
}
