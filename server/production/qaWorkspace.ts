import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Route } from 'playwright-core'
import { stateChange } from '../../shared/contracts.ts'
import { createLoops } from '../codex/loop.ts'
import { loopRequest } from '../../shared/loops.ts'
import { openStore } from '../storage.ts'
import { productionRequest, type ProductionState } from '../../shared/production/contracts.ts'
import { dispatch } from './operations.ts'
import { createLanding } from './lander.ts'

// Factory reviewing its own UI needs draft persistence, never the operator's
// service. Use the shipped storage code and migrations, never candidate code.
export type PreviewMode = 'offline' | 'goals' | 'disconnect'
export function qaWorkspace(mode: PreviewMode = 'offline') {
  const project = 'QA preview'
  const rootPin = randomBytes(12).toString('hex')
  const store = openStore(
    project,
    ':memory:',
    join(
      process.versions.electron && __filename.includes('app.asar')
        ? join(process.resourcesPath, 'app.asar')
        : process.cwd(),
      'server/db/migrations',
    ),
  )
  // A paused proposal exercises the real confirmation UI without granting
  // the preview a runner, a checkout, or permission to decide a live goal.
  const started = Date.now()
  if (mode === 'offline')
    store.saveGoal({
      id: randomUUID(),
      title: 'Inventory',
      repo: project,
      instructions: 'Summarize stock levels for the preview.',
      checks: ['Show available units.'],
      budget: 1,
      write: false,
      reviewBuilders: true,
      status: 'paused',
      steps: [],
      note: 'Offline QA handoff',
      feedback: [],
      next: 'Builder',
      cycle: 1,
      slot: 0,
      started,
      proposal: {
        id: randomUUID(),
        created: started,
        prompt: 'Summarize available units.',
        cycle: 1,
        slot: 0,
        agent: 'Stock specialist',
        access: 'read-only',
        effort: 'medium',
      },
    })
  const admission = mode === 'offline' ? undefined : createLoops(store, 'admission-only')
  let disconnect = mode === 'disconnect'
  let remaining = 8 * 1024 * 1024
  return {
    close: () => store.close(),
    handle(route: Route, path: string) {
      const req = route.request()
      const data = req.postDataBuffer()
      if (!data || data.length > 300000 || (remaining -= data.length) < 0) return route.abort()
      try {
        const input = JSON.parse(data.toString())
        if (path === '/api/info')
          return route.fulfill({
            json: {
              project,
              cwd: project,
              version: 'Offline QA',
              rootPin,
              runnerStatus: admission
                ? undefined
                : {
                    phase: 'unavailable',
                    reason: 'Job execution is disabled in the isolated preview.',
                  },
            },
          })
        if (req.headers()['x-factory-root'] !== rootPin) return route.abort()
        if (path === '/api/state') {
          if (input.key) {
            const change = stateChange.parse(input)
            if (!['preferences', 'library', 'layout', 'pipelines'].includes(change.key))
              return route.abort()
            const json = store.compareAndSave(change, req.headers()['x-factory-revision'])
            return route.fulfill({ json, status: json.phase === 'conflict' ? 409 : 200 })
          }
          const { data, revisions } = store.readWorkspace()
          return route.fulfill({
            json: data,
            headers: { 'X-Factory-Revisions': JSON.stringify(revisions) },
          })
        }
        if (path === '/api/projects' && input.action === 'list')
          return route.fulfill({
            json: {
              selected: 'root',
              choices: [{ id: 'root', path: project, name: project, root: true, main: true }],
            },
          })
        if (path === '/api/notices' && Number.isSafeInteger(input.after))
          return route.fulfill({ json: store.notices(input.after) })
        if (
          path === '/api/scheduled' &&
          (input.after === undefined || Number.isSafeInteger(input.after))
        )
          return route.fulfill({ json: store.tickets(input.after) })
        if (path === '/api/goal-drafts')
          return route.fulfill({ json: store.goalDrafts(project, input) })
        if (path === '/api/goals') {
          if (input.action === 'list')
            return route.fulfill({ json: admission?.handle({ action: 'list' }) ?? store.goals() })
          if (!admission) return route.abort()
          const request = loopRequest.parse(input)
          if (request.action === 'pause') return route.fulfill({ json: admission.handle(request) })
          if (
            request.action !== 'start' ||
            !request.requestId ||
            request.input.repo !== project ||
            request.input.source ||
            request.input.repair ||
            (request.input.pipeline?.repo && request.input.pipeline.repo !== project)
          )
            return route.abort()
          const { requestId, draftRevision } = request
          if (!store.goals().some((g) => g.requestId === requestId)) {
            if (draftRevision)
              store.assertGoalDraft(project, requestId, draftRevision, request.input)
            else store.assertNoGoalDraft(project, requestId)
          }
          const json = admission.handle(request)
          if (disconnect) {
            disconnect = false
            return route.abort('connectionreset')
          }
          return route.fulfill({ json })
        }
        if (path === '/api/production') {
          const { action, revision, project: target } = productionRequest.parse(input)
          if (target !== project || (action.type !== 'read' && action.type !== 'skills'))
            return route.fulfill({ status: 403, json: { error: 'Unavailable in offline QA.' } })
          const snapshot: ProductionState = store.readProduction(project) ?? {
            revision: 0,
            skills: { 'design-principles': '', 'project-goals': '', 'empirical-research': '' },
            tickets: [],
            trials: [],
            landing: createLanding(),
            history: [],
          }
          if (action.type === 'skills') {
            if (revision !== snapshot.revision)
              return route.fulfill({
                status: 409,
                json: { error: 'Project data changed. Refresh before continuing.' },
              })
            // Only local skill decisions can be edited. No checkout, runner, or host data.
            dispatch(snapshot, action, project, () => {
              throw Error('Offline QA has no checkout.')
            })
            snapshot.revision++
            store.saveProduction(project, snapshot)
          }
          return route.fulfill({ json: snapshot })
        }
      } catch {
        return route.fulfill({ status: 400, json: { error: 'Invalid preview request.' } })
      }
      return route.fulfill({ status: 403, json: { error: 'Unavailable in offline QA.' } })
    },
  }
}
