import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { Goal } from '../../shared/loops'
import type { RecheckRequest } from '../../shared/reviewRevision'

export function RecheckDelivery({
  goal,
  job,
  run,
  openGoals,
  busy,
}: {
  goal: Goal
  job: string
  run: (request: RecheckRequest) => Promise<boolean>
  openGoals?: () => void
  busy?: boolean
}) {
  const [onFailure, choose] = useState<'pause' | 'continue'>('pause')
  const remaining = goal.budget === null ? Infinity : goal.budget - goal.cycle
  const resume = remaining > 0 && onFailure === 'continue'
  const access = goal.write ? 'workspace-write' : 'read-only'
  return (
    <span className="mt-2 grid gap-2 text-foreground">
      <span className="text-muted-foreground">
        4 read-only turns · Approves locally only if all pass
      </span>
      {remaining > 0 && (
        <label className="flex items-start gap-2">
          <Checkbox
            className="mt-0.5"
            disabled={busy}
            checked={resume}
            onCheckedChange={(value) => choose(value === true ? 'continue' : 'pause')}
          />
          <span>
            Return failures to the Builder
            <span className="block text-muted-foreground">
              {goal.write ? 'Workspace write' : 'Read only'}
              {goal.reviewBuilders ? ' · Requires approval' : ''} ·{' '}
              {goal.budget === null
                ? 'No maximum'
                : remaining + (remaining === 1 ? ' cycle left' : ' cycles left')}
            </span>
          </span>
        </label>
      )}
      <Button
        className="justify-self-start"
        size="xs"
        disabled={busy}
        onClick={async () => {
          if (
            await run({
              action: 'recheck-delivery',
              id: goal.id,
              job,
              ...(resume && { continueWith: access }),
            })
          )
            openGoals?.()
        }}
      >
        <RefreshCw />
        {resume ? 'Recheck & continue automatically' : 'Recheck & auto-approve'}
      </Button>
    </span>
  )
}
