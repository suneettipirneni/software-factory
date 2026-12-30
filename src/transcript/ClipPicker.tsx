import { useState } from 'react'
import { ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import type { VisualDecision } from '../../shared/visualProof'
import type { Goal } from '../../shared/loops'
import type { VideoAction } from './ArtifactFile'
import type { useReviewClips } from './useReviewClips'
import type { visualProof } from '../../shared/visualProof'
import { correctionFor } from './demoFeedback'
import { clipPlan, selectCoverage, type Selection } from './clipCoverage'

export function coverageAction(
  goal: Goal,
  proof: ReturnType<typeof visualProof>,
  decision: VisualDecision | undefined,
  clips: ReturnType<typeof useReviewClips>,
  change: (value: VisualDecision) => void,
  kind: 'operator' | 'recording',
): VideoAction {
  return (file, close, pause) => {
    if (clips.phase !== 'ready') return null
    const plan = clipPlan(proof, decision, clips.files, file, kind)
    if (!plan) return null
    return (
      <Picker
        key={JSON.stringify(plan)}
        plan={plan}
        goal={goal}
        pause={pause}
        submit={(value) => {
          change(value)
          close()
        }}
      />
    )
  }
}

function Picker({
  plan,
  goal,
  pause,
  submit,
}: {
  plan: NonNullable<ReturnType<typeof clipPlan>>
  goal: Goal
  pause: () => number
  submit: (value: VisualDecision) => void
}) {
  const [state, set] = useState<Selection>({ phase: 'closed' })
  function send(event: Parameters<typeof selectCoverage>[2]) {
    const next = selectCoverage(plan, state, event)
    if (state === next) return
    set(next)
    if (next.phase === 'confirmed') submit(next.decision)
    if (event.type === 'open') pause()
  }
  const count = state.phase === 'choosing' ? state.selected.length : 0
  return (
    <Popover
      open={state.phase === 'choosing'}
      onOpenChange={(open) => send({ type: open ? 'open' : 'cancel' })}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant="secondary">
          <ListChecks />
          Verify checks with this clip
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-96 max-w-[90vw]">
        <strong>What did you verify?</strong>
        <p className="text-xs text-muted-foreground">
          Select only what you saw. Existing evidence stays in place.
        </p>
        <div className="scroll-fade-y grid max-h-[40vh] overflow-auto">
          {plan.available.map((i) => {
            const { text } = plan.rows[i]
            const note = correctionFor(goal, i, text)
            return (
              <label
                key={i}
                className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-2 text-xs hover:bg-muted"
              >
                <Checkbox
                  className="mt-0.5"
                  checked={state.phase === 'choosing' && state.selected.includes(i)}
                  onCheckedChange={() => send({ type: 'toggle', index: i })}
                />
                <span className="min-w-0 wrap-anywhere">
                  {i + 1}. {text}
                  {note && (
                    <span className="block whitespace-pre-wrap text-muted-foreground">
                      {note.text}
                    </span>
                  )}
                  {plan.suggested.includes(i) && (
                    <span className="block text-primary">Suggested by Builder</span>
                  )}
                </span>
              </label>
            )
          })}
        </div>
        <Button size="sm" disabled={!count} onClick={() => send({ type: 'confirm' })}>
          {count ? 'Verify ' + count + (count === 1 ? ' check' : ' checks') : 'Select checks'}
        </Button>
      </PopoverContent>
    </Popover>
  )
}
