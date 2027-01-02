import { AppWindow, Bug, Compass, ArrowUpRight, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ConnectionCheck } from '../tasks/codex'
import type { useCodexProfile } from '../workspace/useCodexProfile'

export type ChatSetup = {
  profile: ReturnType<typeof useCodexProfile>
  runner: ConnectionCheck
  returnToProject: () => void
}

const starters = [
  { Icon: AppWindow, title: 'Build an app', body: 'I want to build an app that helps ' },
  {
    Icon: Compass,
    title: 'Help me plan',
    body: 'Help me figure out what to build. Ask me one question at a time about ',
  },
  { Icon: Bug, title: 'Fix a problem', body: 'I expected it to ' },
]

export function Connect({
  profile,
  compact = false,
}: {
  profile: ChatSetup['profile']
  compact?: boolean
}) {
  const { state, send } = profile
  if (state.phase === 'signed-in' || state.phase === 'checking') return null
  const pending = state.phase === 'authorizing'
  const login = state.phase === 'signed-out' || state.phase === 'incomplete'
  return (
    <section
      aria-label="Connect your team"
      className={
        compact
          ? 'flex flex-wrap items-center gap-2 px-4 py-1 text-xs'
          : 'mt-2 flex max-w-lg flex-wrap items-center gap-2 border-t pt-3 text-sm'
      }
    >
      <p className={compact ? 'min-w-0 flex-1 basis-40' : 'w-full'} role="status">
        {compact
          ? pending
            ? 'Finish signing in, then return to chat.'
            : state.phase === 'incomplete'
              ? 'Sign-in didn’t finish. Try again.'
              : login
                ? 'Sign in to get replies from your team.'
                : 'We couldn’t check your sign-in.'
          : pending
            ? 'Finish signing in on this computer, then come back here. Your draft will stay in chat.'
            : state.phase === 'incomplete'
              ? 'Sign-in didn’t finish. Keep Factory open while you sign in, or check again if you already finished.'
              : login
                ? 'Sign in so your team can reply. You can write your first message now.'
                : 'We couldn’t check your sign-in. You can keep writing while you reconnect.'}
      </p>
      {pending ? (
        <Button variant="outline" size="sm" onClick={() => send({ type: 'cancel' })}>
          Cancel sign-in
        </Button>
      ) : (
        <>
          {login && (
            <Button size="sm" onClick={() => send({ type: 'login' })}>
              Sign in with Codex
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => send({ type: 'refresh' })}>
            <RefreshCw />
            Check again
          </Button>
        </>
      )}
    </section>
  )
}

function needsRecovery(runner: ConnectionCheck) {
  return !!runner.error || runner.info?.runnerStatus?.phase === 'unavailable'
}

function RecoverConnection({
  runner,
  compact = false,
}: {
  runner: ConnectionCheck
  compact?: boolean
}) {
  const status = runner.info?.runnerStatus
  const missing =
    !runner.error && status?.phase === 'unavailable' && status.reason.includes('not found')
  return (
    <section
      aria-label="Connect your team"
      className={compact ? 'flex flex-wrap items-center gap-2 px-4 py-1 text-xs' : 'space-y-3'}
    >
      {!compact && <h2>Connect your team</h2>}
      <p role="status" className={compact ? 'min-w-0 flex-1 basis-48' : 'max-w-lg'}>
        {runner.error
          ? 'Factory lost its connection. Try again in a moment.'
          : missing
            ? 'Factory couldn’t find Codex. On Mac, move the ChatGPT desktop app to Applications, then quit and reopen Factory.'
            : 'Factory couldn’t start Codex. Check that it opens on this computer, then try again.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {missing && (
          <Button asChild size="sm">
            <a href="https://learn.chatgpt.com/docs/app" target="_blank" rel="noopener noreferrer">
              Get the desktop app <ArrowUpRight />
            </a>
          </Button>
        )}
        <Button
          size="sm"
          variant={missing ? 'ghost' : 'outline'}
          disabled={runner.pending}
          onClick={runner.retry}
        >
          <RefreshCw />
          {runner.pending ? 'Checking…' : 'Check again'}
        </Button>
      </div>
    </section>
  )
}

export function ChatConnection({
  setup,
  connected,
  repo,
}: {
  setup: ChatSetup
  connected: boolean
  repo: string
}) {
  if (connected) return <Connect compact profile={setup.profile} />
  const { runner } = setup
  if (runner.info && runner.info.project !== repo) return null
  return needsRecovery(runner) ? <RecoverConnection compact runner={runner} /> : null
}

export function FirstChat({
  channel,
  repo,
  connected,
  setup,
  insert,
  draft,
}: {
  channel: string
  repo: string
  connected: boolean
  setup?: ChatSetup
  insert: (message: string) => void
  draft: string
}) {
  const runner = setup?.runner
  if (!connected) {
    if (setup && runner?.info && runner.info.project !== repo)
      return (
        <>
          <h2>Chat with your project team</h2>
          <p>This is a session filter. Your team is working in {runner.info.project}.</p>
          <Button onClick={setup.returnToProject}>
            Go to project chat <ArrowUpRight />
          </Button>
        </>
      )
    if (runner && needsRecovery(runner)) return <RecoverConnection runner={runner} />
    if (runner?.pending) return <p role="status">Connecting to your team…</p>
    return (
      <>
        <h2>Start a conversation in #{channel}</h2>
        <p>
          Only local notes are available here. Open a project in Factory for desktop to talk to your
          team.
        </p>
      </>
    )
  }
  return (
    <>
      <h2>
        {channel === 'general' ? 'What should we build?' : 'Start a conversation in #' + channel}
      </h2>
      <p className="max-w-lg text-sm leading-relaxed">
        Describe what you want in your own words. Your team will suggest a first version, build it
        once you say yes, and test it. You decide what to keep or publish.
      </p>
      {setup && <Connect profile={setup.profile} />}
      {!draft.trim() ? (
        <div className="team-prompts">
          {starters.map(({ title, Icon, body }) => (
            <Button key={title} variant="outline" onClick={() => insert(body)}>
              <Icon />
              <span>{title}</span>
              <ArrowUpRight />
            </Button>
          ))}
        </div>
      ) : (
        <p className="max-w-lg text-sm text-muted-foreground">
          {draft.startsWith(starters[2].body)
            ? 'What happened instead? Include the last thing you did before the problem appeared.'
            : draft.startsWith(starters[1].body)
              ? 'Start with a problem you want to solve. The team can help you work out the details.'
              : 'For example, “I want families to book lessons and get a reminder the day before.”'}
        </p>
      )}
    </>
  )
}
