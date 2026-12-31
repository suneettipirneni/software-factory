import { ArrowUpRight, Circle, CircleCheck, CornerDownRight, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import type { Board, Issue } from '../../shared/board'
import { useBoard } from './useBoard'
import { stages } from './stages'

export function IssueLinks({
  board,
  issue,
  parent,
  blockedBy,
  duplicateOf,
  pending,
  change,
  createChild,
}: {
  board: Board
  issue?: Issue
  parent: string
  blockedBy: string[]
  duplicateOf: string
  pending: boolean
  change: (ids: string[]) => void
  createChild?: (issue: Issue) => void
}) {
  const { select } = useBoard()
  const children = issue ? board.issues.filter((i) => i.parent === issue.id) : []
  const blocks = issue ? board.issues.filter((i) => i.blockedBy?.includes(issue.id)) : []
  const dependencies = board.issues.filter((i) => blockedBy.includes(i.id))
  const closed = children.filter((i) => i.column === 'done').length
  const targets = board.issues.filter((i) => i.id !== issue?.id && !blockedBy.includes(i.id))
  const parentIssue = board.issues.find((i) => i.id === parent)
  const original = board.issues.find((i) => i.id === duplicateOf)
  if (!targets.length && !issue && !blockedBy.length) return null
  function link(i: Issue, remove = false) {
    const Icon = i.column === 'done' ? CircleCheck : Circle
    return (
      <div className="issue-link" key={i.id}>
        <button
          type="button"
          disabled={pending}
          title={pending ? 'Save or discard edits to open this issue' : i.title}
          onClick={() => select(i.id)}
        >
          <Icon size={13} data-done={i.column === 'done'} />
          <span>{i.id}</span>
          <strong>{i.title}</strong>
          <small>{stages[i.column]}</small>
          <ArrowUpRight size={13} />
        </button>
        {remove && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={'Remove blocker ' + i.id}
            onClick={() => change(blockedBy.filter((id) => id !== i.id))}
          >
            <X />
          </Button>
        )}
      </div>
    )
  }
  return (
    <section className="issue-links">
      {parentIssue && (
        <div>
          <h3>Parent issue</h3>
          {link(parentIssue)}
        </div>
      )}
      {original && (
        <div>
          <h3>Duplicate of</h3>
          {link(original)}
        </div>
      )}
      {issue && (!!children.length || createChild) && (
        <div>
          <div className="issue-link-heading">
            <CornerDownRight size={14} />
            <h3>Sub-issues</h3>
            {!!children.length && (
              <>
                <progress value={closed} max={children.length} aria-label="Closed sub-issues" />
                <span>
                  {closed} of {children.length} closed
                </span>
              </>
            )}
            {createChild && (
              <Button
                className="ml-auto"
                size="xs"
                variant="ghost"
                type="button"
                disabled={pending}
                onClick={() => createChild(issue)}
              >
                <Plus />
                Add sub-issue
              </Button>
            )}
          </div>
          {children.map((i) => link(i))}
        </div>
      )}
      {(!!dependencies.length || !!targets.length) && (
        <div>
          <div className="issue-link-heading">
            <h3>Blocked by</h3>
            <NativeSelect
              size="sm"
              aria-label="Add blocking issue"
              disabled={!targets.length || blockedBy.length >= 100}
              value=""
              onChange={(e) => {
                if (e.target.value) change([...blockedBy, e.target.value])
              }}
            >
              <option value="">Add dependency</option>
              {targets.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.id} · {i.title}
                </option>
              ))}
            </NativeSelect>
          </div>
          {dependencies.map((i) => link(i, true))}
        </div>
      )}
      {!!blocks.length && (
        <div>
          <h3>Blocks</h3>
          {blocks.map((i) => link(i))}
        </div>
      )}
    </section>
  )
}
