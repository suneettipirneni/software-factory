import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  GitBranch,
  LoaderCircle,
  RefreshCw,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  buildSteps,
  factorySource,
  latestSource,
  type DesktopUpdate,
  type SourceVersion,
  type UpdateStatus,
} from '../../shared/appUpdate'

declare global {
  interface Window {
    factoryUpdate?: DesktopUpdate
  }
}
type View =
  UpdateStatus | { phase: 'checking' } | { phase: 'current' | 'available'; version: SourceVersion }

const local = import.meta.env.FACTORY_REVISION as string
const desktop = window.factoryUpdate

export function FactoryUpdate() {
  const [state, set] = useState<View>({ phase: 'idle' })
  const sequence = useRef(0)
  const { phase } = state
  const busy = phase === 'building' || phase === 'installing'
  useEffect(() => {
    if (!desktop) return
    let closed = false
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      const token = sequence.current
      try {
        const result = await desktop!.status()
        if (closed || token !== sequence.current) return
        if (result.phase !== 'idle') set(result)
        if (result.phase === 'building' || result.phase === 'installing')
          timer = setTimeout(read, 800)
      } catch {
        if (!closed && token === sequence.current)
          set({ phase: 'failed', sha: '', error: 'Could not read update status. Reopen Settings.' })
      }
    }
    void read()
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [busy])
  async function check() {
    const token = ++sequence.current
    set({ phase: 'checking' })
    try {
      const version = await latestSource(AbortSignal.timeout(12000))
      if (token === sequence.current)
        set({ phase: version.sha === local ? 'current' : 'available', version })
    } catch {
      if (token === sequence.current)
        set({
          phase: 'failed',
          sha: '',
          error: 'Could not reach GitHub main. Check your connection or try again later.',
        })
    }
  }
  async function update(action: 'build' | 'install', sha: string) {
    if (!desktop) return
    const token = ++sequence.current
    const next = await desktop[action](sha).catch(() => undefined)
    if (token !== sequence.current) return
    if (!next)
      set({ phase: 'failed', sha, error: 'Update unavailable. Reopen Settings to check progress.' })
    else if (next.phase !== 'idle') set(next)
  }
  const version = 'version' in state ? state.version : undefined
  const target = version?.sha ?? ('sha' in state ? state.sha : '')
  const label =
    phase === 'current'
      ? 'Up to date'
      : phase === 'available'
        ? 'Update available'
        : phase === 'ready'
          ? 'Ready to install'
          : phase === 'installing'
            ? 'Restarting…'
            : state.phase === 'building'
              ? state.step
              : phase === 'failed'
                ? 'Update failed'
                : 'GitHub main'
  return (
    <section
      className="mb-3 grid gap-2 rounded-lg border bg-muted/30 p-3 text-xs"
      aria-label="Factory updates"
    >
      <div className="flex flex-wrap items-center gap-2">
        <GitBranch className="size-4 text-primary" />
        <strong>Factory</strong>
        <code title={local} className="text-muted-foreground">
          {local?.slice(0, 8) || 'Source build'}
        </code>
        <span className="flex items-center gap-1 text-muted-foreground" role="status">
          {phase === 'current' && <Check className="size-3.5 text-emerald-400" />}
          {busy && <LoaderCircle className="size-3.5 motion-safe:animate-spin" />}
          {label}
        </span>
        <div className="ml-auto flex gap-1">
          {phase === 'ready' ? (
            <Button size="xs" onClick={() => update('install', state.sha)}>
              Install and restart
            </Button>
          ) : (
            !busy && (
              <>
                <Button variant="ghost" size="xs" disabled={phase === 'checking'} onClick={check}>
                  <RefreshCw className={phase === 'checking' ? 'motion-safe:animate-spin' : ''} />
                  {phase === 'checking' ? 'Checking…' : 'Check for updates'}
                </Button>
                {phase === 'available' && desktop && (
                  <Button size="xs" onClick={() => update('build', target)}>
                    <Download />
                    Build update
                  </Button>
                )}
              </>
            )
          )}
        </div>
      </div>
      {target && (
        <a
          className="flex min-w-0 items-center gap-2 hover:underline"
          href={factorySource + '/commit/' + target}
          target="_blank"
          rel="noreferrer"
        >
          <code className="text-primary">{target.slice(0, 8)}</code>
          <span className="truncate">{version?.title || 'View commit on GitHub'}</span>
          <ArrowUpRight className="size-3 shrink-0" />
        </a>
      )}
      {state.phase === 'building' && (
        <Progress
          aria-label="Update progress"
          value={(100 * (buildSteps.indexOf(state.step) + 1)) / buildSteps.length}
        />
      )}
      {'error' in state && state.error && (
        <p role="alert" className="wrap-anywhere text-amber-300">
          {state.error}
        </p>
      )}
      {phase === 'available' &&
        (desktop ? (
          <p className="text-muted-foreground">
            Build unsigned source from GitHub in a separate folder. Your workspace stays open until
            you restart.
          </p>
        ) : (
          <SourceCommand sha={target} />
        ))}
    </section>
  )
}

function SourceCommand({ sha }: { sha: string }) {
  const command =
    'test "$(git remote get-url origin)" = ' +
    factorySource +
    '.git && test "$(git branch --show-current)" = main && test -z "$(git status --porcelain)" && git fetch ' +
    factorySource +
    '.git refs/heads/main && test "$(git rev-parse FETCH_HEAD)" = ' +
    sha +
    ' && git merge --ff-only FETCH_HEAD && pnpm install --frozen-lockfile'
  return (
    <div className="flex items-center gap-2 border-t pt-2">
      <span className="text-muted-foreground">
        Stop Factory and run in a clean HTTPS clone of Factory on main. Restart after installing.
      </span>
      <Button
        size="xs"
        variant="outline"
        title={command}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(command)
            toast.success('Source update command copied')
          } catch {
            toast.error('Clipboard unavailable')
          }
        }}
      >
        <Copy />
        Copy update command
      </Button>
    </div>
  )
}
