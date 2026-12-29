import { useId, useRef, useState } from 'react'
import { ChevronDown, GitBranch, MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { branchContext, type BranchTopic } from '../../shared/branchTopic'
import type { TeamPost } from '../../shared/contracts'
import { shortRef } from '../workspace/branchFlow'
import './repairBrief.css'

export type RepairFields = {
  branch: string
  title: string
  instructions: string
  checks: string
  selected: string[]
}

type Props = {
  topic: BranchTopic
  replies: TeamPost[]
  value: RepairFields
  onChange: (next: RepairFields) => void
  disabled: boolean
}

const replyLimit = 6
const characterLimit = 6000

function Snapshot({
  topic,
  count,
  showReplies,
}: {
  topic: BranchTopic
  count: number
  showReplies?: () => void
}) {
  return (
    <Collapsible className="repair-source">
      <div className="repair-source-row">
        <GitBranch className="size-3.5 shrink-0" aria-hidden />
        <bdi title={topic.branch}>{shortRef(topic.branch)}</bdi>
        <code title={topic.head}>{topic.head.slice(0, 10)}</code>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" size="xs">
            Revision details <ChevronDown aria-hidden />
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <dl>
          <dt>Head</dt>
          <dd>
            {topic.branch}
            <br />
            {topic.head}
          </dd>
          <dt>Base</dt>
          <dd>
            {topic.base}
            <br />
            {topic.tip}
          </dd>
          <dt>Merge base</dt>
          <dd>{topic.ancestor}</dd>
        </dl>
      </CollapsibleContent>
      <div className="repair-scope">
        {topic.paths.length ? (
          <ul aria-label="Selected paths" className="repair-paths" tabIndex={0}>
            {topic.paths.map((path) => (
              <li key={path}>
                <bdi>
                  {/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(path) ? branchContext(path) : path}
                </bdi>
              </li>
            ))}
          </ul>
        ) : (
          <span>Entire branch comparison</span>
        )}
        {showReplies && (
          <Button type="button" size="xs" variant="link" onClick={showReplies}>
            <MessagesSquare aria-hidden />
            {count
              ? count + (count === 1 ? ' reply selected' : ' replies selected')
              : 'Choose replies'}
          </Button>
        )}
      </div>
      <p>New worktree at this commit. Local edits stay here. No agents start.</p>
    </Collapsible>
  )
}

type ReplyState = 'included' | 'available' | 'full' | 'too-long' | 'over-budget'

function replyState(post: TeamPost, ids: Set<string>, characters: number): ReplyState {
  if (ids.has(post.id)) return 'included'
  if (post.body.length > characterLimit) return 'too-long'
  if (ids.size >= replyLimit) return 'full'
  if (characters + post.body.length > characterLimit) return 'over-budget'
  return 'available'
}

function Reply({
  post,
  number,
  state,
  disabled,
  change,
}: {
  post: TeamPost
  number: number
  state: ReplyState
  disabled: boolean
  change: (checked: boolean) => void
}) {
  const id = useId()
  const [preview, setPreview] = useState(false)
  const included = state === 'included'
  const reason = {
    'too-long': 'This reply alone exceeds 6,000 characters.',
    'over-budget': 'Remove another reply to fit this one.',
    full: 'Remove a reply to add another.',
    included: '',
    available: '',
  }[state]
  const label = 'reply from ' + post.author + ', ' + number
  return (
    <Collapsible
      className="repair-reply"
      open={included || preview}
      onOpenChange={setPreview}
      data-included={included}
    >
      <div className="repair-reply-header">
        <Checkbox
          id={id}
          aria-label={'Include ' + label}
          aria-describedby={id + '-info'}
          disabled={disabled || !!reason}
          checked={included}
          onCheckedChange={(checked) => {
            if (disabled || reason || checked === 'indeterminate' || checked === included) return
            change(checked)
          }}
        />
        <FieldLabel htmlFor={id}>
          <bdi>{post.author}</bdi>
        </FieldLabel>
        <time title={new Date(post.created).toLocaleString()}>
          {new Date(post.created).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          })}
        </time>
        {!included && (
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={(preview ? 'Collapse ' : 'Preview ') + label}
            >
              <ChevronDown aria-hidden />
            </Button>
          </CollapsibleTrigger>
        )}
      </div>
      <div className="repair-reply-detail">
        <span id={id + '-info'} className={reason && state !== 'full' ? '' : 'sr-only'}>
          {reason || post.body.length.toLocaleString() + ' characters'}
        </span>
        {!included && !preview && <div className="truncate">{post.body}</div>}
        <CollapsibleContent>
          <div className="repair-quote">{post.body}</div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}

