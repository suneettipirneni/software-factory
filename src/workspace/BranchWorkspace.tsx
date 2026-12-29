import { lazy, Suspense, useEffect, useReducer, useState } from 'react'
import { ArrowRight, Check, Copy, Columns2, WrapText, FileCode2 } from 'lucide-react'
import { Toggle } from '@/components/ui/toggle'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyTitle, EmptyDescription } from '@/components/ui/empty'
import type { BranchComparison, BranchPatch } from '../../shared/branchReview'
import { branchTopicId } from '../../shared/branchTopic'
import { EditorSplit } from './EditorSplit'
import { BranchActions, type BranchTarget } from './BranchActions'
import { BranchNavigator } from './BranchNavigator'
import { reviewTopic, revision } from './branchFlow'
import { treeRead } from './treeRead'
import { request, workspaceId, headers } from './storage'
import { copy } from '../transcript/copy'
import type { Draft } from './library'

const CodeDiff = lazy(() => import('../transcript/CodeDiff'))
type File = BranchComparison['files'][number]

function Preview({
  data,
  file,
  reviewed,
  toggle,
  next,
  refresh,
}: {
  data: BranchComparison
  file: File
  reviewed: boolean
  toggle: () => void
  next?: () => void
  refresh: () => void
}) {
  const [read, send] = useReducer(treeRead<BranchPatch>, { phase: 'loading' })
  const [mode, setMode] = useState<'unified' | 'split' | 'raw'>('unified')
  const [wrap, setWrap] = useState(true)
  const patch = read.phase === 'ready' && !read.data.notice ? read.data.patch : ''
  // A Git type change can contain two sections. Pierre's single-file
  // renderer cannot represent both, so retain the complete raw patch.
  const rawOnly = !!patch && (!/^@@ /m.test(patch) || patch.includes('\ndiff --git '))
  useEffect(() => {
    if (read.phase !== 'loading') return
    const controller = new AbortController()
    request<BranchPatch>(
      'branch-review',
      { action: 'patch', ...revision(data), id: file.id },
      controller.signal,
    ).then(
      (result) => send({ type: 'loaded', request: read, data: result }),
      (e: Error) => {
        if (!controller.signal.aborted) send({ type: 'failed', request: read, message: e.message })
      },
    )
    return () => controller.abort()
  }, [data, file, read])
  const loading = <Skeleton className="m-3 h-40" />
  return (
    <section aria-label="Committed change" className="tree-patch changes">
      <div className="branch-path">
        <bdi title={file.path}>{file.path}</bdi>
        <Toggle
          size="sm"
          title="Split diff"
          aria-label="Split diff"
          pressed={mode === 'split' && !rawOnly}
          disabled={!patch || rawOnly}
          onPressedChange={(on) => setMode(on ? 'split' : 'unified')}
        >
          <Columns2 />
        </Toggle>
        <Toggle
          size="sm"
          title="Raw patch"
          aria-label="Raw patch"
          pressed={mode === 'raw' || rawOnly}
          disabled={!patch || rawOnly}
          onPressedChange={(on) => setMode(on ? 'raw' : 'unified')}
        >
          <FileCode2 />
        </Toggle>
        <Toggle
          size="sm"
          title="Wrap lines"
          aria-label="Wrap lines"
          pressed={wrap}
          onPressedChange={setWrap}
        >
          <WrapText />
        </Toggle>
        <Button
          size="icon-xs"
          variant="ghost"
          title="Copy file path"
          aria-label="Copy file path"
          onClick={() => copy(file.path)}
        >
          <Copy />
        </Button>
        <Button
          size="sm"
          variant={reviewed ? 'secondary' : 'outline'}
          aria-pressed={reviewed}
          disabled={read.phase !== 'ready' || !!read.data.notice || !read.data.patch}
          onClick={toggle}
        >
          <Check />
          {reviewed ? 'Reviewed' : 'Mark reviewed'}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          title="Next unreviewed file"
          aria-label="Next unreviewed file"
          disabled={!next}
          onClick={next}
        >
          <ArrowRight />
        </Button>
      </div>
      {read.phase === 'loading' ? (
        loading
      ) : read.phase === 'failed' ? (
        <Alert variant="destructive">
          <AlertDescription>
            {read.message}
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => send({ type: 'retry' })}>
                Retry file
              </Button>
              <Button size="sm" variant="outline" onClick={refresh}>
                Reload branches
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : (
        read.phase === 'ready' &&
        (read.data.notice || !read.data.patch ? (
          <Empty>
            <EmptyTitle>Preview unavailable</EmptyTitle>
            <EmptyDescription>{read.data.notice || 'No text changes.'}</EmptyDescription>
          </Empty>
        ) : rawOnly || mode === 'raw' ? (
          <pre
            aria-label="Raw Git patch"
            className="min-h-0 overflow-auto p-3 font-mono text-xs"
            style={{ whiteSpace: wrap ? 'pre-wrap' : 'pre' }}
          >
            {patch}
          </pre>
        ) : (
          <Suspense fallback={loading}>
            <div className="min-h-0 overflow-auto">
              <CodeDiff
                split={mode === 'split'}
                wrap={wrap}
                entry={{ kind: 'diff', text: file.path, detail: read.data.patch }}
              />
            </div>
          </Suspense>
        ))
      )}
    </section>
  )
}

