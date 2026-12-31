import type { GoalStation } from '../floor/goalStations'
import type { ReviewItem } from './reviews'
import { createContext, useContext } from 'react'
import type { useProduction } from './useProduction'
import { Button } from '@/components/ui/button'

type Work = ReturnType<typeof useProduction> & {
  stations: GoalStation[]
  decisions: ReviewItem[]
  openTicket: (id: string) => void
  openSession: (id: string) => void
  openLanding: () => void
  openCheckouts: () => void
  openSettings: () => void
  openSkills: () => void
  linkScope: (repo: string) => string
  openMemory: (scope?: 'personal' | 'project', id?: string) => void
  openTrials: (id?: string) => void
  audit: () => void
}
export const ProjectWork = createContext<Work | null>(null)
export function useProjectWork() {
  const work = useContext(ProjectWork)
  if (!work) throw Error('Project workspace is missing')
  const openItem = (item: Pick<ReviewItem, 'id' | 'kind'>) => {
    switch (item.kind) {
      case 'ticket':
        return work.openTicket(item.id)
      case 'trial':
        return work.openTrials(item.id)
      case 'landing':
        return work.openLanding()
    }
  }
  return { ...work, openItem }
}

export function ProjectError() {
  const { desk, run } = useProjectWork()
  if (!desk.error) return null
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs text-warning" role="alert">
      {desk.error}
      <Button size="xs" variant="outline" onClick={() => run({ type: 'read' })}>
        Refresh project
      </Button>
    </div>
  )
}
