import { Terminal, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import type { ConnectionCheck } from '../tasks/codex'

export function RunnerNotice({ runner }: { runner: ConnectionCheck }) {
  const probe = runner.info?.runnerStatus
  if (!runner.error && probe?.phase !== 'unavailable') return null
  return (
    <Alert role="status">
      <Terminal />
      <AlertTitle>
        {runner.error ? 'Local service unavailable' : 'Codex CLI unavailable'}
      </AlertTitle>
      <AlertDescription>
        <p>{runner.error || (probe?.phase === 'unavailable' && probe.reason)}</p>
        {!runner.error && (
          <p>
            You can browse files, review work and queue drafts. Check that{' '}
            <code>codex --version</code> runs in your terminal.
          </p>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={runner.pending}
          onClick={runner.retry}
        >
          <RefreshCw className={runner.pending ? 'animate-spin' : ''} />
          {runner.pending ? 'Checking…' : 'Check again'}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
