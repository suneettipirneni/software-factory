import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { canSubmit, compare, revise } from './knowledgeReview'
import { MultiFileDiff } from '@pierre/diffs/react'
import { ArrowLeft, ArrowRightLeft, ChevronRight, FileCheck2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Empty, EmptyTitle, EmptyDescription } from '@/components/ui/empty'
import { Field, FieldGroup, FieldLabel, FieldDescription } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { connected, flushWrites, request, stored, workspaceId } from './storage'
import type { Library, RecordItem } from './library'
import {
  extraParagraphs,
  knowledgeHealth,
  prepareRevision,
  recentlyReviewed,
  reviewDays,
  reviewKey,
  sameLibrary,
  type Finding,
} from './knowledgeHealth'

type Props = { library: Library; onClose: () => void }
type Reviews = Record<string, number>

function loadReviews(key: string): Reviews {
  try {
    const reviews = JSON.parse(localStorage.getItem(key) || '{}')
    return Object.fromEntries(
      Object.entries(reviews).filter(
        ([, time]) => typeof time === 'number' && recentlyReviewed(time, Date.now()),
      ),
    ) as Reviews
  } catch {
    return {}
  }
}

export default function KnowledgeHealthDialog({ library, onClose }: Props) {
  const key = 'factory.knowledge.reviews.' + JSON.stringify([workspaceId, library.repo])
  const [reviews, setReviews] = useState(() => loadReviews(key))
  const [reviewed, setReviewed] = useState(false)
  const [current, select] = useState<Finding>()
  const { findings, total } = useMemo(
    () => knowledgeHealth(library.data, library.repo, Date.now()),
    [library.data, library.repo],
  )
  const matches = findings.filter((f) => Boolean(reviews[reviewKey(f)]) === reviewed)
  const count = findings.length - matches.length
  function mark(finding: Finding) {
    const next = { ...reviews }
    if (reviewed) delete next[reviewKey(finding)]
    else next[reviewKey(finding)] = Date.now()
    setReviews(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      toast.error('Review status will only last until this dialog closes.')
    }
    select(undefined)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] min-w-0 grid-cols-1 gap-2 overflow-auto sm:gap-4 sm:max-w-2xl [overflow-wrap:anywhere]">
        <DialogHeader className="pr-6">
          <DialogTitle className="flex items-center gap-2">
            <FileCheck2 />
            Knowledge health
          </DialogTitle>
          <DialogDescription>
            {library.repo} · {total} {total === 1 ? 'reference' : 'references'} including shared
            notes
          </DialogDescription>
        </DialogHeader>
        {current ? (
          <Comparison
            library={library}
            item={current}
            reviewed={reviewed}
            mark={() => mark(current)}
            back={() => select(undefined)}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3>
                {reviewed ? 'Reviewed on this device' : 'Needs review'} · {matches.length}
              </h3>
              {(count > 0 || reviewed) && (
                <Button variant="outline" size="sm" onClick={() => setReviewed(!reviewed)}>
                  {reviewed ? 'Show pending' : 'Show reviewed'} ({count})
                </Button>
              )}
            </div>
            {!matches.length ? (
              <Empty>
                <EmptyTitle>{reviewed ? 'No reviewed items' : 'Nothing to review'}</EmptyTitle>
                <EmptyDescription>
                  Checks compare current text and flag references last edited at least {reviewDays}{' '}
                  days ago. Undated notes skip the age check.
                </EmptyDescription>
              </Empty>
            ) : (
              <div className="flex max-h-[50dvh] min-w-0 flex-col gap-1 overflow-auto">
                {matches.map((finding) => (
                  <Button
                    key={reviewKey(finding)}
                    variant="ghost"
                    className="h-auto justify-start gap-2 py-2"
                    onClick={() => select(finding)}
                  >
                    <Badge variant="secondary">{finding.label}</Badge>
                    <span className="flex min-w-0 flex-1 flex-col gap-1 text-left whitespace-normal">
                      <span>
                        {finding.target.name}
                        {finding.source && ' ↔ ' + finding.source.name}
                      </span>
                      <span className="text-xs text-muted-foreground">{finding.evidence}</span>
                    </span>
                    <ChevronRight data-icon="inline-end" />
                  </Button>
                ))}
              </div>
            )}
            <DialogFooter className="max-[500px]:-mx-[14px] max-[500px]:-mb-[14px]">
              <p className="mr-auto text-xs text-muted-foreground">
                Review marks stay on this device for {reviewDays} days or until a reference changes.
              </p>
              <Button variant="outline" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function caption(item: RecordItem) {
  return (
    item.name + ' · v' + ((item.history?.length || 0) + 1) + ' · ' + (item.repo || 'All projects')
  )
}

function Comparison({
  library,
  item,
  reviewed,
  mark,
  back,
}: {
  library: Library
  item: Finding
  reviewed: boolean
  mark: () => void
  back: () => void
}) {
  const [state, send] = useReducer(revise, item, compare)
  const { review, draft, confirmed } = state
  const { target, source } = review
  const busy = state.stage === 'checking'
  const error = state.stage === 'failed' ? state.message : ''
  const attempt = useRef(0)
  useEffect(
    () => () => {
      attempt.current++
    },
    [],
  )
  const edit = (body: string) => send({ type: 'edit', body })
  const changed = draft !== target.body
  const previous = target.history?.at(-1)
  const before = source ? target.body : previous?.body
  const after = source?.body ?? target.body
  const additions = source && review.label === 'Overlap' ? extraParagraphs(draft, source.body) : ''
  async function save() {
    if (!canSubmit(state)) return
    const id = ++attempt.current
    send({ type: 'check', attempt: id })
    try {
      // Library writes replace the whole collection. Check persisted data too
      // so a review opened before a second window edited it cannot blindly save.
      await flushWrites()
      const records = connected
        ? (await request<{ library?: RecordItem[] }>('state')).library
        : stored<RecordItem[]>('library', [])
      if (attempt.current !== id) return
      if (!records || !sameLibrary(records, library.data))
        throw Error('The library changed. Reload before saving this draft.')
      if (!library.save(prepareRevision(records, library.repo, review, draft), confirmed))
        throw Error('Unable to apply the revision. Reopen the review.')
      toast.success('Updated ' + target.name + ' · v' + ((target.history?.length || 0) + 2))
      back()
    } catch (cause) {
      if (attempt.current === id)
        send({
          type: 'fail',
          attempt: id,
          message: cause instanceof Error ? cause.message : 'Could not check the current version.',
        })
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={back}>
          <ArrowLeft data-icon="inline-start" />
          All findings
        </Button>
        <Badge variant="secondary">{review.label}</Badge>
        <span className="text-xs text-muted-foreground">{review.evidence}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <p>{caption(target)}</p>
        {source ? (
          <p className="text-muted-foreground">Compared with {caption(source)}</p>
        ) : (
          <p className="text-muted-foreground">
            Edited {new Date(target.savedAt!).toLocaleDateString()}
            {previous && ' · Changes since v' + target.history!.length}
          </p>
        )}
        <div className="max-h-[26dvh] min-w-0 overflow-auto rounded-md border [--diffs-font-family:var(--font-mono)] [--diffs-font-size:12px]">
          {before === undefined || before === after || review.label === 'Duplicate' ? (
            <pre className="p-3 text-xs whitespace-pre-wrap">{after}</pre>
          ) : (
            <MultiFileDiff
              oldFile={{ name: 'reference.md', contents: before + '\n' }}
              newFile={{ name: 'reference.md', contents: after + '\n' }}
              options={{
                themeType: 'dark',
                diffStyle: 'unified',
                disableFileHeader: true,
                overflow: 'wrap',
              }}
            />
          )}
        </div>
      </div>
      <FieldGroup className="gap-2">
        <Field>
          <FieldLabel htmlFor="revision-draft">New version of {target.name}</FieldLabel>
          <Textarea
            id="revision-draft"
            disabled={busy}
            className="max-h-[16dvh] min-h-20 sm:max-h-[26dvh] sm:min-h-28"
            value={draft}
            onChange={(event) => edit(event.target.value)}
          />
          <FieldDescription>
            {source && 'The other reference stays intact. '}Earlier versions stay available.
          </FieldDescription>
        </Field>
        <div className="flex flex-wrap gap-1">
          {source && source.repo === target.repo && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || changed}
              onClick={() => send({ type: 'swap' })}
            >
              <ArrowRightLeft data-icon="inline-start" />
              Swap destination
            </Button>
          )}
          {source && review.label !== 'Duplicate' && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !additions}
              onClick={() => edit(draft + '\n\n' + additions)}
            >
              Add missing paragraphs
            </Button>
          )}
          {changed && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => edit(target.body)}>
              Reset draft
            </Button>
          )}
        </div>
        {!target.repo && (
          <Field orientation="horizontal">
            <Checkbox
              id="all-projects"
              checked={confirmed}
              disabled={busy}
              onCheckedChange={(value) => send({ type: 'confirm', value: value === true })}
            />
            <FieldLabel htmlFor="all-projects">
              Update this shared reference in all projects
            </FieldLabel>
          </Field>
        )}
      </FieldGroup>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <DialogFooter className="flex-row flex-wrap justify-end max-[500px]:-mx-[14px] max-[500px]:-mb-[14px] max-[500px]:p-2">
        <Button variant="outline" size="sm" disabled={busy || changed} onClick={mark}>
          {reviewed ? 'Reopen review' : 'Mark reviewed'}
        </Button>
        <Button size="sm" disabled={!canSubmit(state)} onClick={save}>
          {busy ? 'Checking revision…' : error ? 'Retry save' : 'Save new version'}
        </Button>
      </DialogFooter>
    </>
  )
}
