import { ControlError, type DesktopAction, type DesktopResponse } from '../shared/desktopAction.ts'

type Target = { name: string; token: string; view: string; path: string }
type Driver = {
  permissions: () => { screen: boolean; accessibility: boolean }
  indicate: (stop: () => void) => () => void
  capture: () => Promise<DesktopResponse>
  foreground: () => Target | null
  confirm: (cwd: string, target: Target, signal: AbortSignal) => Promise<boolean>
  input: (
    target: Target,
    action: Exclude<DesktopAction, { action: 'screen' }>,
    until: number,
  ) => void
}
type Session = {
  project: string
  expiresAt: number
  busy: boolean
  abort: AbortController
  observation?: { owner: symbol; target: Target; until: number }
  approved: Set<string>
  dismiss: () => void
  timer: ReturnType<typeof setTimeout>
}

// Only one checkout can drive a physical desktop. Each job captures its
// original session, so a later grant cannot reactivate an old job or dialog.
export function desktopControl(
  driver: Driver,
  current: (project: string) => boolean,
  now = Date.now,
) {
  let session: Session | undefined

  function stop() {
    const previous = session
    session = undefined
    if (previous) {
      clearTimeout(previous.timer)
      previous.abort.abort()
      previous.dismiss()
    }
  }
  function status(project: string) {
    const permissions = driver.permissions()
    if (
      session &&
      (session.expiresAt <= now() ||
        !permissions.screen ||
        !permissions.accessibility ||
        !current(session.project))
    )
      stop()
    return {
      ...permissions,
      approvedCount: session?.project === project ? session.approved.size : 0,
      expiresAt: session?.project === project ? session.expiresAt : null,
    }
  }
  function start(project: string) {
    const rights = status(project)
    if (!current(project) || !rights.screen || !rights.accessibility || session)
      throw Error('Check macOS permissions and the active project.')
    const expiresAt = now() + 600000
    const expire = () => {
      if (session === next) stop()
    }
    const next: Session = {
      project,
      expiresAt,
      busy: false,
      abort: new AbortController(),
      approved: new Set(),
      dismiss: driver.indicate(expire),
      timer: setTimeout(expire, 600000),
    }
    session = next
    return status(project)
  }
  function bind(project: string, cwd: string) {
    if (session?.project !== project || !status(project).expiresAt) return
    const owner = Symbol()
    const pinned = session
    const active = () => !!status(project).expiresAt && session === pinned
    async function call(action: DesktopAction, live: () => boolean): Promise<DesktopResponse> {
      function check() {
        if (!live() || !active())
          throw new ControlError('Desktop session ended. A new job and active grant are required.')
      }
      check()
      if (pinned.busy)
        throw new ControlError(
          'Desktop busy. Wait for the current request to finish, then request screen.',
        )
      pinned.busy = true
      // A new observation supersedes every prior one, including another job's.
      const previous = pinned.observation
      pinned.observation = undefined
      try {
        const target = driver.foreground()
        if (action.action === 'screen') {
          const until = Math.min(now() + 15000, pinned.expiresAt)
          const result = await driver.capture()
          check()
          const after = driver.foreground()
          if (!target || !after || !result.image)
            return {
              ...result,
              text:
                result.text +
                ' No controllable foreground window. Ask the operator to focus a supported app before requesting screen again.',
            }
          if (target.token !== after.token || target.view !== after.view || now() >= until)
            throw new ControlError('Focus changed or capture expired. Request screen again.')
          pinned.observation = { owner, target, until }
          return result
        }
        if (
          !previous ||
          previous.owner !== owner ||
          now() >= previous.until ||
          !target ||
          target.token !== previous.target.token ||
          target.view !== previous.target.view
        )
          throw new ControlError(
            'No fresh matching view. Request screen before each input and verify focus.',
          )
        if (!pinned.approved.has(target.token)) {
          const allowed = await driver.confirm(cwd, target, pinned.abort.signal)
          check()
          if (!allowed) {
            stop()
            throw new ControlError('Control declined. Session ended.')
          }
          pinned.approved.add(target.token)
          throw new ControlError(
            'Approved. Input was not sent. Request screen again after the operator refocuses the intended app.',
          )
        }
        check()
        driver.input(previous.target, action, previous.until)
        return {
          text: 'Sent ' + action.action + ' to ' + target.name + '. Check the result with screen.',
        }
      } finally {
        pinned.busy = false
      }
    }
    return { call, active }
  }
  return { start, status, stop, bind }
}
