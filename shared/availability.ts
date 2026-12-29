// Ready means the local CLI answered a version probe. Sign-in and model
// permissions are verified by app-server only when explicitly requested.
export type RunnerStatus =
  { phase: 'ready'; version: string } | { phase: 'unavailable'; reason: string }
