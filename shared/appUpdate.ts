export const factoryRepository = 'suneettipirneni/software-factory'
export const factorySource = 'https://github.com/' + factoryRepository
export const validRevision = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)

export type SourceVersion = { sha: string; title: string }
export async function latestSource(signal: AbortSignal): Promise<SourceVersion> {
  const response = await fetch(
    'https://api.github.com/repos/' + factoryRepository + '/commits/main',
    {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal,
    },
  )
  if (!response.ok) throw Error('GitHub unavailable')
  const data = await response.json()
  if (!validRevision(data.sha) || typeof data.commit?.message !== 'string')
    throw Error('Invalid commit')
  return { sha: data.sha, title: data.commit.message.split(/[\r\n]/)[0].slice(0, 160) }
}

export const buildSteps = [
  'Confirm update',
  'Fetch source',
  'Install dependencies',
  'Install Electron',
  'Build Factory',
  'Stage app',
] as const
export type UpdateStatus =
  | { phase: 'idle' }
  | { phase: 'building'; sha: string; step: (typeof buildSteps)[number] }
  | { phase: 'installing'; sha: string }
  | { phase: 'ready'; sha: string; error?: string }
  | { phase: 'failed'; sha: string; error: string }

export interface DesktopUpdate {
  status(): Promise<UpdateStatus>
  build(sha: string): Promise<UpdateStatus>
  install(sha: string): Promise<UpdateStatus>
}
