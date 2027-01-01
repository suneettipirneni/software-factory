import { headers, workspaceId } from './storage'

export const preference = 'factory.skipWelcome'

export function showWelcome() {
  try {
    return localStorage.getItem(preference) === '0'
  } catch {
    return false
  }
}

function recentKey() {
  return 'factory.recentCheckouts.' + headers['X-Factory-Root']
}

export function recentIds(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(recentKey()) ?? '[]')
    if (Array.isArray(ids)) return ids.filter((id) => typeof id === 'string')
  } catch {
    // History is optional. The runner still supplies the current checkout.
  }
  return []
}

export function rememberCheckout() {
  try {
    const ids = [workspaceId, ...recentIds().filter((id) => id !== workspaceId)]
    localStorage.setItem(recentKey(), JSON.stringify(ids.slice(0, 8)))
  } catch {
    // Storage may be disabled.
  }
}
