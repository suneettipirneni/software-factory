// Only fixed messages and the selected model ID may cross the isolated worker's activity and journal boundary.
export const runnerGuidance = {
  usage: 'The runner reported a usage limit. Wait for capacity to become available, then retry.',
  connection: 'The runner connection was interrupted. Check the connection and retry.',
  login: 'The runner could not authenticate. Sign in under Settings → Factory profile, then retry.',
  checkoutLogin:
    'The runner could not authenticate. Sign in under Settings → Checkout profile, then retry.',
  model:
    'The runner rejected the selected model. Check its availability and selection, then retry.',
  unknown: 'The runner failed and the cause is unknown. You can retry manually.',
  policy: 'Codex did not confirm the requested trial model and sandbox.',
} as const
export type RunnerCause = keyof typeof runnerGuidance

export function runnerMessage(cause: RunnerCause, model?: string) {
  if (cause === 'model' && model)
    return (
      'The runner rejected ' +
      model +
      '. Check access in Settings before retrying. This goal keeps the same models.'
    )
  return runnerGuidance[cause]
}

export function unavailableModel(model: string) {
  return (
    model +
    ' is unavailable with medium reasoning. Check the Codex profile in Settings before resuming with the same models.'
  )
}

export function pausedGuidance(error?: string, models: readonly string[] = []) {
  if (
    error === 'The selected models are unavailable with medium reasoning. Check the Codex profile.'
  )
    return error
  if (
    error === 'Codex could not list models. Check the CLI connection.' ||
    error === 'Model discovery timed out.'
  )
    return 'Factory could not load the model list. Recheck Codex in Settings before resuming.'
  for (const model of models) {
    if (error === unavailableModel(model)) return error
    const expected = runnerMessage('model', model)
    if (error === expected) return expected
  }
  if (error === 'The isolated Codex turn failed. Check the Factory login and model selection.')
    return runnerGuidance.unknown
  return (
    Object.values(runnerGuidance).find((message) => message === error) ??
    'Verification is incomplete.'
  )
}
