import { Video, Paperclip } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { visualProof, VisualDecision, VisualEvidence } from '../../shared/visualProof'
import type { Task } from '../tasks/types'
import type { useReviewClips } from './useReviewClips'
import { ArtifactList } from './ArtifactList'

export function VisualReview({
  videoAction,
  proof,
  readonly,
  change,
  clips,
  task,
}: {
  videoAction?: import('./ArtifactFile').VideoAction
  proof: ReturnType<typeof visualProof>
  readonly: boolean
  change: (value?: VisualDecision) => void
  clips: ReturnType<typeof useReviewClips>
  task: Task
}) {
  const input = useRef<HTMLInputElement>(null)
  if (proof.phase === 'off') return null
  const confirmed = proof.phase === 'confirmed' ? proof.file : undefined
  const rows = 'rows' in proof ? proof.rows : undefined
  const choices = [
    ...proof.recordings.map((file) => ({ kind: 'recording' as const, file })),
    ...clips.files.map((file) => ({ kind: 'operator' as const, file })),
  ]
  function assign(index?: number, evidence?: VisualEvidence) {
    if (proof.phase === 'off' || !proof.reviewer) return
    change({
      kind: 'coverage',
      reviewer: proof.reviewer,
      rows: proof.checks.map((text, i) => ({
        text,
        evidence: index === i ? evidence : rows?.[i]?.evidence,
      })),
    })
  }
  return (
    <div
      role="group"
      aria-label="Visual proof"
      className="grid min-w-0 gap-2 rounded-lg border bg-muted/30 p-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Video className="size-4" />
        <strong>Visual proof</strong>
        {rows && (
          <span className="text-muted-foreground">
            {rows.filter((r) => r.verified).length}/{rows.length} verified
          </span>
        )}
        {!readonly && (
          <Button
            size="xs"
            variant="outline"
            className="ml-auto"
            onClick={() => (rows ? change() : assign())}
          >
            {rows ? 'Whole goal' : 'Verify per check'}
          </Button>
        )}
      </div>
      {(!readonly || clips.files.length > 0) && (
        <ArtifactList
          videoAction={videoAction}
          context="Operator"
          items={clips.files.map((file) => ({ file, source: task }))}
        />
      )}
      {clips.phase === 'failed' && (
        <div role="alert" className="wrap-anywhere">
          {clips.error}{' '}
          <Button size="xs" variant="ghost" onClick={() => clips.load()}>
            Refresh clips
          </Button>
        </div>
      )}
      {rows ? (
        <>
          <p className="text-muted-foreground">
            {readonly
              ? 'Evidence by check'
              : 'Play a recording to verify several checks at once, or choose evidence below.'}
          </p>
          {rows.map(({ text, evidence, file }, i) => (
            <div
              key={i}
              className="grid min-w-0 grid-cols-1 gap-1 border-t pt-2 [&_[data-slot=native-select-wrapper]]:max-w-full"
            >
              <strong className="wrap-anywhere">
                {i + 1}. {text}
              </strong>
              {readonly ? (
                <p className="whitespace-pre-wrap wrap-anywhere">
                  {evidence?.kind === 'alternative'
                    ? evidence.reason
                    : file
                      ? file.name + (evidence?.kind === 'recording' ? ' · ' + file.caption : '')
                      : clips.phase === 'loading'
                        ? 'Loading recording…'
                        : 'Recording unavailable'}
                </p>
              ) : (
                <>
                  <NativeSelect
                    size="sm"
                    aria-label={'Verification for check ' + (i + 1)}
                    value={evidence?.kind === 'alternative' ? 'alternative' : (file?.id ?? '')}
                    onChange={(e) => {
                      const value = e.target.value
                      const match = choices.find((c) => c.file.id === value)
                      assign(
                        i,
                        match
                          ? { kind: match.kind, file: match.file.id, job: match.file.job }
                          : value === 'alternative'
                            ? { kind: 'alternative', reason: '' }
                            : undefined,
                      )
                    }}
                  >
                    <NativeSelectOption value="">Choose verification</NativeSelectOption>
                    {choices.map(({ kind, file }, n) => (
                      <NativeSelectOption key={file.id} value={file.id}>
                        {kind === 'recording' ? 'Builder ' + (n + 1) + ' · ' : ''}
                        {file.name}
                        {kind === 'recording' ? ' · ' + file.caption : ''}
                      </NativeSelectOption>
                    ))}
                    <NativeSelectOption value="alternative">Other verification</NativeSelectOption>
                  </NativeSelect>
                  {evidence?.kind === 'alternative' && (
                    <Textarea
                      aria-label={'Observation for check ' + (i + 1)}
                      placeholder="What did you observe?"
                      className="min-h-12 text-xs"
                      maxLength={1500}
                      value={evidence.reason}
                      onChange={(e) => assign(i, { kind: 'alternative', reason: e.target.value })}
                    />
                  )}
                </>
              )}
            </div>
          ))}
        </>
      ) : readonly ? (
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
              <span className="wrap-anywhere">
                I reviewed {file.name}
                {proof.recordings.length > 1 ? ' · ' + file.caption : ''} and verified the result
              </span>
            </label>
          ))}
          {!confirmed && (
            <Textarea
              aria-label="Alternative visual verification"
              placeholder="What did you verify instead of the recording?"
              className="min-h-14 text-xs"
              maxLength={1500}
              value={task.visualDecision?.kind === 'alternative' ? task.visualDecision.reason : ''}
              onChange={(e) =>
                change(e.target.value ? { kind: 'alternative', reason: e.target.value } : undefined)
              }
            />
          )}
        </>
      )}
      {!readonly && (rows || (!proof.recordings.length && !task.visualDecision)) && (
        <>
          <input
            hidden
            type="file"
            accept="video/webm,.webm"
            aria-label="Operator WebM"
            ref={input}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void clips.load(file)
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={clips.phase === 'loading' || clips.phase === 'attaching'}
            onClick={() => input.current?.click()}
          >
            <Paperclip />
            {clips.phase === 'attaching' ? 'Saving recording…' : 'Attach operator WebM'}
          </Button>
          <p className="text-muted-foreground">
            Selecting a WebM saves it locally (up to 16 MiB). Play it to verify checks.
          </p>
        </>
      )}
    </div>
  )
}
