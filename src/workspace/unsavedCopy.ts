import { unsavedChanges } from './storage'
export const labels = {
  teamUsage: 'Team usage',
  layout: 'Workspace layout',
  sessionViews: 'Session views',
  pipelines: 'Team pipelines',
  teamRead: 'Team read status',
  teamFollows: 'Followed team threads',
  teamDrafts: 'Team drafts',
  team: 'Team messages',
  tasks: 'Sessions',
  library: 'Library',
  reports: 'Reports',
  friction: 'Friction notices',
  projects: 'Projects',
  preferences: 'Preferences',
}

export function download() {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(unsavedChanges(), null, 2)], { type: 'application/json' }),
  )
  link.download = 'factory-unsaved-' + Date.now() + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
