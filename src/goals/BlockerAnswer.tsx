import { useState } from 'react'
import { MessageCircleQuestion, Reply, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { waitingQuestion, type Goal } from '../../shared/loops'
import { sessionCode } from '../../shared/sessionCode'
import type { TeamUpdate } from '../../shared/teamUpdate'
import type { useGoals } from './useGoals'

type Props = {
  goal: Goal
  control: ReturnType<typeof useGoals>
  available: boolean
  draft?: string
  confirmDraft?: () => void
  from?: { repo: string; root: string; channel: string }
  sent?: (text: string) => void
}
type Submission =
  { phase: 'editing' } | { phase: 'sending' | 'uncertain'; text: string; receipt: string }

export function BlockerAnswer(props: Props) {
  const question = waitingQuestion(props.goal)
  return question ? (
    <Answer key={question.job + question.id} {...props} question={question} />
  ) : null
}

function Answer({
  question,
  goal,
  control,
  available,
  draft,
  confirmDraft,
  from,
  sent,
}: Props & { question: TeamUpdate }) {
  const [input, edit] = useState('')
  const [state, set] = useState<Submission>({ phase: 'editing' })
  const text = (draft ?? input).trim()
  const retry = state.phase === 'uncertain' && state.text === text
  const busy = control.busy || state.phase === 'sending'
  const blocked = !!confirmDraft || busy || !available || !text || text.length > 4000
  const gated = goal.next === 'Builder' && goal.reviewBuilders
  async function answer() {
    if (blocked) return
    const receipt = retry ? state.receipt : crypto.randomUUID()
    set({ phase: 'sending', text, receipt })
    const ok = await control.load({
      action: 'answer-blocker',
      id: goal.id,
      job: question.job,
      blockerId: question.id,
      receipt,
      guidance: text,
      from,
    })
    if (ok) sent?.(text)
    else set({ phase: 'uncertain', text, receipt })
  }
  return (
    <section
      aria-label="Delivery question"
      className="grid min-w-0 gap-2 rounded-lg border border-amber-400/25 bg-amber-400/5 p-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <MessageCircleQuestion className="size-4 text-amber-500" />
        <strong className="wrap-anywhere">{question.author} needs your input</strong>
        <span className="ml-auto font-mono text-muted-foreground">
          {sessionCode(question.source)}
        </span>
      </div>
      <p className="max-h-24 overflow-y-auto whitespace-pre-wrap wrap-anywhere text-sm">
        {question.body}
      </p>
      {draft === undefined && (
        <Textarea
          aria-label="Answer to agent"
          placeholder="Give a decision or clarify the requirement…"
          className="min-h-14"
          value={input}
          disabled={busy || !available}
          maxLength={4000}
          onChange={(e) => edit(e.target.value)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex flex-1 basis-36 items-center gap-1 text-muted-foreground">
          {gated && <ShieldCheck className="size-4 shrink-0" />}
          {confirmDraft
            ? 'Check your draft against this question.'
            : !available
              ? 'Open the connected project to reply.'
              : text.length > 4000
                ? 'Shorten to 4,000 characters.'
                : gated
                  ? 'Builder approval required'
                  : goal.next === 'Builder' && goal.write
                    ? 'Builder can edit this checkout'
                    : goal.next + ' retries read-only'}
        </span>
        {confirmDraft ? (
          <Button size="xs" variant="outline" disabled={busy} onClick={confirmDraft}>
            Use draft for this question
          </Button>
        ) : (
          <Button size="xs" disabled={blocked} onClick={answer}>
            <Reply />
            {state.phase === 'sending'
              ? 'Sending…'
              : retry
                ? 'Retry answer'
                : gated
                  ? 'Answer & review'
                  : 'Answer & retry'}
          </Button>
        )}
      </div>
      {draft !== undefined && (
        <span className="text-muted-foreground">
          Enter posts to the thread and leaves {question.author} waiting.
        </span>
      )}
      {retry && <span role="alert">Answer unconfirmed. Retry to check the same submission.</span>}
    </section>
  )
}
