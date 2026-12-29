import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Columns2,
  FolderTree,
  ListFilter,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Paths, WrapToggle } from '../transcript/Changes'
import { PatchReview } from '../transcript/PatchNotes'
import { stalePatch, type PullPatch } from '../../shared/github'
import type { Task } from '../tasks/types'
import { GitHubDraft } from './GitHubSessions'
import type { Related } from './githubSessionLinks'
import { EditorSplit } from './EditorSplit'
import {
  fileTransition,
  initialFiles,
  matchesPatch,
  maxPaths,
  parseFiles,
  patchCoverage,
  patchDraft,
} from './githubPatchFiles'
import type { Draft } from './library'
import { request } from './storage'
import './githubPatch.css'

type Props = {
  repo: string
  pull: number
  head?: string
  data: PullPatch
  reload: () => void
  start: (draft: Draft) => void
  show: (task: Task) => void
  related: Related
}
function restore(key: string) {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? '[]')
  } catch {
    return []
  }
}
export default function GitHubPatch({
  repo,
  pull,
  head,
  data,
  reload,
  start,
  related,
  show,
}: Props) {
  const { files, omitted } = useMemo(() => parseFiles(data.patch), [data])
  const verified = matchesPatch(data, repo, pull, head)
  const key = JSON.stringify([
    'factory.github.viewed.v1',
    location.hash,
    repo,
    pull,
    data.head,
    data.base,
    data.revision,
  ])
  const [state, send] = useReducer(fileTransition, files, (rows) =>
    initialFiles(
      rows.map((f) => f.path),
      verified ? restore(key) : [],
    ),
  )
  const [query, search] = useState('')
  const [unread, filter] = useState(false)
  const [tree, setTree] = useState(false)
  const [raw, setRaw] = useState(false)
  const [split, setSplit] = useState(false)
  const [wrap, setWrap] = useState(true)
  const [temporary, warn] = useState(false)
  const { viewed, selected } = state
  const pending = state.phase === 'checking'
  const openDraft = useEffectEvent(start)
  useEffect(() => {
    if (!verified || state.phase === 'stale') return
    try {
      const indices = state.paths.flatMap((p, i) => (viewed.includes(p) ? [i] : []))
      if (indices.length) sessionStorage.setItem(key, JSON.stringify(indices))
      else sessionStorage.removeItem(key)
    } catch {
      warn(true)
    }
  }, [verified, key, state.paths, viewed, state.phase])
  useLayoutEffect(() => {
    if (state.phase !== 'checking' || !verified) return
    let active = true
    void request<PullPatch>('github', { repo, pull, head: data.head })
      .then((next) => {
        if (!active) return
        openDraft(patchDraft(data, next, state.selected))
        send({ type: 'verified', request: state })
      })
      .catch((error) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Unable to verify the patch.'
        send(
          message === stalePatch
            ? { type: 'stale', request: state }
            : { type: 'error', request: state, message },
        )
      })
    return () => {
      active = false
    }
  }, [state, verified, data, repo, pull])
  const rows = files.filter(
    (f) =>
      (!unread || !viewed.includes(f.path)) &&
      [f.path, f.previous].some((path) => path?.toLowerCase().includes(query.trim().toLowerCase())),
  )
  const current = rows.find((f) => f.path === state.active) ?? rows[0]
  const index = rows.indexOf(current)
  const hidden = selected.filter((p) => !rows.some((f) => f.path === p)).length
  const paths = rows.map((f) => f.path)
  const choose = (path: string) => send({ type: 'open', path })
  if (
    state.phase === 'stale' ||
    (!verified && ('revision' in data || 'repo' in data || 'head' in data || 'pull' in data))
  )
    return (
      <Alert className="wrap-anywhere">
        <TriangleAlert className="text-amber-300" />
        <AlertDescription>{stalePatch}</AlertDescription>
      </Alert>
    )
  return (
    <section className="gh-patch" aria-label="Changed files">
      <header>
        <strong>
          {viewed.length}/{files.length} viewed
        </strong>
        {verified && <code title={data.head}>Head {data.head.slice(0, 8)}</code>}
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={pending}
          aria-label="Reload patch"
          title="Reload patch"
          onClick={reload}
        >
          <RefreshCw />
        </Button>
        {!!selected.length && (
          <Button
            size="xs"
            variant="ghost"
            disabled={pending}
            onClick={() => send({ type: 'clear' })}
          >
            Clear
          </Button>
        )}
        {pending ? (
          <Button size="sm" variant="outline" onClick={() => send({ type: 'cancel' })}>
            Cancel verification
          </Button>
        ) : (
          <GitHubDraft
            size="sm"
            related={related}
            show={show}
            disabled={!verified || !selected.length}
            draft={() => send({ type: 'verify' })}
          >
            {state.phase === 'error' ? 'Retry verification' : 'Draft file review'} (
            {selected.length})
          </GitHubDraft>
        )}
      </header>
      {!verified ? (
        <small role="status">
          Revision unavailable. Preview only. Refresh the repository to review files.
        </small>
      ) : (
        (omitted > 0 || data.total !== files.length) && (
          <small className="gh-patch-warning" role="status">
            Partial coverage · {files.length} loaded, {data.total} reported. Up to 300 files. Check
            GitHub for missing paths.
          </small>
        )
      )}
      {state.phase === 'error' && (
        <Alert variant="destructive" className="wrap-anywhere">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      {pending && <small role="status">Checking the current head and patch…</small>}
      {!!selected.length && <small role="status">{patchCoverage(files, selected)}</small>}
      {temporary && <small>Viewed marks only last while this panel stays open.</small>}
      {hidden > 0 && (
        <small className="gh-patch-warning" role="status">
          {hidden} selected outside the filter
        </small>
      )}
      {selected.length === maxPaths && (
        <small>Eight files selected. Deselect a file to add another.</small>
      )}
      <div className="gh-file-filter">
        <Input
          type="search"
          aria-label="Filter changed files"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Filter changed files…"
        />
        <Toggle size="sm" pressed={unread} onPressedChange={filter}>
          Unviewed
        </Toggle>
        <Toggle
          size="sm"
          title="File tree"
          aria-label="File tree"
          pressed={tree}
          onPressedChange={setTree}
        >
          <FolderTree />
        </Toggle>
      </div>
      <div className="changes gh-diff">
        {!current ? (
          <p>{files.length ? 'No matching files' : 'No readable file patches'}</p>
        ) : (
          <>
            <div className="change-toolbar">
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={pending || index <= 0}
                aria-label="Previous file"
                title="Previous file"
                onClick={() => choose(rows[index - 1].path)}
              >
                <ArrowLeft />
              </Button>
              {index + 1}/{rows.length}
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={pending || index === rows.length - 1}
                aria-label="Next file"
                title="Next file"
                onClick={() => choose(rows[index + 1].path)}
              >
                <ArrowRight />
              </Button>
              <Toggle
                size="sm"
                disabled={!verified || pending}
                pressed={viewed.includes(current.path)}
                onPressedChange={() => send({ type: 'viewed', path: current.path })}
              >
                <Check />
                Viewed
              </Toggle>
              {tree && (
                <Toggle
                  size="sm"
                  disabled={
                    pending ||
                    !verified ||
                    (!selected.includes(current.path) && selected.length >= maxPaths)
                  }
                  pressed={selected.includes(current.path)}
                  onPressedChange={() => send({ type: 'toggle', path: current.path })}
                >
                  Selected
                </Toggle>
              )}
              <div className="flex items-center gap-1" role="group" aria-label="Diff display">
                <Toggle
                  size="sm"
                  title="Show raw patch"
                  aria-label="Show raw patch"
                  pressed={raw}
                  onPressedChange={setRaw}
                >
                  <ListFilter />
                </Toggle>
                <Toggle
                  size="sm"
                  disabled={raw}
                  title="Split diff"
                  aria-label="Split diff"
                  pressed={split}
                  onPressedChange={setSplit}
                >
                  <Columns2 />
                </Toggle>
                <WrapToggle wrap={wrap} toggleWrap={setWrap} />
              </div>
            </div>
            <div className="change-layout">
              <EditorSplit name="changes">
                {tree ? (
                  <Paths
                    key={JSON.stringify(paths)}
                    active={current.path}
                    select={choose}
                    paths={paths}
                  />
                ) : (
                  <div className="change-tree gh-file-list">
                    {rows.map((file) => (
                      <div key={file.path} data-active={file === current}>
                        <Checkbox
                          aria-label={'Select ' + file.path}
                          checked={selected.includes(file.path)}
                          disabled={
                            !verified ||
                            pending ||
                            (!selected.includes(file.path) && selected.length >= maxPaths)
                          }
                          onCheckedChange={() => send({ type: 'toggle', path: file.path })}
                        />
                        <button
                          type="button"
                          aria-pressed={file === current}
                          onClick={() => choose(file.path)}
                          title={file.path}
                          disabled={pending}
                        >
                          <span dir="rtl">
                            <bdi dir="ltr">{file.path}</bdi>
                          </span>
                          <small>
                            {file.kind}
                            {viewed.includes(file.path) ? ' · Viewed' : ''}
                          </small>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div key={current.path} className="change-reader">
                  {current.kind === 'Binary' && (
                    <small>Binary contents unavailable. Review the file locally.</small>
                  )}
                  {current.previous && <small>From {current.previous}</small>}
                  <PatchReview
                    patch={{
                      entry: { kind: 'diff', text: current.path, detail: current.patch },
                      index: 0,
                      total: 1,
                      treePath: current.path,
                    }}
                    raw={raw || current.kind === 'Binary' || !current.patch.includes('\n@@ ')}
                    split={split}
                    wrap={wrap}
                  />
                </div>
              </EditorSplit>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
