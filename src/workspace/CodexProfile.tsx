import { useEffect, useReducer } from 'react'
import { ShieldCheck, Copy, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { request } from './storage'
import { initialProfile, profileState, loginCommand } from './profileState'

const labels = {
  checking: 'Checking sign-in…',
  failed: 'Could not open this profile',
  unknown: 'Sign-in status unavailable',
  'signed-in': 'Signed in',
  'signed-out': 'Sign in required',
}
export function CodexProfile() {
  const [state, send] = useReducer(profileState, initialProfile)
  const { phase, attempt } = state
  useEffect(() => {
    if (phase !== 'checking') return
    const controller = new AbortController()
    void request('codex-profile', {}, controller.signal)
      .catch(() => null)
      .then((profile) => {
        if (!controller.signal.aborted) send({ type: 'result', attempt, profile })
      })
    return () => controller.abort()
  }, [phase, attempt])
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
        <strong>Checkout profile</strong> · <span role="status">{labels[phase]}</span>
        <p>Separate login and history for this checkout.</p>
      </div>
      {command && phase !== 'signed-in' && (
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
        disabled={phase === 'checking'}
        onClick={() => send({ type: 'refresh' })}
      >
        <RefreshCw className={phase === 'checking' ? 'motion-safe:animate-spin' : ''} />
      </Button>
      {command && phase !== 'signed-in' && (
        <code className="basis-full rounded-md bg-muted px-2 py-1.5" title={command}>
          {command}
        </code>
      )}
    </section>
  )
}