function restore(key: string, files: File[]): string[] {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? '[]')
    if (Array.isArray(value))
      return files.filter((file) => value.includes(file.id)).map((file) => file.id)
  } catch {
    /* Storage may be disabled. Marks are a navigation aid only. */
  }
  return []
}

export function BranchWorkspace({
  data,
  target,
  start,
  selected,
  select,
  refresh,
}: {
  data: BranchComparison
  target?: BranchTarget
  start: (draft: Draft) => void
  selected: string[]
  select: (ids: string[]) => void
  refresh: () => void
}) {
  const { files } = data
  const [active, open] = useState(selected[0] ?? files[0]?.id)
  const file = files.find((f) => f.id === active)
  const basis = reviewTopic(data, [])
  const key = basis
    ? 'factory.branch.' +
      branchTopicId(
        JSON.stringify([headers['X-Factory-Root'], workspaceId, target?.project]),
        basis,
      )
    : ''
  const [reviewed, mark] = useState(() => (key ? restore(key, files) : []))
  function toggle(id: string) {
    const updated = reviewed.includes(id) ? reviewed.filter((k) => k !== id) : [...reviewed, id]
    mark(updated)
    try {
      if (key) sessionStorage.setItem(key, JSON.stringify(updated))
    } catch {
      /* Allow in-memory review when session storage is unavailable. */
    }
  }
  const index = files.findIndex((f) => f.id === active)
  const next = [...files.slice(index + 1), ...files.slice(0, index)].find(
    (f) => !reviewed.includes(f.id),
  )
  const topic = reviewTopic(data, selected)
  return (
    <>
      <div className="branch-context">
        <div className="branch-stats">
          <strong>
            {data.ahead} ahead · {data.behind} behind
          </strong>
          <span>
            {files.length + data.omitted} changed{' '}
            {files.length + data.omitted === 1 ? 'file' : 'files'}
          </span>
          <span title={data.ancestor}>
            Merge base <code>{data.ancestor.slice(0, 9)}</code>
          </span>
          <span>Commits only</span>
        </div>
        {!!files.length && (
          <div className="branch-actions">
            <span>{selected.length ? selected.length + ' selected' : 'Entire branch'}</span>
            {target && topic ? (
              <BranchActions
                key={branchTopicId(target.project, topic)}
                topic={topic}
                target={target}
                start={start}
              />
            ) : (
              <span role="status">
                {target
                  ? 'Selection does not fit. Choose fewer or shorter paths.'
                  : 'Connect a local project to share.'}
              </span>
            )}
          </div>
        )}
      </div>
      {files.length || data.commits.length ? (
        <div className="tree-body branch-body">
          <EditorSplit name="git">
            <BranchNavigator
              data={data}
              active={active ?? ''}
              reviewed={reviewed}
              open={open}
              selected={selected}
              select={select}
            />
            {file ? (
              <Preview
                key={file.id}
                data={data}
                file={file}
                refresh={refresh}
                reviewed={reviewed.includes(file.id)}
                toggle={() => toggle(file.id)}
                next={next ? () => open(next.id) : undefined}
              />
            ) : (
              <Empty>
                <EmptyTitle>No net file changes</EmptyTitle>
                <EmptyDescription>
                  The commits leave no previewable difference from the common ancestor.
                </EmptyDescription>
              </Empty>
            )}
          </EditorSplit>
        </div>
      ) : (
        <Empty>
          <EmptyTitle>No new commits</EmptyTitle>
          <EmptyDescription>
            The base already contains this branch. Switch to Working tree for local edits.
          </EmptyDescription>
        </Empty>
      )}
    </>
  )
}
