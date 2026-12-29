import { downloadPatch } from './downloadPatch'
import { useState, useReducer, useEffect } from 'react'
import { CircleAlert, Download, TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TransferPanel } from './TransferPanel'
import { combinedBlock } from '../../shared/tree'
import { Dialog } from '../ui'
import { request } from './storage'
import type { TreeFile, TreePatch } from '../../shared/tree'
import { selection, transition } from './patchExportFlow'

export function PatchExport({
  files,
  all,
  reviews,
  head,
  commit,
}: {
  files: TreeFile[]
  all: TreeFile[]
  reviews: Record<string, string>
  head?: string
  commit?: string
}) {
  const [locked, lock] = useState(false)
  const [state, dispatch] = useReducer(transition, { phase: 'idle' })
  const plan = selection(files, reviews, all)
  useEffect(() => {
    if (state.phase !== 'verifying') return
    const plan = selection(files, reviews, all)
    if (plan.phase !== 'ready') return
    let canceled = false
    request<TreePatch>('tree', plan.request)
      .then(({ patch, notice }) => {
        if (canceled) return
        if (!patch || notice) throw Error(notice || 'No patch returned.')
        downloadPatch(patch, 'factory-' + plan.request.scope + '-' + (head || 'initial') + '.patch')
        dispatch({ type: 'downloaded' })
      })
      .catch((error) => {
        if (!canceled) dispatch({ type: 'failed', message: error.message })
      })
    return () => {
      canceled = true
    }
  }, [state.phase, files, reviews, head, all])
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={!files.length}
        onClick={() => dispatch({ type: 'open' })}
      >
        <Download />
        Export patch
      </Button>
      {state.phase !== 'idle' && (
        <Dialog
          title="Export patch"
          close={() => {
            if (!locked) dispatch({ type: 'cancel' })
          }}
          description="Export reviewed changes without modifying this checkout or its index."
        >
          <ul
            aria-label="Selected revisions"
            className="min-w-0 max-h-[min(22dvh,12rem)] overflow-auto divide-y text-xs font-mono"
          >
            {files.map((file) => (
              <li key={file.id} className="grid grid-cols-[10ch_minmax(0,1fr)] gap-2 py-1.5">
                <span className="text-muted-foreground whitespace-nowrap capitalize font-sans">
                  {file.scope}
                </span>
                <bdi dir="ltr" className="wrap-anywhere">
                  {file.path.trim() === file.path && !/[\r\n\t]/.test(file.path)
                    ? file.path
                    : JSON.stringify(file.path)}
                </bdi>
              </li>
            ))}
          </ul>
          {plan.phase === 'blocked' ? (
            <Alert role="status">
              <TriangleAlert className="text-amber-300" />
              <AlertDescription>{plan.reason}</AlertDescription>
            </Alert>
          ) : (
            <Tabs defaultValue="download" className="min-w-0 gap-3">
              <TabsList className="w-full">
                <TabsTrigger value="download" disabled={locked}>
                  Download
                </TabsTrigger>
                <TabsTrigger value="worktree" disabled={state.phase === 'verifying'}>
                  New worktree
                </TabsTrigger>
              </TabsList>
              <TabsContent value="download" className="grid gap-3 text-xs text-muted-foreground">
                <p>
                  {files.length} {plan.request.scope} {files.length === 1 ? 'file' : 'files'} · Base{' '}
                  {plan.request.scope === 'staged' || plan.request.scope === 'combined'
                    ? head
                      ? 'HEAD ' + head
                      : 'empty tree'
                    : plan.request.scope === 'untracked'
                      ? 'new paths only (files must be absent)'
                      : 'current index (includes staged changes)'}
                </p>
                {state.phase === 'failed' && (
                  <Alert variant="destructive">
                    <CircleAlert />
                    <AlertDescription>{state.message}</AlertDescription>
                  </Alert>
                )}
                <Button
                  disabled={state.phase === 'verifying'}
                  onClick={() => dispatch({ type: 'verify' })}
                >
                  <Download />
                  {state.phase === 'verifying'
                    ? 'Verifying…'
                    : state.phase === 'failed'
                      ? 'Retry download'
                      : 'Verify and download'}
                </Button>
              </TabsContent>
              <TabsContent
                value="worktree"
                forceMount
                className="min-w-0 data-[state=inactive]:hidden"
              >
                <TransferPanel
                  selection={plan.request}
                  commit={commit}
                  blocked={combinedBlock(files, all)}
                  lock={lock}
                />
              </TabsContent>
            </Tabs>
          )}
        </Dialog>
      )}
    </>
  )
}
