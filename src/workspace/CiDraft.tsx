import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog'
import type { WorkflowSnapshot } from '../../shared/github'
import type { Task } from '../tasks/types'
import type { CiWork } from './ciWork'
import { ciChoice, ciOverlap, type CiChoice, type CiOverlap } from './ciOverlap'
import { CiWorkList } from './CiWorkList'

type Props = {
  data: WorkflowSnapshot
  ids: number[]
  work: CiWork[]
  show: (task: Task) => void
  verify: (ids: number[], scope: string) => void
}

export function CiDraft({ work, ...props }: Props) {
  const overlap = ciOverlap(work, props.ids)
  return <ScopedDraft key={overlap.scope} {...props} overlap={overlap} />
}

function ScopedDraft({
  data,
  ids,
  show,
  verify,
  overlap,
}: Omit<Props, 'work'> & { overlap: CiOverlap }) {
  const [choice, setChoice] = useState<CiChoice>({ phase: 'idle' })
  function choose(event: Parameters<typeof ciChoice>[1]) {
    const next = ciChoice(choice, event, overlap, ids)
    if (next.phase === 'verify') verify(next.ids, next.scope)
    else setChoice(next)
  }
  const label = 'Draft investigation' + (ids.length ? ' (' + ids.length + ')' : '')
  if (!overlap.rows.length)
    return (
      <Button size="sm" disabled={!ids.length} onClick={() => choose('request')}>
        {label}
      </Button>
    )
  const { matched, remaining } = overlap
  return (
    <AlertDialog
      open={choice.phase === 'confirming'}
      onOpenChange={(open) => choose(open ? 'request' : 'cancel')}
    >
      <AlertDialogTrigger asChild>
        <Button size="sm">{label}</Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="gh-draft-confirm ci-draft-confirm">
        <AlertDialogHeader>
          <AlertDialogTitle>Related work on this attempt</AlertDialogTitle>
          <AlertDialogDescription>
            {matched.length === 1 ? 'One selected job has' : matched.length + ' selected jobs have'}{' '}
            local sessions. Inspect a session or prepare another draft.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <CiWorkList
          compact
          work={overlap.rows}
          data={data}
          show={(task) => {
            choose('cancel')
            show(task)
          }}
        />
        {remaining.length > 0 && (
          <div className="ci-unmatched">
            <strong>Without a linked session</strong>
            {data.jobs
              .filter((j) => remaining.includes(j.id))
              .map((j) => (
                <bdi key={j.id}>{j.name}</bdi>
              ))}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel size="sm">Cancel</AlertDialogCancel>
          <Button
            size="sm"
            variant={remaining.length ? 'outline' : 'default'}
            onClick={() => choose('all')}
          >
            {remaining.length ? 'Draft all (' + ids.length + ')' : 'Draft anyway'}
          </Button>
          {remaining.length > 0 && (
            <Button size="sm" onClick={() => choose('remaining')}>
              Draft remaining ({remaining.length})
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
