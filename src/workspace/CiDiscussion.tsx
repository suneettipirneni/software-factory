import { useLayoutEffect, useReducer, useEffectEvent } from 'react'
import { Copy, MessagesSquare, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { copy } from '../transcript/copy'
import { Choice } from '../ui'
import { validChannel } from '../../shared/branchDiscussion'
import { changedRun, type WorkflowRun, type WorkflowSnapshot } from '../../shared/github'
import type { CiTopic } from '../../shared/ciTopic'
import type { ShareTarget } from '../team/githubDiscussion'
import { ciDiscussion, ciSnapshot, ciNoteLimit } from '../team/ciDiscussion'
import { ciShareTransition, confirmFailures } from './ciShare'
import { request } from './storage'

type Props = {
  run: WorkflowRun
  data: WorkflowSnapshot
  ids: number[]
  target: ShareTarget
  disabled: boolean
}
export function CiDiscussion(props: Props) {
  const { run, data, ids, target } = props
  if (!ids.length) return null
  let topic: CiTopic
  try {
    topic = ciSnapshot(run, data, data, ids)
  } catch {
    return <small role="alert">Cannot verify this selection. Reload jobs.</small>
  }
  const discussion = ciDiscussion(target.project, topic, target.posts)
  if (discussion.phase === 'unavailable')
    return <small role="alert">Conflicting Team snapshot. Review this run before sharing.</small>
  if (discussion.phase === 'linked')
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={props.disabled}
        onClick={() => target.open(discussion.root)}
      >
        <MessagesSquare />
        Open Team thread
      </Button>
    )
  return <ShareFailures key={JSON.stringify([target.project, ids])} {...props} topic={topic} />
}

function ShareFailures({ run, data, ids, target, disabled, topic }: Props & { topic: CiTopic }) {
  const [state, send] = useReducer(ciShareTransition, { phase: 'closed' })
  const save = useEffectEvent((checked: CiTopic, channel: string, note: string) => {
    const post = target.shareCi({ project: target.project, topic: checked, channel, note })
    target.open(post)
  })
  useLayoutEffect(() => {
    if (state.phase !== 'checking') return
    const controller = new AbortController()
    const { signal } = controller
    void confirmFailures(run, data, ids, (query) => request('github', query, signal))
      .then((checked) => {
        if (!signal.aborted) save(checked, state.channel, state.note)
      })
      .catch((error) => {
        if (signal.aborted) return
        const message = error instanceof Error ? error.message : 'Could not check this run.'
        const stale = message === changedRun || message.includes('Reload jobs')
        send({
          type: stale ? 'stale' : 'retry',
          request: state,
          message: stale
            ? 'The workflow or selection changed. Close this dialog and refresh the run.'
            : 'Verification failed. Check GitHub access and try again.',
        })
      })
    return () => controller.abort()
  }, [run, data, ids, state])
  const channels = [
    ...new Set([
      'engineering',
      'review',
      'general',
      ...target.posts
        .filter((p) => p.repo === target.project && !p.assignment && validChannel.test(p.channel))
        .map((p) => p.channel),
    ]),
  ]
  const busy = state.phase === 'checking'
  const locked = busy || state.phase === 'stale'
  return (
    <Dialog
      open={state.phase !== 'closed'}
      onOpenChange={(open) => send({ type: open ? 'open' : 'close' })}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={disabled}>
          <MessagesSquare />
          Discuss in Team
        </Button>
      </DialogTrigger>
      {state.phase !== 'closed' && (
        <DialogContent className="gh-share gh-ci-share">
          <DialogHeader>
            <DialogTitle>Discuss CI failures</DialogTitle>
            <DialogDescription>
              Post selected failures to <bdi>{target.project}</bdi>. No logs, GitHub comments or
              agent launches.
            </DialogDescription>
          </DialogHeader>
          <div className="gh-share-scroll">
            <div className="gh-share-preview">
              <span className="flex items-center gap-2">
                <Workflow className="size-3.5 shrink-0" />
                {topic.repo} · Run #{topic.run} · Attempt {topic.attempt}
              </span>
              <strong>
                <bdi>{topic.name}</bdi>
              </strong>
              <Button
                className="justify-self-start"
                type="button"
                variant="ghost"
                size="xs"
                title={topic.head}
                aria-label={'Commit ' + topic.head.slice(0, 10) + ' · Copy full commit'}
                onClick={() => copy(topic.head)}
              >
                <code>Commit {topic.head.slice(0, 10)}</code>
                <Copy aria-hidden />
              </Button>
              {topic.jobs.map((j) => (
                <div className="mt-1 grid gap-1 border-t pt-2" key={j.id}>
                  <bdi>{j.name}</bdi>
                  {j.steps.map((s) => (
                    <span key={s.number}>
                      Step {s.number} · <bdi>{s.name}</bdi>
                    </span>
                  ))}
                  {!j.steps.length && <span>No failed step reported</span>}
                  {j.omitted > 0 && (
                    <span>{j.omitted} additional failed or unloaded steps omitted</span>
                  )}
                </div>
              ))}
            </div>
            <form
              id="ci-discussion"
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault()
                if (!locked) send({ type: 'confirm' })
              }}
            >
              <Field>
                <FieldLabel>Channel</FieldLabel>
                <div inert={locked}>
                  <Choice
                    label="Channel"
                    options={channels}
                    value={state.channel}
                    onChange={(value) => send({ type: 'channel', value })}
                  />
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor="ci-note">Message</FieldLabel>
                <Textarea
                  id="ci-note"
                  value={state.note}
                  readOnly={locked}
                  maxLength={ciNoteLimit}
                  placeholder="What should the team investigate?"
                  onChange={(e) => send({ type: 'note', value: e.target.value })}
                />
              </Field>
            </form>
          </div>
          <div className="grid gap-2">
            {'message' in state && (
              <p role="alert" className="text-sm text-destructive">
                {state.message}
              </p>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button type="submit" form="ci-discussion" disabled={locked || disabled}>
                {busy
                  ? 'Verifying selection…'
                  : state.phase === 'retry'
                    ? 'Retry verification'
                    : 'Post to Team'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
