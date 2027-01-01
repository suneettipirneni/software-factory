import { profileDirectory } from '../../shared/codexProfile'
import { useState } from 'react'
import { ShieldCheck, Copy, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { useCodexProfile } from './useCodexProfile'
import { loginCommand } from './profileState'

export const profileLabels = {
  authorizing: 'Finish sign-in in your browser…',
  incomplete: 'Sign-in not confirmed',
  checking: 'Checking sign-in…',
  failed: 'Could not open this profile',
  unknown: 'Sign-in status unavailable',
  'signed-in': 'Signed in',
  'signed-out': 'Sign in required',
}
export function CodexProfile({ state, send }: ReturnType<typeof useCodexProfile>) {
  const { phase } = state
  const [method, select] = useState<'browser' | 'device'>('browser')
  const shared = 'id' in state && profileDirectory(state.id) === 'app'
  const command = loginCommand(state, method)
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
      <div className="min-w-0 flex-1 basis-48">
        <strong>
          {shared ? 'Factory profile' : 'id' in state ? 'Checkout profile' : 'Codex profile'}
        </strong>{' '}
        · <span role="status">{profileLabels[phase]}</span>
        <p>
          {method === 'device' && command
            ? 'Run the command in Terminal on the computer running Factory. Open the link it prints, enter the code there, then recheck sign-in.'
            : phase === 'incomplete'
              ? 'If localhost didn’t open, use a device code. You can also recheck sign-in.'
              : phase === 'authorizing'
                ? 'Keep Factory open and finish in a browser on this computer. You can close Settings.'
                : shared
                  ? 'One sign-in for Factory. Projects share Codex history and configuration. Desktop chats stay separate.'
                  : 'Live agents use your Codex account. This checkout keeps its own login and history.'}
        </p>
      </div>
      {method === 'browser' && (phase === 'signed-out' || phase === 'incomplete') && (
        <Button size="sm" onClick={() => send({ type: 'login' })}>
          Sign in with Codex
        </Button>
      )}
      {phase === 'authorizing' && (
        <Button size="sm" variant="outline" onClick={() => send({ type: 'cancel' })}>
          Cancel
        </Button>
      )}
      {phase === 'authorizing' && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            select('device')
            send({ type: 'cancel' })
          }}
        >
          Use a device code
        </Button>
      )}
      {command && (
        <Button size="sm" variant={method === 'device' ? 'default' : 'outline'} onClick={copy}>
          <Copy />
          {method === 'device' ? 'Copy device login command' : 'Copy login command'}
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        aria-label="Recheck sign-in"
        title="Recheck sign-in"
        disabled={phase === 'checking' || phase === 'authorizing'}
        onClick={() => send({ type: 'refresh' })}
      >
        <RefreshCw className={phase === 'checking' ? 'motion-safe:animate-spin' : ''} />
        Recheck sign-in
      </Button>
      {command && (
        <div className="min-w-0 basis-full">
          <button
            type="button"
            className="my-1 cursor-pointer text-foreground underline underline-offset-4"
            onClick={() => select(method === 'browser' ? 'device' : 'browser')}
          >
            {method === 'browser'
              ? 'Trouble with localhost? Use a device code'
              : 'Use browser login instead'}
          </button>
          {method === 'device' && (
            <p>
              Enable device code login in ChatGPT security settings if needed. Never share the code.
            </p>
          )}
          <code
            className="min-w-0 basis-full whitespace-pre-wrap! break-all rounded-md bg-muted px-2 py-1.5"
            title={command}
          >
            {command}
          </code>
        </div>
      )}
    </section>
  )
}