export function RepairBrief({ topic, replies, value, onChange, disabled }: Props) {
  const id = useId()
  const previews = useRef<HTMLDivElement>(null)
  const selected = new Set(value.selected)
  const included = replies.filter((post) => selected.has(post.id))
  const chars = included.reduce((total, post) => total + post.body.length, 0)
  const missing = value.selected.length !== included.length
  const checks = value.checks.split(/\r?\n/).filter((line) => line.trim())
  const longLine = checks.some((line) => line.trim().length > 300)
  function update(patch: Partial<RepairFields>) {
    if (!disabled) onChange({ ...value, ...patch })
  }

  function showReplies() {
    const region = previews.current
    if (!region) return
    const first = region.querySelector<HTMLButtonElement>('[role="checkbox"][aria-checked="true"]')
    const target = first && !first.disabled ? first : region
    if (target === region) region.scrollTop = 0
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center' })
  }

  return (
    <FieldGroup className="repair-brief">
      <Snapshot
        topic={topic}
        count={included.length}
        showReplies={replies.length ? showReplies : undefined}
      />
      <div className="repair-identity">
        <Field>
          <FieldLabel htmlFor={id + '-branch'}>New branch</FieldLabel>
          <Input
            id={id + '-branch'}
            disabled={disabled}
            maxLength={80}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            className="font-mono"
            placeholder="fix/…"
            value={value.branch}
            onChange={(event) => update({ branch: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={id + '-title'}>Goal title</FieldLabel>
          <Textarea
            id={id + '-title'}
            rows={1}
            className="repair-title"
            aria-multiline={false}
            disabled={disabled}
            maxLength={120}
            value={value.title}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
            }}
            onChange={(event) => update({ title: event.target.value.replace(/\r?\n/g, ' ') })}
          />
        </Field>
      </div>
      <Field>
        <div className="repair-field-head">
          <FieldLabel htmlFor={id + '-instructions'}>Instructions</FieldLabel>
          <span>{value.instructions.length.toLocaleString()} / 4,000</span>
        </div>
        <Textarea
          id={id + '-instructions'}
          disabled={disabled}
          maxLength={4000}
          rows={3}
          placeholder="Describe the fix and what should stay unchanged."
          value={value.instructions}
          onChange={(event) => update({ instructions: event.target.value })}
        />
      </Field>
      <Field>
        <div className="repair-field-head">
          <FieldLabel htmlFor={id + '-checks'}>Acceptance checks</FieldLabel>
          <span>{checks.length} / 8</span>
        </div>
        <Textarea
          id={id + '-checks'}
          disabled={disabled}
          rows={2}
          className="repair-checks"
          aria-invalid={longLine || checks.length > 8}
          aria-describedby={id + '-checks-help'}
          value={value.checks}
          placeholder="Enter one check per line."
          onChange={(event) => update({ checks: event.target.value })}
        />
        <FieldDescription id={id + '-checks-help'}>
          {checks.length > 8
            ? 'Keep at most 8 checks.'
            : longLine
              ? 'Shorten each check to 300 characters or fewer.'
              : '1–8 checks, one per line, up to 300 characters each.'}
        </FieldDescription>
      </Field>
      <FieldSet className="repair-context">
        <FieldLegend variant="label" className={replies.length ? 'sr-only' : ''}>
          Saved replies
        </FieldLegend>
        {replies.length > 0 && (
          <>
            <div className="repair-field-head">
              <strong aria-hidden>Saved replies</strong>
              <span role="status">
                {selected.size} / {replyLimit} selected · {chars.toLocaleString()} / 6,000
                characters
              </span>
              {selected.size > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={disabled}
                  aria-label="Clear selected replies"
                  onClick={() => update({ selected: [] })}
                >
                  Clear
                </Button>
              )}
            </div>
            <FieldDescription>
              {selected.size >= replyLimit &&
                replies.length > selected.size &&
                'Remove a reply to add another. '}
              Only checked replies are quoted. The original post stays in Team.
            </FieldDescription>
          </>
        )}
        {missing && (
          <div role="alert">
            Selected replies are unavailable.{' '}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={disabled}
              onClick={() => update({ selected: included.map((post) => post.id) })}
            >
              Remove unavailable replies
            </Button>
          </div>
        )}
        {replies.length ? (
          <div
            ref={previews}
            className="repair-replies"
            role="region"
            aria-label="Reply previews"
            tabIndex={0}
          >
            {replies.map((post, index) => (
              <Reply
                key={post.id}
                post={post}
                number={index + 1}
                disabled={disabled}
                state={replyState(post, selected, chars)}
                change={(checked) =>
                  update({
                    selected: checked
                      ? [...value.selected, post.id]
                      : value.selected.filter((item) => item !== post.id),
                  })
                }
              />
            ))}
          </div>
        ) : (
          <FieldDescription>No saved replies to include.</FieldDescription>
        )}
      </FieldSet>
    </FieldGroup>
  )
}
