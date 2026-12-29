import { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Download,
  GitBranchPlus,
  PackageCheck,
  TriangleAlert,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { excludedFiles, type RepairReview } from '../../shared/repairChanges'
import { repairIdentity } from '../../shared/repairReceipt'
import type { Checkout, TransferResult } from '../../shared/scopes'
import { copy } from './copy'
import './repairDelivery.css'

export type DeliveryState =
  | { phase: 'idle' }
  | { phase: 'verifying' }
  | { phase: 'staging'; branch: string }
  | { phase: 'failed'; message: string }
  | { phase: 'downloaded' }
  | { phase: 'created' | 'opening'; checkout: Checkout; result: TransferResult; error?: string }

type Props = {
  review: RepairReview
  head: string
  state: DeliveryState
  submit: (branch?: string) => void
  open: () => void
  dismiss: () => void
}

type Snapshot = Pick<Props, 'review' | 'head'>

function Revision({ label, value }: { label: string; value: string }) {
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      title={value}
      aria-label={label + ' ' + value.slice(0, 10) + ' · Copy full ' + label}
      onClick={() => copy(value)}
    >
      {label} <code>{value.slice(0, 10)}</code> <Copy aria-hidden />
    </Button>
  )
}

function Scope({ review, head }: Snapshot) {
  const included = review.files.length + review.additions.length
  const excluded = excludedFiles(review)
  const additions = new Set(review.additions.map((file) => file.id))
  return (
    <section className="repair-delivery-scope" aria-label="Approved scope">
      <div className="repair-delivery-refs">
        <Revision label="HEAD" value={head} />
        <Revision label="Revision" value={review.revision} />
      </div>
      <div className="repair-delivery-count">
        <strong>{included} included</strong>
        <span data-excluded={excluded > 0}>{excluded} excluded</span>
      </div>
      <ul aria-label="Delivery files" tabIndex={0}>
        {review.files.map(({ path }) => (
          <li key={'tracked-' + path}>
            <bdi dir="ltr">{path}</bdi>
            <span>Tracked</span>
          </li>
        ))}
        {review.additions.map(({ path, id }) => (
          <li key={id}>
            <bdi dir="ltr">{path}</bdi>
            <span>New</span>
          </li>
        ))}
        {review.untracked
          .filter((file) => !additions.has(file.id))
          .map(({ path, id }) => (
            <li key={id} data-excluded="true">
              <bdi dir="ltr">{path}</bdi>
              <span>Excluded</span>
            </li>
          ))}
        {review.omitted > 0 && (
          <li data-excluded="true">
            {review.omitted} tracked {review.omitted === 1 ? 'file' : 'files'} omitted
            <span>Excluded</span>
          </li>
        )}
        {review.hidden > 0 && (
          <li data-excluded="true">
            {review.hidden} new {review.hidden === 1 ? 'file' : 'files'} without names
            <span>Excluded</span>
          </li>
        )}
      </ul>
      <p>Ignored files and changes inside submodules are outside this scope.</p>
    </section>
  )
}

function WorktreeResult({
  state,
  open,
}: {
  state: Extract<DeliveryState, { checkout: Checkout }>
  open: Props['open']
}) {
  const { checkout, result } = state
  const staged = result.phase === 'staged'
  const opening = state.phase === 'opening'
  return (
    <>
      <Alert role={staged ? 'status' : 'alert'} data-success={staged}>
        {staged ? <CheckCircle2 aria-hidden /> : <TriangleAlert aria-hidden />}
        <AlertTitle>
          {staged ? 'Staged on ' : 'Inspect new worktree · '}
          <bdi>{checkout.branch}</bdi>
        </AlertTitle>
        <AlertDescription>
          {result.phase === 'incomplete'
            ? result.message
            : 'The source checkout is unchanged. Review the new index before committing.'}
        </AlertDescription>
      </Alert>
      <div className="repair-delivery-path">
        <div>
          Worktree path<code dir="ltr">{checkout.path}</code>
        </div>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          title="Copy worktree path"
          aria-label="Copy worktree path"
          onClick={() => copy(checkout.path)}
        >
          <Copy aria-hidden />
        </Button>
      </div>
      {state.error && !opening && (
        <p className="text-destructive" role="alert">
          {state.error} You can also open this branch from Projects &amp; worktrees.
        </p>
      )}
      <div className="repair-delivery-actions">
        <DialogClose asChild>
          <Button variant="ghost" type="button" disabled={opening}>
            Done
          </Button>
        </DialogClose>
        <Button
          type="button"
          disabled={opening}
          onClick={() => {
            if (!opening) open()
          }}
        >
          {opening ? <Spinner aria-hidden /> : <ArrowUpRight aria-hidden />}
          {opening ? 'Opening…' : 'Open worktree'}
        </Button>
      </div>
    </>
  )
}

