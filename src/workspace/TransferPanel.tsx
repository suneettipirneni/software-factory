import { ArrowUpRight, CheckCircle2, Copy, GitBranchPlus, TriangleAlert } from 'lucide-react'
import { useReducer, useRef, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel, FieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { copy } from '../transcript/copy'
import type { ScopeList } from '../../shared/scopes'
import type { PatchSelection } from '../../shared/tree'
import { request, switchWorkspace } from './storage'
import { transferFlow } from './transferFlow'

export function TransferPanel({
  selection,
  commit,
  blocked,
  lock,
}: {
  selection: PatchSelection
  commit?: string
  blocked?: string
  lock: (busy: boolean) => void
}) {
  const [state, send] = useReducer(transferFlow, { phase: 'editing' })
  const [branch, setBranch] = useState('')
  const running = useRef(false)

  async function perform() {
    if (!commit || !branch.trim() || blocked || running.current) return
    if (state.phase !== 'editing' && state.phase !== 'created') return
    running.current = true
    lock(true)
    try {
      if (state.phase === 'created') {
        send({ type: 'open' })
        await switchWorkspace(state.checkout.id)
        return
      }
      send({ type: 'submit' })
      const list = await request<ScopeList>('projects', {
        action: 'transfer',
        head: commit,
        branch: branch.trim(),
        selection,
      })
      const checkout = list.choices.find((item) => item.id === list.selected)
      if (
        !checkout ||
        checkout.branch !== branch.trim() ||
        checkout.head !== commit ||
        !list.transfer
      )
        throw Error('Check Projects & worktrees for the new branch before retrying.')
      send({ type: 'created', checkout, result: list.transfer })
    } catch (error) {
      send({
        type: 'error',
        message:
          error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError)
            ? error.message
            : 'Connection lost. Check Projects & worktrees for the branch before retrying.',
      })
    } finally {
      running.current = false
      lock(false)
    }
  }
  if (!commit || blocked)
    return (
      <Alert role="status">
        <TriangleAlert />
        <AlertDescription>
          {blocked || 'Commit the initial version of this repository before creating a worktree.'}
        </AlertDescription>
      </Alert>
    )
  if (state.phase === 'created' || state.phase === 'opening') {
    const applied = state.result.phase === 'staged'
    return (
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 wrap-anywhere">
        <Alert
          role="status"
          variant={applied ? 'default' : 'destructive'}
          className={applied ? 'border-emerald-400/25 bg-emerald-400/5' : undefined}
        >
          {applied ? <CheckCircle2 className="text-green-400" /> : <TriangleAlert />}
          <AlertTitle className={applied ? 'text-emerald-300' : undefined}>
            {applied ? 'Staged on ' + state.checkout.branch : 'Inspect new worktree'}
          </AlertTitle>
          <AlertDescription className="text-xs leading-relaxed">
            {state.result.phase === 'incomplete'
              ? state.result.message
              : 'Your source checkout is unchanged. Review the new index before committing.'}
          </AlertDescription>
        </Alert>
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">Worktree path</p>
            <code
              dir="rtl"
              className="block truncate text-left text-xs"
              title={state.checkout.path}
            >
              <bdi dir="ltr">{state.checkout.path}</bdi>
            </code>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Copy worktree path"
            aria-label="Copy worktree path"
            onClick={() => copy(state.checkout.path)}
          >
            <Copy />
          </Button>
        </div>
        {state.phase === 'created' && state.error && (
          <p className="text-destructive text-xs" role="alert">
            {state.error}
          </p>
        )}
        <Button disabled={state.phase === 'opening'} onClick={perform}>
          {state.phase === 'opening' ? <Spinner /> : <ArrowUpRight />}
          {state.phase === 'opening' ? 'Opening…' : 'Open worktree'}
        </Button>
      </div>
    )
  }
  const busy = state.phase === 'creating'
  return (
    <form
      className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 wrap-anywhere"
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault()
        void perform()
      }}
    >
      <Field className="gap-1.5">
        <FieldLabel htmlFor="transfer-branch">New branch</FieldLabel>
        <Input
          id="transfer-branch"
          aria-describedby="transfer-hint"
          placeholder="fix/checkout-discounts"
          autoComplete="off"
          spellCheck={false}
          maxLength={80}
          disabled={busy}
          value={branch}
          onChange={(e) => {
            send({ type: 'edit' })
            setBranch(e.target.value)
          }}
        />
        <FieldDescription id="transfer-hint">
          Start at <code>{commit.slice(0, 10)}</code> and stage only the selected revisions in a new
          local worktree. Nothing is committed or pushed.
        </FieldDescription>
      </Field>
      {state.phase === 'editing' && state.error && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <Button disabled={busy || !branch.trim()} type="submit">
        {busy ? <Spinner /> : <GitBranchPlus />}
        {busy ? 'Verifying and creating…' : 'Create and stage'}
      </Button>
    </form>
  )
}
