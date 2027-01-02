import { useState } from 'react'
import {
  Activity,
  Ban,
  ChevronDown,
  CircleAlert,
  Eye,
  MessageCircleOff,
  Reply,
  Smile,
  TimerOff,
} from 'lucide-react'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { Ticket } from '../../shared/production/contracts'
import { Dialog } from '../ui'
import { channelReads, type PublicLine } from './channelReads'
import { MessageTime } from './MessageTime'

const outcomes = {
  reading: [Eye, 'Reading', 'text-sky-300'],
  quiet: [MessageCircleOff, 'Stayed quiet', 'text-muted-foreground'],
  reply: [Reply, 'Replied', 'text-emerald-300'],
  reaction: [Smile, 'Reacted', 'text-emerald-300'],
  failed: [CircleAlert, 'Failed', 'text-amber-300'],
  stale: [TimerOff, 'Stale', 'text-amber-300'],
  cancelled: [Ban, 'Cancelled', 'text-muted-foreground'],
} as const
const totals = {
  received: 'Received',
  considered: 'Reads',
  quiet: 'Quiet',
  sent: 'Sent',
  stale: 'Stale',
  failed: 'Failed',
} as const

function Excerpt({ line, label }: { line: PublicLine; label: string }) {
  return (
    <li className="grid min-w-0 gap-0.5 wrap-anywhere">
      <span className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
        {line.author && <strong className="font-medium text-foreground">{line.author}</strong>}
        {label}
        <span className="font-mono text-[11px]">#{line.seq}</span>
      </span>
      <span className="text-[13px] leading-5">{line.text ?? 'Message unavailable'}</span>
    </li>
  )
}

function ReadRow({
  entry,
  live,
}: {
  entry: ReturnType<typeof channelReads>[number]
  live: boolean
}) {
  const { read, incoming, response, context, earlier } = entry
  const [Icon, status, tone] = outcomes[read.outcome]
  const toYou = read.human > 0 && read.target === undefined
  const pending = read.outcome === 'reading' && !live
  const count = read.human + incoming.length
  return (
    <AccordionItem value={entry.id}>
      <AccordionTrigger className="min-w-0 items-center gap-2.5 py-3 hover:no-underline">
        <Icon
          className={'size-4 shrink-0 ' + (pending ? 'text-muted-foreground' : tone)}
          aria-hidden
        />
        <span className="grid min-w-0 flex-1 gap-0.5 wrap-anywhere">
          <span className="flex flex-wrap items-baseline gap-x-2">
            {read.agent && <strong className="font-medium">{read.agent}</strong>}
            <span className="text-[13px] font-normal text-muted-foreground">
              {pending ? 'Outcome unconfirmed' : status}
            </span>
          </span>
          <span className="flex flex-wrap gap-x-2 text-xs font-normal tabular-nums text-muted-foreground">
            <MessageTime timestamp={new Date(read.at)} />
            <span>
              {count} new {count === 1 ? 'message' : 'messages'}
            </span>
            {read.duration !== undefined && (
              <span>
                {read.duration < 1000
                  ? read.duration + ' ms'
                  : (read.duration / 1000).toFixed(1) + ' s'}
              </span>
            )}
          </span>
        </span>
      </AccordionTrigger>
      <AccordionContent className="grid min-w-0 gap-3 pb-4 sm:pl-7">
        {read.reason && (
          <span className="text-[13px] text-muted-foreground wrap-anywhere">{read.reason}</span>
        )}
        <ul className="grid min-w-0 gap-3">
          {read.human > 0 && (
            <li className="text-[13px]">
              {read.human} new {read.human === 1 ? 'message' : 'messages'} from you
            </li>
          )}
          {incoming.map((line) => (
            <Excerpt
              key={line.seq}
              line={line}
              label={
                line.targeted
                  ? 'Target'
                  : line.included
                    ? 'New in context'
                    : line.earlier
                      ? 'Earlier context'
                      : 'Trigger'
              }
            />
          ))}
          {response && (
            <Excerpt
              line={response}
              label={
                read.outcome === 'reaction'
                  ? toYou
                    ? 'Reaction to your message'
                    : 'Reaction'
                  : toYou
                    ? 'Reply to you'
                    : 'Reply'
              }
            />
          )}
        </ul>
        {response?.text && !!read.workerContext?.length && (
          <div className="grid gap-1 text-xs text-muted-foreground wrap-anywhere">
            <span className="font-medium text-foreground">Reply included in work context</span>
            {(['prompt', 'tool'] as const).map((via) => {
              const names = read.workerContext
                ?.filter((entry) => entry.via === via)
                .map((entry) => entry.name)
              return names?.length ? (
                <span key={via}>
                  {names.join(', ')} ·{' '}
                  {via === 'prompt' ? 'Starting brief' : 'Chat update during work'}
                </span>
              ) : null
            })}
          </div>
        )}
        {!!(context.length + earlier.length) && (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button
                size="xs"
                variant="ghost"
                className="group ml-1 text-muted-foreground sm:-ml-2"
              >
                <ChevronDown className="group-data-[state=open]:rotate-180" /> More context ·{' '}
                {context.length + earlier.length}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="grid min-w-0 gap-3 pt-2">
                {context.map((line) => (
                  <Excerpt key={line.seq} line={line} label="In context" />
                ))}
                {earlier.map((line) => (
                  <Excerpt key={line.seq} line={line} label="Earlier context" />
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        )}
      </AccordionContent>
    </AccordionItem>
  )
}

function Report({ ticket, live }: { ticket: Ticket; live: boolean }) {
  const stats = ticket.channelActivity!
  const rows = channelReads(ticket.worklog ?? [], stats.history ?? [])
  return (
    <div className="min-w-0 overflow-y-auto overscroll-contain">
      <p className="mb-4 text-[13px] text-muted-foreground wrap-anywhere">
        {ticket.boardIssue && (
          <strong className="font-medium text-foreground">{ticket.boardIssue} · </strong>
        )}
        A channel reader can consider several messages at once. Independent review ballots stay
        private.
      </p>
      <dl className="grid grid-cols-3 gap-x-2 gap-y-3 border-b pb-4 sm:grid-cols-6">
        {(Object.keys(totals) as (keyof typeof totals)[]).map((key) => (
          <div key={key} className="flex flex-col-reverse gap-0.5">
            <dt className="text-xs text-muted-foreground">{totals[key]}</dt>
            <dd className="text-lg font-medium tabular-nums">{stats[key]}</dd>
          </div>
        ))}
      </dl>
      {rows.length ? (
        <>
          <h3 className="pt-4 pb-1 text-[13px] font-medium">Recent activity</h3>
          <Accordion type="single" collapsible defaultValue={rows[0].id}>
            {rows.map((entry) => (
              <ReadRow key={entry.id} entry={entry} live={live} />
            ))}
          </Accordion>
        </>
      ) : (
        <p className="pt-4 text-[13px] text-muted-foreground">
          {stats.considered
            ? 'Only totals are available for this session.'
            : 'No channel reads recorded yet.'}
        </p>
      )}
    </div>
  )
}

export function ChannelDiagnostics({ ticket, live }: { ticket: Ticket; live: boolean }) {
  const [open, setOpen] = useState(false)
  if (!ticket.channelActivity) return null
  return (
    <>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Activity /> Conversation diagnostics
      </Button>
      {open && (
        <Dialog wide title="Conversation diagnostics" close={() => setOpen(false)}>
          <Report ticket={ticket} live={live} />
        </Dialog>
      )}
    </>
  )
}
