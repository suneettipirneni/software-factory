import { sessionCode } from '../../shared/sessionCode.ts'
import { useState, type ComponentProps } from 'react'
import { ArrowUpRight, MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog'
import { outcome } from '../tasks/display'
import type { Task } from '../tasks/types'
import { handoff, idle, type Handoff, type Related } from './githubSessionLinks'
import './githubSessions.css'

type Props = { related: Related; show: (task: Task) => void }
export function GitHubSessions({ related, show }: Props) {
  if (!related.sessions.length) return null
  return (
    <section aria-label="Related sessions" className="gh-related">
      <header>
        <MessagesSquare size={14} />
        Related sessions <Badge variant="secondary">{related.sessions.length}</Badge>
      </header>
      <div>
        {related.sessions.map((task) => (
          <Button
            key={task.id}
            size="sm"
            variant="ghost"
            onClick={() => show(task)}
            title={'Open ' + sessionCode(task.id) + ' · ' + task.title + ' · ' + task.repo}
          >
            <code>{sessionCode(task.id)}</code>
            <span className="gh-session-name">
              <span className="truncate">{task.title}</span>
              <small className="truncate text-muted-foreground">{task.repo}</small>
            </span>
            <Badge variant="secondary">{outcome(task)}</Badge>
            <ArrowUpRight data-icon="inline-end" />
          </Button>
        ))}
      </div>
    </section>
  )
}

type DraftProps = Props &
  Pick<ComponentProps<typeof Button>, 'disabled' | 'size' | 'variant' | 'children'> & {
    draft: () => void
    batch?: number[]
  }
export function GitHubDraft(props: DraftProps) {
  return <ScopedDraft key={props.disabled ? 'disabled' : props.related.scope} {...props} />
}
function ScopedDraft({ related, show, draft, batch, disabled = false, ...button }: DraftProps) {
  const [state, set] = useState<Handoff>(idle)
  function send(event: 'request' | 'cancel' | 'confirm') {
    const next = handoff(state, event, related, disabled)
    if (next.phase === 'draft') {
      set(idle)
      draft()
    } else set(next)
  }
  if (disabled || !related.sessions.length)
    return <Button {...button} disabled={disabled} onClick={() => send('request')} />
  return (
    <AlertDialog
      open={state.phase === 'confirming'}
      onOpenChange={(open) => send(open ? 'request' : 'cancel')}
    >
      <AlertDialogTrigger asChild>
        <Button {...button} />
      </AlertDialogTrigger>
      <AlertDialogContent className="gh-draft-confirm">
        <AlertDialogHeader>
          <AlertDialogTitle>Start another draft?</AlertDialogTitle>
          <AlertDialogDescription>
            {related.sessions.length === 1
              ? 'A session already references '
              : 'Sessions already reference '}
            {related.matched.map((n) => '#' + n).join(', ')}.{' '}
            {batch && batch.length > 1
              ? 'The new draft will include all selected issues (' +
                batch.map((n) => '#' + n).join(', ') +
                ').'
              : 'Open a session to continue the work or prepare a separate draft.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <GitHubSessions
          related={related}
          show={(task) => {
            send('cancel')
            show(task)
          }}
        />
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => send('confirm')}>Draft anyway</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
