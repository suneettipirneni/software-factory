import { openLibrary } from './agentProfiles'
import { scheduleState, visibleTo } from '../../shared/libraryScope'
import { projectPipelines, mergeProjectPipelines, type Pipeline } from '../../shared/pipelines'
import { changeLibrary, type LibraryChange } from './libraryChanges'
import { useScheduleFeed } from './useScheduleFeed'
import { afterDelivery, occurrence, applyDeliveries } from '../../shared/schedule'
import {
  stored,
  persist,
  connected,
  refreshKnowledge,
  workspaceId,
  headers,
  starterOverview,
} from './storage'
import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { toast } from 'sonner'
import type { useTasks } from '../tasks/useTasks'
export const collections = ['Agents', 'Playbooks', 'Automations', 'Knowledge'] as const
export type Collection = (typeof collections)[number]
import type { RecordItem } from '../../shared/contracts'
export type { RecordItem }
export type Draft = {
  automationId?: string
  delegation?: import('../../shared/delegation').Delegation
  threadContext?: import('../team/delegate').ThreadExcerpt[]
  browser?: import('../../shared/contracts.ts').PreviewGrant
  parent?: number
  repo?: string
  title?: string
  investigation?: import('../../shared/ciInvestigation').CiInvestigation
  references?: string[]
  referenceSource?: number
  instructions?: string
  profile?: string
  profileId?: string
  playbook?: string
  note?: string
  queued?: number
}
export function useLibrary(
  repo: string,
  { enqueue, deliver }: Pick<ReturnType<typeof useTasks>, 'enqueue' | 'deliver'>,
) {
  const [data, set] = useState<RecordItem[]>(() =>
    openLibrary(
      stored<RecordItem[] | undefined>('library', undefined),
      connected ? headers['X-Factory-Root'] + '/' + workspaceId : undefined,
      connected ? starterOverview : undefined,
    ),
  )
  const [pipelines, updateTeams] = useState(() => stored<Pipeline[]>('pipelines', []))
  function setPipelines(teams: Pipeline[]) {
    if (latest.current.repo !== repo) throw Error('Reopen Teams in the current project.')
    const next = mergeProjectPipelines(pipelines, teams, repo)
    updateTeams(next)
    persist('pipelines', next)
  }
  const latest = useRef({ repo, data })
  useLayoutEffect(() => {
    latest.current = { repo, data }
  }, [repo, data])
  const visible = data.filter((i) => visibleTo(i, repo))
  const list = (kind: Collection) => visible.filter((i) => i.kind === kind)
  function refreshReferences(signal: AbortSignal) {
    return refreshKnowledge(
      data,
      signal,
      () => latest.current.repo === repo && latest.current.data === data,
      (next) => {
        latest.current.data = next
        set(next)
      },
    )
  }
  function commit(change: LibraryChange) {
    try {
      if (latest.current.repo !== repo) throw Error('The project changed. Reopen the resource.')
      const next = changeLibrary(latest.current.data, repo, change, Date.now())
      latest.current.data = next
      // A chat receipt can wait for this exact save immediately, before
      // React runs the effect that also handles initial library seeding.
      if (connected) persist('library', next)
      set(next)
      return true
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Library change failed.')
      return false
    }
  }
  function restore(id: string, version: number, shared = false) {
    return commit({
      action: 'restore',
      id,
      version,
      shared,
      expected: data.find((row) => row.id === id),
    })
  }
  function save(entry: RecordItem, shared = false) {
    return commit({
      action: 'save',
      entry,
      shared,
      expected: data.find((row) => row.id === entry.id),
    })
  }
  function remove(id: string, shared = false) {
    if (pipelines.some((p) => p.steps.some((s) => s.agent === id))) {
      toast.error('Reassign this agent in Teams first.')
      return false
    }
    return commit({ action: 'remove', id, shared, expected: data.find((row) => row.id === id) })
  }
  const scheduleFeed = useScheduleFeed((rows) => {
    deliver(rows)
    const current = latest.current.data
    const next = applyDeliveries(current, rows)
    if (next !== current) {
      latest.current.data = next
      set(next)
    }
  })
  useEffect(() => {
    if (!connected || stored('library', undefined) !== data) persist('library', data)
    if (connected) return
    function tick() {
      const now = Date.now()
      const current = latest.current.data
      let next = current
      for (const job of current) {
        const status = scheduleState(current, job, now)
        if (status.state !== 'ready') continue
        const { book, agent } = status
        enqueue(
          job.name,
          book.body,
          job.repo!,
          agent || book.profile || 'Builder',
          book.id,
          undefined,
          { automation: occurrence(job, now) },
        )
        next = next.map((item) => (item === job ? { ...job, ...afterDelivery(job, now) } : item))
        toast.success(job.name + ' queued in ' + job.repo)
      }
      if (next !== current) {
        latest.current.data = next
        set(next)
      }
    }
    tick()
    const timer = setInterval(tick, 15000)
    return () => clearInterval(timer)
  }, [data])
  return {
    data,
    scheduleFeed,
    visible,
    pipelines: projectPipelines(pipelines, repo),
    setPipelines,
    list,
    refreshReferences,
    setAgentRuntime: (expected: RecordItem, value: import('../../shared/models').Runtime) =>
      commit({ action: 'runtime', expected, id: expected.id, value }),
    hireTeam: (hires: RecordItem[]) => commit({ action: 'hireTeam', hires, expected: data }),
    addSpecialists: () => commit({ action: 'addSpecialists', expected: data }),
    save,
    restore,
    remove,
    repo,
  }
}
export type Library = ReturnType<typeof useLibrary>
export { buildPrompt } from './buildPrompt'
