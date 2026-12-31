import { useState } from 'react'
import { Signpost } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { speaker, type Discussion } from './discussion'
import { recipientTransition, type Recipient } from './sessionReplies'

type Props = { live: Discussion; draft: string; pending: boolean; send: () => void }

export function DiscussionDirection({ live, draft, pending, send }: Props) {
  const jobs = live.attempt ? [live.attempt] : []
  // A draft can outlive its recipient, even when the same pair is speaking again.
  const [prior, select] = useState<Recipient>({ phase: draft ? 'choose' : 'initial' })
  const reset =
    !draft.trim() && live.attempt && (prior.phase !== 'selected' || prior.job !== live.attempt)
  const state = recipientTransition(reset ? { phase: 'initial' } : prior, { type: 'observe', jobs })
  if (state !== prior) select(state)
  const recipient = speaker(live, 1).agent.name
  const bound = state.phase === 'selected'
  return (
    <div className="team-direction">
      <span className="min-w-0 flex-1 truncate" title={live.root.body}>
        <strong className="text-foreground">
          {speaker(live).agent.name} → {recipient}
        </strong>
        <span role="status" className="block truncate">
          {state.phase === 'lost' ? 'Turn changed. Draft kept.' : 'Post stays local'}
        </span>
      </span>
      <Button
        size="xs"
        variant="secondary"
        className="max-w-[55%]"
        disabled={!draft.trim() || pending || !live.attempt}
        title={
          bound
            ? 'Add guidance for turn ' +
              (live.turns + 2) +
              (live.limit === null ? '' : ' of ' + live.limit)
            : 'Select the next speaker without sending'
        }
        onClick={() => {
          if (bound) send()
          else if (live.attempt)
            select(recipientTransition(state, { type: 'select', jobs, job: live.attempt }))
        }}
      >
        <Signpost />
        <span className="truncate">
          {bound ? 'Guide ' : 'Select '}
          {recipient}
        </span>
      </Button>
    </div>
  )
}
