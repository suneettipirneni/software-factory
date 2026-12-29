import type { Preview } from '../../shared/browser'
import { request } from './storage'

export async function openLocalPage(url: string, current: () => boolean) {
  const page = await request<Preview | null>('browser', { action: 'status' })
  if (!current()) return
  if (page?.controlled) throw Error('Take control of the current page before opening a link.')
  if (page?.url === url) return page
  return request<Preview>(
    'browser',
    page && new URL(page.url).origin === new URL(url).origin
      ? { action: 'goto', id: page.id, controlId: page.controlId, text: url }
      : { action: 'open', mobile: false, url },
  )
}
export function grantFor(page: Preview) {
  const { id, controlId, width, height, url } = page
  return { id, controlId, frame: { width, height, url, revision: page.revision } }
}