function DeliveryForm({ state, submit }: Pick<Props, 'state' | 'submit'>) {
  const id = useId()
  const [method, setMethod] = useState<'download' | 'worktree'>(
    state.phase === 'staging' ? 'worktree' : 'download',
  )
  const [lastAttempt, setLastAttempt] = useState(method)
  const [branch, setBranch] = useState('')
  const editing = state.phase === 'idle' || state.phase === 'failed'
  const stage = method === 'worktree'
  const name = branch.trim()
  const invalidBranch = stage && !!branch && !repairIdentity.shape.branch.safeParse(name).success
  const canSubmit = editing && (!stage || (!!name && !invalidBranch))
  const failure = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (state.phase === 'failed') failure.current?.focus()
  }, [state.phase])
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!canSubmit) return
        setLastAttempt(method)
        if (stage) submit(name)
        else submit()
      }}
    >
      <Tabs
        value={method}
        onValueChange={(next) => {
          if (editing && (next === 'download' || next === 'worktree')) setMethod(next)
        }}
      >
        <TabsList aria-label="Delivery method">
          <TabsTrigger value="download" disabled={!editing}>
            Download patch
          </TabsTrigger>
          <TabsTrigger value="worktree" disabled={!editing}>
            New worktree
          </TabsTrigger>
        </TabsList>
        <TabsContent value="download">
          Verify and download a <code>.patch</code> file. Your checkout stays unchanged.
        </TabsContent>
        <TabsContent value="worktree">
          <Field>
            <FieldLabel htmlFor={id}>New branch</FieldLabel>
            <Input
              id={id}
              required
              maxLength={80}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              placeholder="fix/checkout-discounts"
              aria-describedby={id + '-hint'}
              aria-invalid={invalidBranch}
              readOnly={!editing}
              value={state.phase === 'staging' ? state.branch : branch}
              onChange={(event) => {
                if (editing) setBranch(event.target.value)
              }}
            />
            <p
              id={id + '-hint'}
              aria-live="polite"
              className={invalidBranch ? 'text-destructive' : undefined}
            >
              {invalidBranch
                ? 'Enter a valid branch name, such as fix/checkout-discounts.'
                : 'Verify and stage the patch in a separate worktree at HEAD.'}
            </p>
          </Field>
        </TabsContent>
      </Tabs>
      {state.phase === 'failed' && (
        <Alert ref={failure} tabIndex={-1}>
          <TriangleAlert aria-hidden />
          <AlertTitle>
            {lastAttempt === 'worktree' ? 'Worktree delivery failed' : 'Patch download failed'}
          </AlertTitle>
          <AlertDescription>
            {state.message}
            {lastAttempt === 'download' && (
              <span>To refresh, choose Cancel, then Refresh repair changes.</span>
            )}
            {lastAttempt === 'worktree' && !state.message.includes('Projects & worktrees') && (
              <span>Check Delivery history or Projects &amp; worktrees before retrying.</span>
            )}
          </AlertDescription>
        </Alert>
      )}
      <div className="repair-delivery-actions">
        <DialogClose asChild>
          <Button variant="ghost" type="button" disabled={!editing}>
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={!canSubmit}>
          {!editing ? (
            <Spinner aria-hidden />
          ) : stage ? (
            <GitBranchPlus aria-hidden />
          ) : (
            <Download aria-hidden />
          )}
          <span aria-live="polite">
            {state.phase === 'staging'
              ? 'Verifying and creating…'
              : state.phase === 'verifying'
                ? 'Verifying…'
                : stage
                  ? 'Create and stage'
                  : 'Verify and download'}
          </span>
        </Button>
      </div>
    </form>
  )
}

export function RepairDeliveryView({ review, head, state, submit, open, dismiss }: Props) {
  // Keep the operator's original selection visible if a refresh replaces the preview.
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const busy = state.phase === 'verifying' || state.phase === 'staging' || state.phase === 'opening'
  const stale = snapshot && (snapshot.head !== head || snapshot.review.revision !== review.revision)
  const completed =
    state.phase === 'downloaded' || state.phase === 'created' || state.phase === 'opening'
  const title = useRef<HTMLHeadingElement>(null)
  const outcome = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (completed) outcome.current?.focus()
  }, [completed])
  return (
    <Dialog
      open={!!snapshot}
      onOpenChange={(next) => {
        if (busy) return
        if (next) setSnapshot({ review, head })
        else {
          setSnapshot(null)
          dismiss()
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          disabled={!head || (!review.files.length && !review.additions.length)}
        >
          <PackageCheck aria-hidden /> Deliver fix
        </Button>
      </DialogTrigger>
      <DialogContent
        className="repair-delivery"
        showCloseButton={!busy}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          title.current?.focus()
        }}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault()
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault()
        }}
      >
        <DialogHeader>
          <DialogTitle tabIndex={-1} ref={title}>
            Deliver fix
          </DialogTitle>
          <DialogDescription>Approved files only. No commit or push.</DialogDescription>
        </DialogHeader>
        {snapshot && <Scope {...snapshot} />}
        {completed ? (
          <div ref={outcome} tabIndex={-1} className="repair-delivery-outcome">
            {state.phase === 'downloaded' ? (
              <>
                <Alert role="status" data-success="true">
                  <CheckCircle2 aria-hidden />
                  <AlertTitle>Patch verified</AlertTitle>
                  <AlertDescription>Download started for the approved revision.</AlertDescription>
                </Alert>
                <div className="repair-delivery-actions">
                  <DialogClose asChild>
                    <Button type="button">Done</Button>
                  </DialogClose>
                </div>
              </>
            ) : (
              <WorktreeResult state={state} open={open} />
            )}
          </div>
        ) : stale && !busy ? (
          <Alert>
            <TriangleAlert aria-hidden />
            <AlertDescription>
              The preview changed. Close this dialog and review the current checkout before
              delivering.
            </AlertDescription>
          </Alert>
        ) : (
          <DeliveryForm state={state} submit={submit} />
        )}
      </DialogContent>
    </Dialog>
  )
}
