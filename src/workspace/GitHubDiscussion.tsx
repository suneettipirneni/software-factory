import { useRef, useState, useReducer } from 'react'
import { ChevronDown, MessagesSquare, TextQuote, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { Choice } from '../ui'
import type { WorkItem } from '../../shared/github'
import { topicFor, type GitHubTopic } from '../../shared/githubTopic'
import {
  githubDiscussion,
  editQuote,
  cleanExcerpt,
  excerptLimit,
  noteLimit,
  type ShareTarget,
} from '../team/githubDiscussion'

type Props = {
  target: ShareTarget
  repo: string
  kind: GitHubTopic['kind']
  item: WorkItem
  disabled: boolean
}
export function GitHubDiscussion({ target, repo, kind, item, disabled }: Props) {
  const topic = topicFor(repo, kind, item)
  if (!topic) return null
  const link = githubDiscussion(target.project, topic, target.posts)
  if (link.phase === 'unavailable')
    return <small role="alert">Conflicting Team links. Review the project before sharing.</small>
  return (
    <>
      {link.phase !== 'unlinked' && (
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => target.open(link.root)}
        >
          <MessagesSquare data-icon="inline-start" />
          Open Team thread
        </Button>
      )}
      {link.phase === 'older' && (
        <span className="text-xs text-muted-foreground">
          Team has a newer snapshot. Refresh GitHub.
        </span>
      )}
      {(link.phase === 'unlinked' || link.phase === 'updated') && (
        <Dialog>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline" disabled={disabled}>
              <MessagesSquare data-icon="inline-start" />
              {link.phase === 'updated' ? 'Share update' : 'Discuss in Team'}
            </Button>
          </DialogTrigger>
          <DialogContent className="gh-share">
            <ShareForm
              key={JSON.stringify([target.project, topic])}
              topic={topic}
              target={target}
              previous={link.phase === 'updated' ? link.latest : undefined}
              description={item.body}
              disabled={disabled}
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
function ShareForm({
  topic,
  target,
  previous,
  description,
  disabled,
}: {
  topic: GitHubTopic
  target: ShareTarget
  previous?: ShareTarget['posts'][number]
  description: string
  disabled: boolean
}) {
  const [channel, setChannel] = useState(
    previous?.channel ?? (topic.kind === 'issues' ? 'engineering' : 'review'),
  )
  const [note, edit] = useState('')
  const [quote, send] = useReducer(editQuote, { phase: 'empty', text: '' })
  const excerpt = quote.text
  const rejected = quote.phase === 'rejected'
  const [count, measure] = useState(0)
  const [error, fail] = useState('')
  const source = useRef<HTMLTextAreaElement>(null)
  const channels = [
    ...new Set([
      'engineering',
      'review',
      'general',
      ...target.posts
        .filter(
          (p) => p.repo === target.project && /^[a-z0-9_-]{1,32}$/.test(p.channel) && !p.assignment,
        )
        .map((p) => p.channel),
    ]),
  ]
  function select() {
    const el = source.current
    if (!el) return
    const value = el.value.slice(el.selectionStart, el.selectionEnd)
    const action = { type: 'replace' as const, value }
    send(action)
    if (editQuote(quote, action).phase === 'rejected') el.focus()
    fail('')
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{previous ? 'Update Team thread' : 'Discuss in Team'}</DialogTitle>
        <DialogDescription>
          Save a local snapshot in <bdi>{target.project}</bdi>. No GitHub comment or agent run.
        </DialogDescription>
      </DialogHeader>
      <div className="gh-share-scroll">
        <div className="gh-share-preview">
          <span>
            {topic.repo} #{topic.number} · {topic.kind === 'issues' ? 'Issue' : 'Pull request'}
          </span>
          <strong>
            <bdi>{topic.title}</bdi>
          </strong>
          {topic.head && (
            <code title={topic.head}>
              {previous?.github?.head && previous.github.head !== topic.head
                ? previous.github.head.slice(0, 8) + ' → '
                : ''}
              {topic.head.slice(0, 8)}
            </code>
          )}
          <span>Updated {new Date(topic.updatedAt).toLocaleString()}</span>
        </div>
        <form
          id="share-to-team"
          onSubmit={(e) => {
            e.preventDefault()
            if (disabled || rejected) return
            try {
              const post = target.share({
                project: target.project,
                channel,
                note,
                excerpt,
                topic,
                previous: previous?.id,
              })
              target.open(post)
            } catch (err) {
              fail(err instanceof Error ? err.message : 'Unable to share this item.')
            }
          }}
        >
          <FieldGroup className="gap-3">
            <Field className="gap-1.5">
              <FieldLabel>Channel</FieldLabel>
              {previous ? (
                <span>#{channel}</span>
              ) : (
                <Choice
                  label="Team channel"
                  options={channels.map((c) => '#' + c)}
                  value={'#' + channel}
                  onChange={(v) => setChannel(v.slice(1))}
                />
              )}
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="share-note">Message</FieldLabel>
              <Textarea
                id="share-note"
                placeholder="What should the team look into?"
                value={note}
                maxLength={noteLimit}
                onChange={(e) => edit(e.target.value)}
              />
            </Field>
            {!!description && (
              <Collapsible>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost" size="sm">
                    <TextQuote data-icon="inline-start" />
                    Quote description
                    <ChevronDown data-icon="inline-end" />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="flex flex-col items-start gap-2 py-1">
                    <Textarea
                      ref={source}
                      className="gh-quote"
                      readOnly
                      aria-label="GitHub description"
                      aria-invalid={rejected}
                      aria-describedby={rejected ? 'quote-error quote-count' : 'quote-count'}
                      onSelect={(e) => {
                        const el = e.currentTarget
                        measure(
                          cleanExcerpt(el.value.slice(el.selectionStart, el.selectionEnd)).length,
                        )
                      }}
                      value={description}
                    />
                    <div className="flex flex-wrap gap-1.5 items-center justify-between w-full">
                      <Button type="button" variant="secondary" size="xs" onClick={select}>
                        Use selected text
                      </Button>
                      <span className="text-xs text-muted-foreground" id="quote-count">
                        {count.toLocaleString()} / {excerptLimit.toLocaleString()} selected
                      </span>
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )}
            {excerpt && (
              <div className="gh-share-preview">
                <div className="flex items-center justify-between">
                  <span>Quoted text · {excerpt.length} characters</span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    type="button"
                    aria-label="Remove quote"
                    onClick={() => send({ type: 'remove' })}
                  >
                    <X />
                  </Button>
                </div>
                <blockquote>{excerpt}</blockquote>
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </FieldGroup>
        </form>
      </div>
      <div className="grid gap-2">
        {rejected && (
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <span role="alert" id="quote-error" className="text-sm text-destructive">
              Select 1–{excerptLimit.toLocaleString()} characters.
            </span>
            <Button
              variant="outline"
              size="xs"
              type="button"
              onClick={() => send({ type: 'keep' })}
            >
              {excerpt ? 'Keep previous quote' : 'Skip quote'}
            </Button>
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancel
            </Button>
          </DialogClose>
          <Button disabled={disabled || rejected} form="share-to-team" type="submit">
            {previous ? 'Post update' : 'Post to Team'}
          </Button>
        </DialogFooter>
      </div>
    </>
  )
}
