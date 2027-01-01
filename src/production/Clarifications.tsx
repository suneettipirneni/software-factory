import { sessionIntent } from '../team/steering'
import { toast } from 'sonner'
import { stopRequest } from '../../shared/production/confirmation'
import { leadQuestion, type Ticket } from '../../shared/production/contracts'
import { useProjectWork } from './ProjectWork'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Send } from 'lucide-react'

export function Clarifications({ ticket }: { ticket: Ticket }) {
  return ticket.clarifications?.map(({ question, answer }, i) =>
    answer ===
      'Staffing update only. Keep the original product scope. Use the newly assigned specialists for this work. Do not implement hiring or team management features.' &&
    question === 'Requested changes' ? (
      <p key={i} className="text-[13px] text-muted-foreground">
        Factory updated the assigned team. The original scope is unchanged.
      </p>
    ) : (
      <div
        className="grid gap-1 border-l-2 pl-3 text-[13px] whitespace-pre-wrap wrap-anywhere"
        key={i}
      >
        {question !== 'Requested changes' && (
          <p>
            <strong className="font-medium">{ticket.crew?.lead?.name ?? 'Lead'}</strong> ·{' '}
            {question}
          </p>
        )}
        <p>
          <strong className="font-medium">You</strong> · {answer}
        </p>
      </div>
    ),
  )
}

export function useLeadReply(ticket?: Ticket) {
  const { desk, run } = useProjectWork()
  const question = ticket && leadQuestion(ticket)
  if (!ticket || !question) return
  const busy = desk.phase === 'writing' || desk.data?.trials.some((t) => t.phase === 'running')
  const limited = (ticket.clarifications?.length ?? 0) >= 8
  return {
    question,
    disabled: busy || limited,
    hint: limited
      ? 'Update project decisions and retry from Goals.'
      : busy
        ? 'Wait for the current run to finish.'
        : `Just this goal · Resumes isolated edits and tests · No fixed turn limit`,
    async send(text: string) {
      const answer = text.trim()
      if (sessionIntent(answer)) {
        toast('Work is already on hold. Answer the question to resume.')
        return false
      }
      if (stopRequest(answer)) {
        const saved = await run({ type: 'cancel', id: ticket.id })
        return !!saved?.tickets.some((t) => t.id === ticket.id && t.phase === 'cancelled')
      }
      if (!answer || answer.length > 2000 || limited || busy) return false
      const result = await run({ type: 'answer', id: ticket.id, question, answer })
      const saved = result?.tickets.find((t) => t.id === ticket.id)?.clarifications?.at(-1)
      return saved?.answer === answer && saved.question === question
    },
  }
}

export function LeadReply({ ticket }: { ticket: Ticket }) {
  const reply = useLeadReply(ticket)
  if (!reply) return null
  return (
    <form
      key={reply.question}
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void reply.send(String(new FormData(event.currentTarget).get('answer') ?? ''))
      }}
    >
      <label className="grid gap-2 text-sm">
        <span>
          <strong className="font-medium">Lead</strong> · {reply.question}
        </span>
        <Input
          required
          name="answer"
          aria-label="Reply to Lead"
          placeholder="Your answer…"
          maxLength={2000}
          pattern=".*\S.*"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-36 flex-1 text-xs text-muted-foreground">{reply.hint}</p>
        <Button size="sm" disabled={reply.disabled}>
          <Send />
          Reply &amp; resume
        </Button>
      </div>
    </form>
  )
}
