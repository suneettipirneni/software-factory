import { useEffect, useState } from 'react'
import { GitBranch, RotateCw, Folder } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { BuilderProposal } from '../../shared/loops'
import type { BuilderCheckout } from '../../shared/builderCheckout'
import { request } from '../workspace/storage'

type Read =
  | { phase: 'loading' }
  | { phase: 'ready'; value: BuilderCheckout }
  | { phase: 'failed'; proposal: string; message: string }

export function useBuilderCheckout(proposal?: BuilderProposal) {
  const id = proposal?.access === 'workspace-write' ? proposal.id : undefined
  const [state, set] = useState<Read>({ phase: 'loading' })
  const [attempt, refresh] = useState(0)
  useEffect(() => {
    if (!id) return
    let current = true
    set({ phase: 'loading' })
    request<BuilderCheckout>('builder-checkout', { proposal: id })
      .then((value) => {
        if (value.proposal !== id || !value.revision)
          throw Error('The handoff changed. Refresh checkout status.')
        if (current) set({ phase: 'ready', value })
      })
      .catch((error) => {
        if (current)
          set({
            phase: 'failed',
            proposal: id,
            message: error instanceof Error ? error.message : 'Cannot check this workspace.',
          })
      })
    return () => {
      current = false
    }
  }, [id, attempt])
  if (!id) return { ready: true, revision: undefined, view: null }
  const preview = state.phase === 'ready' && state.value.proposal === id ? state.value : undefined
  const failed = state.phase === 'failed' && state.proposal === id ? state.message : undefined
  const git = preview?.git
  const dirty = git && git.staged + git.unstaged + git.untracked + git.omitted > 0
  return {
    ready: !!preview,
    revision: preview?.revision,
    view: (
      <section
        aria-label="Builder checkout"
        className="flex min-w-0 items-start gap-1.5 rounded-md bg-muted/30 px-1.5 py-1 text-xs"
      >
        {git ? (
          <GitBranch className="mt-1 size-3.5 shrink-0" />
        ) : (
          <Folder className="mt-1 size-3.5 shrink-0" />
        )}
        <div className="min-w-0 flex-1 leading-4 [overflow-wrap:anywhere]" aria-live="polite">
          {preview ? (
            <>
              <div className="font-mono text-[11px]">{preview.directory}</div>
              {git ? (
                <>
                  <div className="flex flex-wrap gap-x-2">
                    <span>
                      {git.branch} · {git.head ?? 'No commits'}
                    </span>
                    <span className={dirty ? 'text-amber-300' : 'text-muted-foreground'}>
                      {dirty
                        ? [
                            git.staged + ' staged',
                            git.unstaged + ' unstaged',
                            git.untracked + ' untracked',
                            git.conflicts && git.conflicts + ' conflicts',
                            git.omitted && git.omitted + ' omitted',
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : 'Clean working tree'}
                    </span>
                  </div>
                  {dirty && (
                    <div className="text-muted-foreground">
                      Uncommitted edits may be affected. Status checks do not verify file contents.
                    </div>
                  )}
                </>
              ) : (
                <div className="text-amber-300">Local folder without Git history</div>
              )}
            </>
          ) : failed ? (
            <span role="alert" className="text-amber-300">
              {failed}
            </span>
          ) : (
            'Checking checkout…'
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Refresh checkout status"
          title="Refresh checkout status"
          disabled={!preview && !failed}
          onClick={() => {
            set({ phase: 'loading' })
            refresh((n) => n + 1)
          }}
        >
          <RotateCw />
        </Button>
      </section>
    ),
  }
}
