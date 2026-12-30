import { profileDirectory } from '../../shared/codexProfile'
import { useEffect, useReducer } from 'react'
import { ShieldCheck, Copy, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { request } from './storage'
import { initialProfile, profileState, loginCommand } from './profileState'

const labels = {
  authorizing: 'Finish sign-in in your browser…',
  incomplete: 'Sign-in not confirmed',
  checking: 'Checking sign-in…',
  failed: 'Could not open this profile',
  unknown: 'Sign-in status unavailable',
  'signed-in': 'Signed in',
  'signed-out': 'Sign in required',
}
export function CodexProfile() {
  const [state, send] = useReducer(profileState, initialProfile)
  const { phase, attempt } = state
  const loginId = phase === 'authorizing' ? state.id : undefined
  useEffect(() => {
    if (phase !== 'checking' && !loginId) return
    const controller = new AbortController()
    void request(
      loginId ? 'codex-login' : 'codex-profile',
      loginId ? { id: loginId } : {},
      controller.signal,
    )
      .catch(() => null)
      .then((profile) => {
        if (!controller.signal.aborted) send({ type: 'result', attempt, profile })
      })
    return () => controller.abort()
  }, [phase, attempt, loginId])
  const shared = 'id' in state && profileDirectory(state.id) === 'app'
  const command = loginCommand(state)
  async function copy() {
    if (!command) return
    try {
      await navigator.clipboard.writeText(command)
      toast.success('Run the copied command in Terminal, then recheck sign-in.')
    } catch {
      toast.error('Select the command to copy it manually.')
    }
  }
  return (
    <section className="settings-runtime flex-wrap border-y" aria-label="Isolated Codex profile">
      <ShieldCheck size={15} />
      <div className="min-w-0 flex-1">
        <strong>
          {shared ? 'Factory profile' : 'id' in state ? 'Checkout profile' : 'Codex profile'}
        </strong>{' '}
        · <span role="status">{labels[phase]}</span>
        <p>
          {phase === 'incomplete'
            ? 'Recheck sign-in or run the command in Terminal.'
            : phase === 'authorizing'
              ? 'Keep Settings open. If no browser opens, cancel and use Terminal.'
              : shared
                ? 'One sign-in for Factory. Projects share Codex history and configuration. Desktop chats stay separate.'
                : 'Live agents use your Codex account. This checkout keeps its own login and history.'}
        </p>
      </div>
      {(phase === 'signed-out' || phase === 'incomplete') && (
        <Button size="sm" onClick={() => send({ type: 'login' })}>
          Sign in with Codex
        </Button>
      )}
      {phase === 'authorizing' && (
        <Button size="sm" variant="outline" onClick={() => send({ type: 'cancel' })}>
          Cancel
        </Button>
      )}
      {command && (
        <Button size="sm" variant="outline" onClick={copy}>
          <Copy />
          Copy login command
        </Button>
      )}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Recheck sign-in"
        title="Recheck sign-in"
        disabled={phase === 'checking' || phase === 'authorizing'}
        onClick={() => send({ type: 'refresh' })}
      >
        <RefreshCw className={phase === 'checking' ? 'motion-safe:animate-spin' : ''} />
      </Button>
      {command && (
        <code
          className="min-w-0 basis-full whitespace-pre-wrap break-all rounded-md bg-muted px-2 py-1.5"
          title={command}
        >
          {command}
        </code>
      )}
    </section>
  )
}
