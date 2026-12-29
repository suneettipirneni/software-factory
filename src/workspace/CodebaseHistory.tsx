import { useEffect, useReducer } from 'react'
import { History, ArrowLeft, RefreshCw, Plus } from 'lucide-react'
import { MultiFileDiff } from '@pierre/diffs/react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogTitle,
  DialogHeader,
  DialogDescription,
  DialogContent,
} from '@/components/ui/dialog'
import type { FileComparison, FileHistory, SourceFile } from '../../shared/codebase'
import { historyFlow, commitBrief } from './codebaseHistoryFlow'
import { request } from './storage'

function Comparison({ diff, name }: { diff: FileComparison; name: string }) {
  if (diff.before === diff.after)
    return <p className="p-3 text-muted-foreground">No text change in this commit.</p>
  const oldFile = diff.before === null ? null : { name, contents: diff.before }
  const files =
    diff.after === null
      ? { oldFile: oldFile!, newFile: null }
      : { oldFile, newFile: { name, contents: diff.after } }
  return (
    <MultiFileDiff
      {...files}
      options={{
        diffStyle: 'unified',
        themeType: 'dark',
        disableFileHeader: true,
        overflow: 'wrap',
      }}
    />
  )
}

export function CodebaseHistory({
  file,
  disabled,
  objective,
  refs,
  add,
}: {
  file: SourceFile
  disabled: boolean
  objective: string
  refs: string[]
  add: (text: string, refs: string[]) => void
}) {
  const [state, send] = useReducer(historyFlow, { phase: 'closed' })
  useEffect(() => {
    if (state.phase !== 'loading' && state.phase !== 'comparing') return
    let active = true
    const query = { history: true, id: file.id }
    const failure = (e: Error) => {
      if (active) send({ type: 'failed', request: state, message: e.message })
    }
    if (state.phase === 'loading')
      void request<FileHistory>('source', query).then((list) => {
        if (active) send({ type: 'listed', request: state, list })
      }, failure)
    else
      void request<FileComparison>('source', {
        ...query,
        selection: { head: state.list.head, hash: state.hash },
      }).then((diff) => {
        if (active) send({ type: 'compared', request: state, diff })
      }, failure)
    return () => {
      active = false
    }
  }, [file.id, state])
  const brief =
    state.phase === 'comparison'
      ? commitBrief(file.path, state.diff.hash, objective, refs)
      : undefined
  const selected =
    state.phase === 'comparison'
      ? state.list.commits.find((commit) => commit.hash === state.diff.hash)
      : undefined
  function close() {
    send({ type: 'close' })
  }
  return (
    <>
      <Button
        disabled={disabled}
        title="File history"
        aria-label="File history"
        size="icon-xs"
        variant="ghost"
        onClick={() => send({ type: 'open' })}
      >
        <History />
      </Button>
      <Dialog
        open={state.phase !== 'closed'}
        onOpenChange={(open) => {
          if (!open) close()
        }}
      >
        <DialogContent className="max-h-[85dvh] sm:max-w-3xl flex flex-col gap-3">
          <DialogHeader className="min-w-0 pr-6">
            <DialogTitle>File history</DialogTitle>
            <DialogDescription
              className="source-location truncate font-mono text-xs"
              title={file.path}
            >
              <bdi dir="ltr">{file.path}</bdi>
            </DialogDescription>
          </DialogHeader>
          {'list' in state && state.list && state.phase !== 'list' && (
            <div className="flex items-center gap-2 flex-wrap">
              <Button size="xs" variant="ghost" onClick={() => send({ type: 'back' })}>
                <ArrowLeft />
                Commits
              </Button>
              {state.phase === 'comparison' && (
                <>
                  <code className="text-xs text-muted-foreground" title={state.diff.hash}>
                    {state.diff.parent?.slice(0, 9) || 'Initial'} → {state.diff.hash.slice(0, 9)}
                  </code>
                  <Button
                    className="ml-auto max-sm:w-full"
                    size="sm"
                    disabled={!brief || (brief.text === objective && brief.locations === refs)}
                    onClick={() => {
                      if (brief) {
                        add(brief.text, brief.locations)
                        close()
                      }
                    }}
                  >
                    <Plus />
                    {brief?.text === objective && brief.locations === refs
                      ? 'Added'
                      : 'Add commit to brief'}
                  </Button>
                  {!brief && (
                    <p className="text-xs">Make space in the brief before adding a commit.</p>
                  )}
                </>
              )}
            </div>
          )}
          {(state.phase === 'loading' || state.phase === 'comparing') && (
            <p role="status">Reading local Git history…</p>
          )}
          {state.phase === 'failed' && (
            <div role="alert" className="grid min-w-0 gap-3">
              <p className="text-sm text-destructive wrap-anywhere">{state.message}</p>
              <Button variant="outline" onClick={() => send({ type: 'reload' })}>
                Reload history
              </Button>
            </div>
          )}
          {state.phase === 'list' && (
            <>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {state.list.limited ? 'Latest 20 commits' : 'Local commits'} · First parent ·
                Current path only
                <Button
                  title="Reload history"
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => send({ type: 'reload' })}
                >
                  <RefreshCw />
                </Button>
              </div>
              {!state.list.commits.length && (
                <p role="status" className="border-t pt-3 text-sm">
                  No local commits for this path.
                </p>
              )}
              <div className="min-h-0 divide-y overflow-auto">
                {state.list.commits.map((c) => (
                  <Button
                    key={c.hash}
                    className="grid h-auto w-full grid-cols-[minmax(0,1fr)] gap-1 rounded-none px-1.5 py-2 text-left focus-visible:ring-inset"
                    variant="ghost"
                    onClick={() => send({ type: 'select', hash: c.hash })}
                  >
                    <span
                      className="line-clamp-2 text-[13px] leading-snug whitespace-normal wrap-anywhere"
                      title={c.subject}
                    >
                      {c.subject || 'Untitled commit'}
                    </span>
                    <span className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
                      <code className="text-primary" title={c.hash}>
                        {c.hash.slice(0, 9)}
                      </code>
                      <span className="truncate" title={c.author}>
                        {c.author}
                      </span>
                      <time className="ml-auto tabular-nums">{c.date.slice(0, 10)}</time>
                    </span>
                  </Button>
                ))}
              </div>
            </>
          )}
          {selected && (
            <p
              className="line-clamp-2 text-[13px] font-medium wrap-anywhere"
              title={selected.subject}
            >
              {selected.subject || 'Untitled commit'}
            </p>
          )}
          {state.phase === 'comparison' && (
            <div className="min-h-0 overflow-auto rounded-md border" aria-label="Commit diff">
              <Comparison diff={state.diff} name={file.path} />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
