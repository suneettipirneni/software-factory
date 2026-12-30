import { scheduleState, visibleTo } from '../../shared/libraryScope'
import { projectPipelines, mergeProjectPipelines, type Pipeline } from '../../shared/pipelines'
import { changeLibrary, type LibraryChange } from './libraryChanges'
import { useScheduleFeed } from './useScheduleFeed'
import { afterDelivery, occurrence, applyDeliveries } from '../../shared/schedule'
import { stored, persist, connected, refreshKnowledge } from './storage'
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
const lead: RecordItem = {
  kind: 'Agents',
  name: 'Lead',
  body: 'Clarify the scope and plan verifiable milestones. Call out assumptions and identify the first independent check.',
  effort: 'medium',
  id: 'lead',
}
const defaults: RecordItem[] = [
  {
    kind: 'Agents',
    name: 'Builder',
    body: 'Own the requested behavior end to end. Check existing conventions, trace affected callers and preserve unrelated work. Verify the result and a realistic failure case after the final edit. Report outcomes, evidence and remaining risks.',
    effort: 'medium',
    id: 'build',
  },
  {
    kind: 'Agents',
    name: 'Reviewer',
    body: 'Review changes for correctness, accessibility, and regressions. Report prioritized findings with file locations and reproduction steps. Do not edit files.',
    effort: 'high',
    id: 'review',
  },
  {
    kind: 'Agents',
    name: 'Tester',
    body: 'Reproduce the reported behavior, add focused regression coverage when permitted, run the relevant suite and report the evidence.',
    effort: 'medium',
    id: 'test',
  },
  {
    kind: 'Playbooks',
    id: 'release',
    name: 'Release readiness',
    profile: 'Reviewer',
    body: 'Inspect the current branch and working tree. Identify missing verification, breaking changes and user-facing risks. Produce a go or no-go recommendation. Do not publish anything.',
  },
  {
    kind: 'Playbooks',
    id: 'repro',
    name: 'Regression check',
    profile: 'Tester',
    body: 'Identify affected public behavior. Verify both successful and failing paths, including edge cases. Summarize gaps and exact commands run.',
  },
  {
    kind: 'Playbooks',
    id: 'fix',
    name: 'Fix a bug',
    profile: 'Builder',
    body: 'Reproduce the issue, isolate the root cause, implement a focused fix, and verify with a regression test.',
  },
  {
    kind: 'Knowledge',
    id: 'standards',
    name: 'Review standards',
    body: 'Include evidence for each behavioral claim. For interface changes check keyboard controls and layouts at 320px and desktop widths.',
  },
  {
    kind: 'Automations',
    id: 'daily',
    name: 'Daily release check',
    body: 'release',
    cadence: 'Daily',
    repo: 'acme/web',
    enabled: false,
  },
]

export function useLibrary(
  repo: string,
  { enqueue, deliver }: Pick<ReturnType<typeof useTasks>, 'enqueue' | 'deliver'>,
) {
  const [data, set] = useState<RecordItem[]>(() => {
    try {
      const rows = stored('library', defaults)
      return rows.some((a) => a.kind === 'Agents' && (a.id === 'lead' || a.name === 'Lead'))
        ? rows
        : [...rows, lead]
    } catch {
      return defaults
    }
  })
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
    save,
    restore,
    remove,
    repo,
  }
}
export type Library = ReturnType<typeof useLibrary>
export { buildPrompt } from './buildPrompt'
