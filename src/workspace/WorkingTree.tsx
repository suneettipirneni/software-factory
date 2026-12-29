import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { EditorSplit } from '../workspace/EditorSplit'
import { treeRead } from './treeRead'
import { PatchExport } from './PatchExport'
import { BranchReview } from './BranchReview'
import type { BranchTarget } from './BranchActions'
import type { BranchTopic } from '../../shared/branchTopic'
import { lazy, Suspense, useEffect, useState, useMemo, useReducer } from 'react'
import {
  ArrowUpRight,
  ChevronRight,
  FileText,
  GitBranch,
  GitCommitHorizontal,
  GitCompare,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Empty, EmptyDescription, EmptyTitle, EmptyMedia } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import {
  changeScopes,
  reviewDraft,
  type TreeFile,
  type TreeSnapshot,
  type TreePatch,
} from '../../shared/tree'
import { connected, request } from './storage'
import type { Draft } from './library'
import './workingTree.css'

const Changes = lazy(() => import('../transcript/Changes'))
const headings = { staged: 'Staged', unstaged: 'Unstaged', untracked: 'Untracked' }
type Snapshot = Extract<TreeSnapshot, { repository: true }>
type Props = { start: (draft: Draft) => void }

function useRead<T>(id?: string, head?: string, preview?: 'untracked') {
  const [read, send] = useReducer(
    treeRead<T>,
    preview ? { phase: 'private' } : { phase: 'loading' },
  )
  useEffect(() => {
    if (!connected || read.phase !== 'loading') return
    request<T>('tree', id ? { id, head: head ?? null, preview } : {}).then(
      (data) => send({ type: 'loaded', request: read, data }),
      (error) => send({ type: 'failed', request: read, message: error.message }),
    )
  }, [id, head, preview, read])
  return { read, send }
}

function Patch({ file, result }: { file: TreeFile; result: TreePatch }) {
  if (result.notice)
    return (
      <Empty>
        <EmptyTitle>{file.path}</EmptyTitle>
        <EmptyDescription>{result.notice}</EmptyDescription>
      </Empty>
    )
  if (file.scope === 'untracked' && !result.patch.includes('\n@@ '))
    return (
      <Empty>
        <EmptyTitle>{file.path}</EmptyTitle>
        <EmptyDescription>
          Empty new file ·{' '}
          {result.patch.includes('new file mode 100755') ? 'Executable' : 'Regular'}
        </EmptyDescription>
      </Empty>
    )
  return (
    <Suspense fallback={<Skeleton className="m-4 h-48" />}>
      <Changes entries={[{ kind: 'diff', text: file.path, detail: result.patch }]} />
    </Suspense>
  )
}

