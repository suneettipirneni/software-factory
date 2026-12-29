import { delegationFrom } from '../../shared/delegation'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, MessagesSquare, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { Choice, Dialog } from '../ui'
import {
  branchBody,
  branchDiscussion,
  branchNoteLimit,
  type BranchBrief,
} from '../team/branchDiscussion'
import type { BranchTopic } from '../../shared/branchTopic'
import type { BranchComparison } from '../../shared/branchReview'
import type { TeamPost } from '../../shared/contracts'
import { shortRef, revision, checkSnapshot } from './branchFlow'
import { request } from './storage'
import type { Draft } from './library'

export type BranchTarget = {
  project: string
  posts: TeamPost[]
  share: (brief: BranchBrief) => TeamPost
  open: (post: TeamPost) => void
}
type Intent = 'share' | 'draft'
type Action =
  | { phase: 'idle' }
  | { phase: 'editing' }
  | { phase: 'checking'; intent: Intent }
  | { phase: 'failed'; intent: Intent; message: string }

export function BranchActions({
  target,
  topic,
  start,
}: {
  target: BranchTarget
  topic: BranchTopic
  start: (draft: Draft) => void
}) {
  const [action, set] = useState<Action>({ phase: 'idle' })
  const [channel, choose] = useState('review')
  const [note, edit] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const busy = action.phase === 'checking'
  const form = action.phase === 'editing' || ('intent' in action && action.intent === 'share')
  const { project, posts } = target
  const link = branchDiscussion(project, topic, posts)
  const channels = [
    ...new Set([
      'review',
      'engineering',
      'general',
      ...posts
        .filter((p) => p.repo === project && /^[a-z0-9_-]{1,32}$/.test(p.channel))
        .map((p) => p.channel),
    ]),
  ]
  const problem = action.phase === 'failed' && (
    <Alert variant="destructive">
      <AlertDescription>{action.message}</AlertDescription>
    </Alert>
  )
  const cancel = () => {
    active.current?.abort()
    active.current = null
    set({ phase: 'idle' })
    edit('')
  }
  async function submit(intent: Intent) {
    if (active.current) return
    const attempt = new AbortController()
    active.current = attempt
    set({ phase: 'checking', intent })
    try {
      const checked = await request<BranchComparison>(
        'branch-review',
        { action: 'compare', ...revision(topic) },
        attempt.signal,
      )
      if (attempt.signal.aborted) return
      checkSnapshot(topic, checked)
      if (intent === 'share') {
        const root = target.share({ topic, channel, note, project })
        target.open(root)
      } else {
        start({
          repo: project,
          profile: 'Reviewer',
          title: ('Review ' + shortRef(topic.branch) + ' against ' + shortRef(topic.base)).slice(
            0,
            120,
          ),
          instructions: branchBody(
            topic,
            'Review this local Git comparison. Verify both refs still match the listed commits before reviewing. Stop and report any mismatch. Use read-only commands. Report actionable findings by priority with path, line, observed impact and a regression test. Include checks performed and residual risk.',
          ),
          delegation: link.phase === 'linked' ? delegationFrom(link.root, target.posts) : undefined,
        })
      }
      set({ phase: 'idle' })
    } catch (error) {
      if (!attempt.signal.aborted)
        set({
          phase: 'failed',
          intent,
          message:
            error instanceof Error
              ? error.message
              : 'Could not verify the branch. Refresh and retry.',
        })
    } finally {
      if (active.current === attempt) active.current = null
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() =>
          link.phase === 'linked' ? target.open(link.root) : set({ phase: 'editing' })
        }
      >
        <MessagesSquare data-icon="inline-start" />
        {link.phase === 'linked' ? 'Open Team thread' : 'Discuss in Team'}
      </Button>
      <Button size="sm" disabled={busy} onClick={() => void submit('draft')}>
        {busy && !form ? <Loader2 className="animate-spin" /> : <ArrowUpRight />} Draft review
      </Button>
      {!form && problem}
      {form && (
        <Dialog title="Discuss branch in Team" close={cancel}>
          <FieldGroup>
            <div className="branch-summary">
              <strong>
                <bdi>{shortRef(topic.branch)}</bdi> → <bdi>{shortRef(topic.base)}</bdi>
              </strong>
              <span>
                {project} ·{' '}
                {topic.paths.length ? topic.paths.length + ' selected' : 'Entire branch'}
              </span>
              <code>
                From {topic.ancestor.slice(0, 10)} to {topic.head.slice(0, 10)}
              </code>
              {!!topic.paths.length && (
                <div className="max-h-28 overflow-auto">
                  {topic.paths.map((path) => (
                    <code key={path} className="block">
                      <bdi>{path}</bdi>
                    </code>
                  ))}
                </div>
              )}
            </div>
            <Field>
              <FieldLabel>Channel</FieldLabel>
              <Choice label="Channel" options={channels} value={channel} onChange={choose} />
            </Field>
            <Field>
              <FieldLabel htmlFor="branch-note">Message</FieldLabel>
              <Textarea
                id="branch-note"
                disabled={busy}
                value={note}
                placeholder="What should reviewers check?"
                maxLength={branchNoteLimit}
                onChange={(e) => edit(e.target.value)}
              />
            </Field>
            <p className="text-xs text-muted-foreground">
              Shares your message, branch names, commit IDs and selected paths in this local
              project. Code stays out of the post. You choose when to involve agents.
            </p>
            {link.phase === 'unavailable' && (
              <p role="alert">Conflicting Team record. Check the saved discussion.</p>
            )}
            {problem}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={cancel}>
                Cancel
              </Button>
              <Button
                disabled={busy || link.phase !== 'unlinked'}
                onClick={() => void submit('share')}
              >
                {busy ? 'Checking branches…' : 'Post to Team'}
              </Button>
            </div>
          </FieldGroup>
        </Dialog>
      )}
    </>
  )
}
