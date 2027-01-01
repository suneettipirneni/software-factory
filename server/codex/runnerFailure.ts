import type { RunnerCause } from '../../shared/production/runnerGuidance.ts'

function fields(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function classify(error: unknown): RunnerCause {
  const { codexErrorInfo, code, message, data } = fields(error)
  const info = codexErrorInfo ?? fields(data).codexErrorInfo
  const tag = typeof info === 'string' ? info : Object.keys(fields(info))[0]
  const status = fields(fields(info)[tag]).httpStatusCode
  switch (status) {
    case 401:
      return 'login'
    case 429:
      return 'usage'
  }
  for (const value of [tag, fields(data).code, code]) {
    switch (value) {
      case 'usageLimitExceeded':
      case 'rate_limit_exceeded':
      case 'insufficient_quota':
        return 'usage'
      case 'responseStreamDisconnected':
      case 'responseStreamConnectionFailed':
        return 'connection'
      case 'unauthorized':
      case 'invalid_api_key':
        return 'login'
      case 'model_not_found':
      case 'model_not_available':
      case 'modelNotFound':
        return 'model'
    }
  }

  // Older runners send prose alone. Require a diagnostic at the beginning,
  // so incidental words in a path, URL or suggested command cannot decide the cause.
  const text = typeof message === 'string' ? message.trim().slice(0, 2000) : ''
  if (/^(?:unexpected (?:http )?status(?: code)?|http) 401\b/i.test(text)) return 'login'
  if (/^(?:unexpected (?:http )?status(?: code)?|http) 429\b/i.test(text)) return 'usage'
  if (
    /^(?:usage limit (?:reached|exceeded)\b|you(?:'ve| have) (?:hit|reached) your usage limit\b|rate limit (?:reached|exceeded)\b|quota exceeded\b)/i.test(
      text,
    )
  )
    return 'usage'
  if (
    /^(?:stream disconnected|connection (?:reset|closed|interrupted)|lost (?:the )?connection|websocket (?:closed|disconnected))\b/i.test(
      text,
    )
  )
    return 'connection'
  if (
    /^(?:not logged in|authentication (?:required|failed)|unauthorized(?=[.:]|$)|invalid api key|missing (?:api key|bearer)|please (?:sign in|run [`'"]?codex login))\b/i.test(
      text,
    )
  )
    return 'login'
  if (
    /^(?:(?:unknown|unsupported) model|(?:the )?(?:[`'"][^\n`'"]{1,128}[`'"] )?(?:selected |requested )?model(?: [`'"][^\n`'"]{1,128}[`'"])? (?:was |is )?(?:not (?:found|available|supported)|unavailable|unsupported|does not exist))\b/i.test(
      text,
    )
  )
    return 'model'
  return 'unknown'
}

type FailureEvent =
  | { error: unknown }
  | {
      method: string
      params: { willRetry?: boolean; error?: unknown; turn?: { status?: string; error?: unknown } }
    }

// Call after checking thread and turn ownership. Retry notices are nonterminal.
export function reportedFailure(event: FailureEvent): RunnerCause | undefined {
  if ('error' in event) return classify(event.error)
  if (event.method === 'error' && !event.params.willRetry) return classify(event.params.error)
  if (event.method === 'turn/completed' && event.params.turn?.status !== 'completed')
    return classify(event.params.turn?.error)
}
