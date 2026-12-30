import { Video } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import type { visualProof, VisualDecision } from '../../shared/visualProof'

export function VisualReview({
  proof,
  readonly,
  change,
}: {
  proof: ReturnType<typeof visualProof>
  readonly: boolean
  change: (value?: VisualDecision) => void
}) {
  if (proof.phase === 'off') return null
  const confirmed = proof.phase === 'confirmed' ? proof.file : undefined
  return (
    <div
      role="group"
      aria-label="Visual proof"
      className="grid min-w-0 gap-2 rounded-lg border bg-muted/30 p-3 text-xs"
    >
      <strong className="flex items-center gap-2">
        <Video className="size-4" />
        Visual proof
      </strong>
      {readonly ? (
        <p className="whitespace-pre-wrap wrap-anywhere">
          {proof.phase === 'alternative'
            ? 'Alternative verification · ' + proof.reason
            : confirmed
              ? 'Reviewed · ' + confirmed.name
              : 'No confirmation recorded'}
        </p>
      ) : (
        <>
          {proof.phase === 'pending' && <p className="text-muted-foreground">{proof.message}</p>}
          {proof.recordings.map((file) => (
            <label className="flex min-w-0 items-center gap-2" key={file.id}>
              <Checkbox
                checked={confirmed?.id === file.id}
                onCheckedChange={(checked) =>
                  change(checked ? { kind: 'recording', job: file.job, file: file.id } : undefined)
                }
              />
              <span className="wrap-anywhere">I reviewed {file.name} and verified the result</span>
            </label>
          ))}
          {!confirmed && (
            <Textarea
              aria-label="Alternative visual verification"
              placeholder="What did you verify instead of the recording?"
              className="min-h-14 text-xs"
              maxLength={1500}
              value={proof.phase === 'alternative' ? proof.reason : ''}
              onChange={(e) => change({ kind: 'alternative', reason: e.target.value })}
            />
          )}
        </>
      )}
    </div>
  )
}
