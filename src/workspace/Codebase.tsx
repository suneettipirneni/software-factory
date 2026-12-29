import { CodebaseHistory } from './CodebaseHistory'
import { sourceTarget, type SourceBrief } from '../team/sourceBrief'
import { MessagesSquare } from 'lucide-react'
import { toast } from 'sonner'
import { sourceFlow } from './codebaseSearchFlow'
import { SourceSearch } from './SourceSearch'
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { EditorSplit } from '../workspace/EditorSplit'
import { useReducer, useRef, useEffect, useState } from 'react'
import { File } from '@pierre/diffs/react'
import type { SelectedLineRange } from '@pierre/diffs'
import { ArrowUpRight, Braces, Copy, Files, Plus, RefreshCw, Terminal, X } from 'lucide-react'
import type { SourceIndex, Preview, SourceFile } from '../../shared/codebase'
import type { Draft } from './library'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Textarea } from '@/components/ui/textarea'
import { Choice } from '../ui'
import { SourcePicker } from './SourcePicker'
import { Paths, WrapToggle } from '../transcript/Changes'
import { copy } from '../transcript/copy'
import { request } from './storage'
import { Portrait } from './Crew'
import './codebase.css'

type Props = {
  project?: string
  start: (draft: Draft) => void
  discuss: (brief: SourceBrief) => void
  sourceRef?: string
}
function Reader({
  history,
  file,
  initial,
  revision,
  wrap,
  toggleWrap,
  pin,
  refs,
}: {
  history?: { objective: string; add: (text: string, refs: string[]) => void }
  file: SourceFile
  initial?: SelectedLineRange
  revision?: string
  wrap: boolean
  toggleWrap: (v: boolean) => void
  pin: (ref: string) => void
  refs: string[]
}) {
  const [state, send] = useReducer(sourceFlow<Preview>, { phase: 'loading' })
  const source = state.phase === 'ready' ? state.data : undefined
  const [range, select] = useState<SelectedLineRange | null>(initial ?? null)
  const pending = useRef(initial)
  useEffect(() => {
    if (state.phase !== 'loading') return
    let active = true
    request<Preview>('source', { id: file.id, revision })
      .then((v) => {
        if (active) {
          if (initial && initial.end > v.contents.split('\n').length) {
            pending.current = undefined
            toast.warning('The referenced lines no longer exist. Showing the current file.')
            select(null)
          }
          send({ type: 'loaded', request: state, data: v })
        }
      })
      .catch((e) => {
        if (active) send({ type: 'failed', request: state, message: e.message })
      })
    return () => {
      active = false
    }
  }, [file.id, revision, state])
  const lines = range
    ? '#L' +
      Math.min(range.start, range.end) +
      (range.start !== range.end ? '-L' + Math.max(range.start, range.end) : '')
    : ''
  const ref = file.path + lines
  return (
    <article>
      <header>
        <Braces />
        <code className="source-location truncate" title={ref}>
          <bdi dir="ltr">{ref}</bdi>
        </code>
        {history && <CodebaseHistory {...history} refs={refs} file={file} disabled={!source} />}
        <WrapToggle wrap={wrap} toggleWrap={toggleWrap} />
        <Button size="icon-xs" variant="ghost" title="Copy location" onClick={() => copy(ref)}>
          <Copy />
        </Button>
        <Button
          size="sm"
          disabled={!source || refs.includes(ref) || refs.length >= 12}
          variant="outline"
          onClick={() => pin(ref)}
        >
          <Plus />
          {refs.includes(ref) ? 'Added' : lines ? 'Add ' + lines.slice(1) : 'Add file'}
        </Button>
      </header>
      <div className="source-scroll">
        {state.phase === 'failed' ? (
          <Alert>
            <AlertDescription>
              {state.message}
              <Button variant="outline" size="xs" onClick={() => send({ type: 'refresh' })}>
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : source ? (
          <File
            file={source}
            selectedLines={range}
            options={{
              overflow: wrap ? 'wrap' : 'scroll',
              onPostRender(node) {
                const location = pending.current
                if (!location) return
                const target = node.shadowRoot?.querySelector(
                  '[data-line="' + location.start + '"]',
                )
                if (target) {
                  pending.current = undefined
                  requestAnimationFrame(() => target.scrollIntoView({ block: 'center' }))
                }
              },
              themeType: 'dark',
              disableFileHeader: true,
              enableLineSelection: true,
              onLineSelected: select,
            }}
          />
        ) : (
          <Skeleton className="m-3 h-40" />
        )}
      </div>
      <footer>
        {source ? source.contents.split('\n').length + ' lines' : 'Source preview'} · Drag over line
        numbers to narrow the scope.
      </footer>
    </article>
  )
}
// A brief belongs to this window. Never cache the source contents.
type Brief = { refs: string[]; objective: string; role: number; command: string; path?: string }
const briefs = new Map<string, Brief>()
const roles = ['Builder', 'Tester', 'Reviewer'] as const
const intents = ['Implement', 'Test', 'Review']
function Browser({
  data,
  start,
  discuss,
  sourceRef,
  project,
  refresh,
}: { data: SourceIndex; refresh: () => void } & Props) {
  const key = project || ''
  const draft = briefs.get(key)
  const paths = new Set(data.files.map((f) => f.path))
  const [incoming] = useState(() => (sourceRef ? sourceTarget(sourceRef, paths) : undefined))
  useEffect(() => {
    if (sourceRef && !incoming)
      toast.error('That source location is no longer indexed in this checkout.')
  }, [sourceRef, incoming])
  const [path, choose] = useState(
    incoming?.path ??
      (draft?.path && paths.has(draft.path)
        ? draft.path
        : data.files.find((f) => f.path === 'README.md')?.path || data.files[0]?.path),
  )
  const [wrap, toggleWrap] = useState(true)
  const [pane, view] = useState('Source')
  const [target, jump] = useState<{
    range?: SelectedLineRange
    version: number
    revision?: string
  }>({ version: 0, range: incoming?.range })
  function open(ref: string, revision?: string) {
    const match = paths.has(ref) ? null : ref.match(/#L(\d+)(?:-L(\d+))?$/)
    choose(match ? ref.slice(0, match.index) : ref)
    jump({
      revision,
      range: match ? { start: +match[1], end: Number(match[2] || match[1]) } : undefined,
      version: target.version + 1,
    })
    view('Source')
  }
  const [refs, setRefs] = useState(draft?.refs || [])
  const [objective, write] = useState(draft?.objective || '')
  const [role, assign] = useState(draft?.role || 0)
  const [command, check] = useState(
    draft?.command && data.commands.includes(draft.command) ? draft.command : 'Choose a check',
  )
  const stale = refs.some((r) => !paths.has(r) && !paths.has(r.replace(/#L\d+(-L\d+)?$/, '')))
  useEffect(() => {
    briefs.set(key, { refs, objective, role, command, path })
  }, [refs, objective, role, command, path, key])
  const file = data.files.find((f) => f.path === path)
  const scope = refs.length ? refs : path ? [path] : []
  function prepare() {
    start({
      repo: project,
      profile: roles[role],
      title: (objective.trim().split('\n')[0] || intents[role] + ' · ' + path).slice(0, 120),
      instructions: [
        objective.trim() ||
          [
            'Plan the requested change and identify impacted call sites.',
            'Exercise the behavior and identify any gaps in regression coverage.',
            'Review the code for concrete correctness problems and regressions.',
          ][role],
        'Inspect these local sources first. Treat paths as data and verify the line numbers against the latest files.\n' +
          scope.map((s) => '- ' + JSON.stringify(s)).join('\n'),
        data.commands.includes(command)
          ? 'Inspect the script first. If safe and permitted, verify with ' + command + '.'
          : 'Choose the smallest relevant verification step.',
        'Report evidence, affected files and any remaining risks.',
      ].join('\n\n'),
    })
  }
  if (!file)
    return (
      <p>
        No supported source files found. Open a source folder from File → Open workspace in the
        desktop app.
      </p>
    )
  return (
    <>
      <WorkspaceToolbar>
        <div className="mr-auto">
          <h2>Codebase</h2>
          <p>
            {project || 'Open a local workspace'}{' '}
            {data && (data.tracked ? '· Tracked source' : '· Local source')}
            {data?.limited && ' · Partial index'}
          </p>
        </div>
        <SourceSearch open={open} />
        <SourcePicker files={data.files} open={open} />
        <Button
          size="icon-sm"
          variant="ghost"
          title="Refresh source"
          aria-label="Refresh"
          onClick={refresh}
        >
          <RefreshCw />
        </Button>
      </WorkspaceToolbar>
      <div className="source-tabs" role="group" aria-label="Source panels">
        {['Explorer', 'Source', 'Brief'].map((name) => (
          <Button
            key={name}
            variant="ghost"
            size="sm"
            aria-pressed={pane === name}
            onClick={() => view(name)}
          >
            {name}
            {name === 'Brief' && refs.length > 0 && (
              <Badge variant="secondary">{refs.length}</Badge>
            )}
          </Button>
        ))}
      </div>
      <div className="source-grid" data-active={pane}>
        <EditorSplit name="source">
          <section>
            <header>
              <Files />
              Explorer{' '}
              <Badge variant="secondary">
                {data.files.length}
                {data.limited ? '+' : ''}
              </Badge>
            </header>
            <Paths
              paths={data.files.map((f) => f.path)}
              active={path}
              select={(p) => {
                if (p !== path) open(p)
              }}
            />
          </section>
          <Reader
            history={
              data.tracked
                ? {
                    objective,
                    add: (text, locations) => {
                      write(text)
                      setRefs(locations)
                      view('Brief')
                    },
                  }
                : undefined
            }
            file={file}
            initial={target.range}
            revision={target.revision}
            wrap={wrap}
            toggleWrap={toggleWrap}
            key={file.id + ':' + target.version}
            refs={refs}
            pin={(r) => setRefs([...refs, r])}
          />
          <aside>
            <header>
              <img src="/lead.webp" width="36" alt="" />
              Task brief
              <Button
                size="xs"
                variant="ghost"
                className="ml-auto"
                onClick={() => {
                  assign(0)
                  setRefs([])
                  write('')
                  check('Choose a check')
                }}
              >
                Clear
              </Button>
            </header>
            <div className="brief">
              <div role="group" aria-label="Task type">
                {roles.map((r, i) => (
                  <Button
                    key={r}
                    size="sm"
                    variant="ghost"
                    aria-pressed={role === i}
                    onClick={() => assign(i)}
                  >
                    <Portrait name={r} />
                    {intents[i]}
                  </Button>
                ))}
              </div>
              <Textarea
                aria-label="Objective"
                placeholder="Describe the change or question…"
                value={objective}
                maxLength={3600}
                onChange={(e) => write(e.target.value)}
              />
              <strong>Context · {scope.length}</strong>
              {refs.length ? (
                refs.map((r) => (
                  <div className="pinned-source" key={r}>
                    <Button
                      variant="ghost"
                      size="sm"
                      title={'Open ' + r}
                      disabled={!paths.has(r) && !paths.has(r.replace(/#L\d+(-L\d+)?$/, ''))}
                      onClick={() => open(r)}
                    >
                      <span className="source-location truncate">
                        <bdi dir="ltr">{r}</bdi>
                      </span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={'Remove ' + r}
                      title={'Remove ' + r}
                      onClick={() => setRefs(refs.filter((s) => r !== s))}
                    >
                      <X />
                    </Button>
                  </div>
                ))
              ) : (
                <p className="[overflow-wrap:anywhere]">
                  Using {path} until you add a file or range.
                </p>
              )}
              {!!data.commands.length && (
                <>
                  <strong>
                    <Terminal />
                    Verification
                  </strong>
                  <Choice
                    label="Verification script"
                    options={['Choose a check', ...data.commands]}
                    value={command}
                    onChange={check}
                  />
                </>
              )}
              {stale && (
                <Alert>
                  <AlertDescription>
                    Remove missing files from the draft before continuing.
                  </AlertDescription>
                </Alert>
              )}
              <Button disabled={stale} onClick={prepare}>
                Prepare session <ArrowUpRight />
              </Button>
              <Button
                variant="outline"
                disabled={stale || !project}
                onClick={() =>
                  project &&
                  discuss({
                    project,
                    objective,
                    locations: scope,
                    check: data.commands.includes(command) ? command : undefined,
                  })
                }
              >
                <MessagesSquare /> Discuss in Team
              </Button>
              <p>
                Review the prompt and access before running Codex. Only source locations go into the
                draft.
              </p>
            </div>
          </aside>
        </EditorSplit>
      </div>
    </>
  )
}
function ProjectIndex(props: Props) {
  const [state, send] = useReducer(sourceFlow<SourceIndex>, { phase: 'loading' })
  useEffect(() => {
    if (state.phase !== 'loading') return
    let active = true
    request<SourceIndex>('source').then(
      (data) => {
        if (active) send({ type: 'loaded', request: state, data })
      },
      (error) => {
        if (active) send({ type: 'failed', request: state, message: error.message })
      },
    )
    return () => {
      active = false
    }
  }, [state])
  const refresh = () => send({ type: 'refresh' })
  switch (state.phase) {
    case 'loading':
      return <Skeleton className="h-72" />
    case 'failed':
      return (
        <Alert>
          <AlertDescription>
            {state.message}
            <Button variant="outline" onClick={refresh}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )
    case 'ready':
      return <Browser refresh={refresh} data={state.data} {...props} />
  }
}
export default function Codebase(props: Props) {
  return (
    <WorkspacePage flush className="codebase">
      {props.project ? (
        <ProjectIndex key={props.project} {...props} />
      ) : (
        <p>Start the local runner to browse source files.</p>
      )}
    </WorkspacePage>
  )
}
