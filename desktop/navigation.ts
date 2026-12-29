import { workspaceAddress } from '../shared/workspaceLanding.ts'
// A checkout switch reloads the current document with a pinned identity.
// Keep all other navigation out of the privileged app window.
export function isWorkspaceDocument(url: string, origin?: string) {
  if (!origin) return false
  const [document, fragment] = url.split('#', 2)
  if (document !== origin + '/') return false
  if (!fragment) return true
  const fields = new URLSearchParams(fragment)
  if (!fields.has('root') || url.indexOf('#') !== url.lastIndexOf('#')) return false
  return !!workspaceAddress(fields)
}

type Document = { getURL(): string; executeJavaScript(script: string): Promise<unknown> }

export async function rendererHandshake(
  page: Document,
  origin: string,
  action: 'ready' | 'save',
  timeout = 15000,
) {
  const url = page.getURL()
  if (!isWorkspaceDocument(url, origin)) throw Error('Unexpected workspace document.')
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error('Factory did not respond in time.')), timeout)
  })
  // Static scripts only. No renderer-accessible IPC or main-process APIs.
  const script =
    action === 'ready'
      ? `new Promise(resolve => {
        function check() {
          if (typeof window.__factoryFlushWrites === 'function') resolve(true)
          else if (document.querySelector('[role="alert"]')) resolve(false)
          else setTimeout(check, 50)
        }
        check()
      })`
      : 'Promise.resolve(window.__factoryFlushWrites()).then(() => true)'
  try {
    const ready = await Promise.race([page.executeJavaScript(script), expired])
    const after = page.getURL()
    if (
      ready !== true ||
      !isWorkspaceDocument(after, origin) ||
      (action === 'save' && url !== after)
    )
      throw Error('Workspace did not finish loading or changed during save.')
  } finally {
    clearTimeout(timer)
  }
}
