import { useEffect, useEffectEvent, useReducer } from 'react'
import { toast } from 'sonner'
import { initialProfile, profileState } from './profileState'
import { request } from './storage'

// The workspace owns the CLI request. Closing the dialog may cancel a status
// probe, but only Cancel or leaving this workspace should stop a running login.
export function useCodexProfile(visible: boolean, chat = false) {
  const [state, send] = useReducer(profileState, initialProfile)
  const { phase, attempt } = state
  const loginId = phase === 'authorizing' ? state.id : undefined
  const enabled = visible || chat
  const checking = enabled && phase === 'checking'
  const finish = useEffectEvent((responseAttempt: number, profile: unknown) => {
    const event = { type: 'result', attempt: responseAttempt, profile } as const
    const next = profileState(state, event)
    if (!visible && phase === 'authorizing' && next !== state) {
      if (next.phase === 'signed-in') toast.success('Signed in to Codex')
      else toast.error('Codex sign-in didn’t finish. Open Settings to retry or use a device code.')
    }
    send(event)
  })

  useEffect(() => {
    if (!enabled) send({ type: 'refresh' })
  }, [enabled])
  useEffect(() => {
    if (!checking && !loginId) return
    const controller = new AbortController()
    void request(
      loginId ? 'codex-login' : 'codex-profile',
      loginId ? { id: loginId } : {},
      controller.signal,
    )
      .catch(() => null)
      .then((profile) => {
        if (!controller.signal.aborted) finish(attempt, profile)
      })
    return () => controller.abort()
  }, [checking, attempt, loginId])
  return { state, send }
}