function FileReview({ tree, start }: { tree: Snapshot } & Props) {
  const [query, search] = useState('')
  const [current, open] = useState('')
  const [reviews, markReviewed] = useState<Record<string, string>>({})
  const reviewed = Object.keys(reviews)
  const [ids, select] = useState<string[]>([])
  const chosen = useMemo(() => tree.files.filter((f) => ids.includes(f.id)), [tree, ids])
  const includesNew = chosen.some((f) => f.scope === 'untracked')
  const draft = includesNew ? undefined : reviewDraft(chosen)
  const tooLarge = draft && draft.instructions.length > 15000
  const matches = tree.files.filter((f) =>
    f.path.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const visible = changeScopes.flatMap((scope) => matches.filter((f) => f.scope === scope))
  const active = visible.find((f) => f.id === current) ?? visible[0]
  const tracked = visible.filter((f) => f.scope !== 'untracked')
  const all = tracked.every((f) => ids.includes(f.id))
  function mark(files: TreeFile[], checked: boolean) {
    const group = new Set(files.map((f) => f.id))
    select((prev) =>
      checked ? [...new Set([...prev, ...group])] : prev.filter((id) => !group.has(id)),
    )
  }
  return (
    <div className="tree-body">
      <EditorSplit name="git">
        <section className="tree-paths" aria-label="Changed files">
          <div className="tree-filter">
            <Input
              type="search"
              aria-label="Filter changed paths"
              placeholder="Filter paths…"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <div>
              <Button
                variant="ghost"
                size="xs"
                disabled={!tracked.length}
                onClick={() => mark(tracked, !all)}
              >
                {tracked.length && all ? 'Deselect visible' : 'Select tracked'}
              </Button>
              <Button variant="ghost" size="xs" disabled={!ids.length} onClick={() => select([])}>
                Clear
              </Button>
            </div>
          </div>
          <div className="tree-list">
            {!visible.length && (
              <Empty>
                <EmptyTitle>No matching paths</EmptyTitle>
              </Empty>
            )}
            <Accordion type="multiple" defaultValue={[...changeScopes]}>
              {changeScopes.map((scope) => {
                const files = visible.filter((f) => f.scope === scope)
                return files.length ? (
                  <AccordionItem key={scope} value={scope}>
                    <AccordionTrigger>
                      <span>{headings[scope]}</span>
                      <Badge variant="secondary">{files.length}</Badge>
                    </AccordionTrigger>
                    <AccordionContent>
                      {files.map((file) => (
                        <div className="tree-row" data-current={active === file} key={file.id}>
                          {scope === 'untracked' && !reviews[file.id] ? (
                            <FileText />
                          ) : (
                            <Checkbox
                              aria-label={'Select ' + scope + ' ' + file.path}
                              checked={ids.includes(file.id)}
                              onCheckedChange={(value) => mark([file], !!value)}
                            />
                          )}
                          <Button
                            variant="ghost"
                            aria-label={'View ' + scope + ' ' + file.path}
                            aria-description={
                              file.status + (reviewed.includes(file.id) ? ', reviewed' : '')
                            }
                            title={file.path + ' · ' + file.status}
                            onClick={() => open(file.id)}
                            aria-pressed={active === file}
                          >
                            {reviewed.includes(file.id) && <span aria-hidden>✓</span>}
                            <span className="tree-file truncate">
                              <bdi dir="ltr">{file.path}</bdi>
                            </span>
                          </Button>
                          <span data-status={file.status} aria-hidden title={file.status}>
                            {file.status === 'Untracked' ? '?' : file.status[0]}
                          </span>
                        </div>
                      ))}
                    </AccordionContent>
                  </AccordionItem>
                ) : null
              })}
            </Accordion>
          </div>
          <div className="tree-actions">
            {tooLarge ? (
              <p>Choose fewer paths to fit the instructions.</p>
            ) : (
              <p>
                {chosen.length} selected · {includesNew ? 'Local export only' : 'Read-only draft'}
              </p>
            )}
            <PatchExport
              all={tree.files}
              files={chosen}
              reviews={reviews}
              head={tree.head}
              commit={tree.commit}
            />
            <Button size="sm" disabled={!draft || !!tooLarge} onClick={() => draft && start(draft)}>
              Draft review
              <ArrowUpRight data-icon="inline-end" />
            </Button>
          </div>
        </section>
        <section className="tree-patch changes" aria-label="Local change preview">
          {active ? (
            <ReviewPanel
              key={active.id}
              head={tree.head}
              active={active}
              tracked={tracked}
              reviews={reviews}
              open={open}
              markReviewed={(next) => {
                if (active.scope === 'untracked' && !next[active.id]) mark([active], false)
                markReviewed(next)
              }}
            />
          ) : (
            <Empty>
              <EmptyTitle>Select a changed file</EmptyTitle>
            </Empty>
          )}
        </section>
      </EditorSplit>
    </div>
  )
}

type PanelProps = {
  head?: string
  active: TreeFile
  tracked: TreeFile[]
  reviews: Record<string, string>
  open: (id: string) => void
  markReviewed: (reviews: Record<string, string>) => void
}
function ReviewPanel({ active, head, reviews, tracked, open, markReviewed }: PanelProps) {
  const untracked = active.scope === 'untracked'
  const { read, send } = useRead<TreePatch>(active.id, head, untracked ? 'untracked' : undefined)
  const reviewed = Object.keys(reviews)
  useEffect(() => {
    if (read.phase === 'private' || read.phase === 'loading' || !Object.hasOwn(reviews, active.id))
      return
    if (
      read.phase === 'failed' ||
      read.data.notice ||
      reviews[active.id] !== (read.data.revision || '')
    ) {
      const next = { ...reviews }
      delete next[active.id]
      markReviewed(next)
    }
  }, [read, reviews, active.id, markReviewed])
  if (read.phase === 'private') {
    const reviewedFile = !!reviews[active.id]
    return (
      <Empty className="tree-private">
        <EmptyMedia variant="icon">
          <FileText />
        </EmptyMedia>
        <EmptyTitle>{reviewedFile ? 'Preview hidden' : 'New file'}</EmptyTitle>
        <code>
          <bdi dir="ltr">
            {active.path.trim() !== active.path || /[\r\n\t]/.test(active.path)
              ? JSON.stringify(active.path)
              : active.path}
          </bdi>
        </code>
        <EmptyDescription>
          {reviewedFile
            ? 'Review saved for this version. Export checks the file again before downloading.'
            : 'Preview and mark this file reviewed to include it in a patch. Text files up to 192 KB.'}
        </EmptyDescription>
        <Button size="sm" onClick={() => send({ type: 'preview' })}>
          Preview new file
        </Button>
        <small>Local only · No staging or sharing with Codex</small>
      </Empty>
    )
  }
  const checked =
    read.phase === 'ready' &&
    reviewed.includes(active.id) &&
    reviews[active.id] === (read.data.revision || '')
  return (
    <>
      <div className="tree-caption">
        {untracked ? (
          <span className="inline-flex items-center gap-1.5">
            <FileText size={14} />
            New file
          </span>
        ) : (
          <>
            <GitCompare />
            {headings[active.scope]}
            <ChevronRight />
            {active.status}
          </>
        )}
        <div className="ml-auto flex flex-wrap gap-2 items-center">
          <Button
            size="xs"
            variant="outline"
            aria-pressed={checked}
            disabled={
              read.phase !== 'ready' || !!read.data.notice || (untracked && !read.data.revision)
            }
            onClick={() => {
              if (read.phase !== 'ready') return
              const next = { ...reviews }
              if (checked) delete next[active.id]
              else next[active.id] = read.data.revision || ''
              markReviewed(next)
            }}
          >
            {checked ? 'Reviewed' : 'Mark reviewed'}
          </Button>
          {untracked ? (
            <Button size="xs" variant="ghost" onClick={() => send({ type: 'hide' })}>
              Hide preview
            </Button>
          ) : (
            <Button
              size="xs"
              variant="ghost"
              disabled={!tracked.some((f) => f.id !== active.id && !reviewed.includes(f.id))}
              onClick={() => {
                const start = tracked.indexOf(active) + 1
                const next = [...tracked.slice(start), ...tracked.slice(0, start)].find(
                  (f) => !reviewed.includes(f.id) && f.id !== active.id,
                )
                if (next) open(next.id)
              }}
            >
              Next unread · {tracked.filter((f) => !reviewed.includes(f.id)).length}
            </Button>
          )}
        </div>
      </div>

      {read.phase === 'loading' ? (
        <Skeleton className="m-4 h-48" />
      ) : read.phase === 'failed' ? (
        <Alert className="tree-preview-error">
          <AlertDescription>
            {read.message}
            <Button size="xs" variant="outline" onClick={() => send({ type: 'retry' })}>
              <RefreshCw />
              Retry preview
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Patch file={active} result={read.data} />
      )}
    </>
  )
}
export function WorkingTree({
  start,
  browse,
  review,
  initial,
}: Props & { browse: () => void; review?: BranchTarget; initial?: BranchTopic }) {
  const [mode, show] = useState<'working' | 'pinned' | 'compare'>(initial ? 'pinned' : 'working')
  return mode === 'working' ? (
    <LocalChanges start={start} browse={browse} compare={() => show('compare')} />
  ) : (
    <BranchReview
      initial={mode === 'pinned' ? initial : undefined}
      target={review}
      start={start}
      close={() => show('working')}
    />
  )
}
function LocalChanges({
  start,
  browse,
  compare,
}: Props & { browse: () => void; compare: () => void }) {
  const { read, send } = useRead<TreeSnapshot>()
  const tree = read.phase === 'ready' ? read.data : undefined
  const error = read.phase === 'failed' ? read.message : undefined
  const busy = read.phase === 'loading'
  return (
    <WorkspacePage flush className="working-tree">
      <WorkspaceToolbar as="header" className="tree-heading">
        <div className="library-context">
          <h2>Working tree</h2>
          {tree?.repository && (
            <div className="tree-branch">
              <GitBranch />
              <strong>{tree.branch}</strong>
              {tree.head ? (
                <>
                  <GitCommitHorizontal />
                  <code>{tree.head}</code>
                </>
              ) : (
                <span>Initial commit pending</span>
              )}
              {tree.upstream && (
                <span>
                  {tree.upstream} · {tree.ahead ?? 0} ahead · {tree.behind ?? 0} behind
                </span>
              )}
            </div>
          )}
        </div>
        {tree?.repository && tree.head && (
          <Button variant="outline" onClick={compare}>
            <GitCompare />
            Compare branch
          </Button>
        )}
        <Button
          aria-label="Refresh working tree"
          variant="outline"
          disabled={!connected || busy}
          onClick={() => {
            send({ type: 'refresh' })
          }}
        >
          <RefreshCw
            data-icon="inline-start"
            className={busy ? 'motion-safe:animate-spin' : undefined}
          />
          Refresh
        </Button>
      </WorkspaceToolbar>
      {!connected ? (
        <Empty>
          <EmptyTitle>Connect a local workspace</EmptyTitle>
          <EmptyDescription>
            Launch Factory in Electron or run pnpm dev to inspect Git changes.
          </EmptyDescription>
        </Empty>
      ) : error ? (
        <Alert>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : !tree ? (
        <Skeleton className="h-48" />
      ) : !tree.repository ? (
        <Empty>
          <EmptyMedia variant="icon">
            <GitBranch />
          </EmptyMedia>
          <EmptyTitle>
            <h3>No Git repository</h3>
          </EmptyTitle>
          <EmptyDescription>
            Open the root of a local Git checkout to compare staged and unstaged changes.
          </EmptyDescription>
          <Button onClick={browse}>Browse local source</Button>
        </Empty>
      ) : !tree.files.length && !tree.omitted ? (
        <Empty>
          <EmptyMedia variant="icon">
            <GitCompare />
          </EmptyMedia>
          <EmptyTitle>Working tree clean</EmptyTitle>
          <EmptyDescription>
            Refresh after editing tracked files or adding new files.
          </EmptyDescription>
          <Button onClick={browse}>Browse local source</Button>
        </Empty>
      ) : (
        <>
          {tree.omitted > 0 && (
            <Alert>
              <AlertDescription>
                {tree.omitted} changes omitted. This view displays up to 600 changes with supported
                file names.
              </AlertDescription>
            </Alert>
          )}
          <FileReview tree={tree} start={start} />
        </>
      )}
    </WorkspacePage>
  )
}
