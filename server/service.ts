import { sessionChecks } from '../shared/production/lifecycleLearning.ts'
import { discussionParents } from './codex/teamContext.ts'
import { builderRoutingError, canAgentWrite } from '../shared/pipelines.ts'
import { checkoutSetup } from './production/initialize.ts'
import { deliveryContext } from '../shared/production/routing.ts'
import { advice } from './production/experience.ts'
import { skillContext } from '../shared/production/workflow.ts'
import { profileDirectory } from '../shared/codexProfile.ts'
import { inspectProfile, profileLogin } from './codex/profile.ts'
import { withHandoff } from '../shared/handoff.ts'
import { teamDeliveryRequest } from '../shared/teamDeliveries.ts'
import { teamDeliveries } from './teamDeliveries.ts'
import { deliveryHistoryRequest } from '../shared/deliveryReceipt.ts'
import { deliveryHistory } from './deliveryHistory.ts'
import { healthRequest, type WorkspaceHealth } from '../shared/workspaceHealth.ts'
import { diskUsage } from './db/diskUsage.ts'
import { servicePin } from './db/ownership.ts'
import { assertLaunchRetry } from './db/jobOwnership.ts'
import { assertApprovalChanges, assertLaunchEvidence } from '../shared/approval.ts'
import { workspaceRuntime } from './runtime.ts'
import { discoverProjects, checkoutId, identity } from './scopes.ts'
import { builderCheckout, waitingBuilder } from './builderCheckout.ts'
import { workingTree } from './workingTree.ts'
import { repairReview } from './repairChanges.ts'
import { verifyRepairDecisions } from './repairApproval.ts'
import { projectOverview } from './projectOverview.ts'
import { repairQuery } from '../shared/repairChanges.ts'
import { deliveryRequest } from '../shared/repairDelivery.ts'
import { deliverRepair } from './repairDelivery.ts'
import { repairs, assertRepairCheckout } from './repairs.ts'
import { branchReview } from './branchReview.ts'
import { github } from './github.ts'
import { ciQueueRevision, ciLaunch, verifyCiLaunch, type GitHubReader } from './ciLaunch.ts'
import {
  pauseRequest,
  resumeRequest,
  startRequest,
  stateChange,
  steerRequest,
} from '../shared/contracts.ts'
import { loopRequest, sameGoalInput } from '../shared/loops.ts'
import { createServer } from 'node:http'
import { renderer } from './renderer.ts'
import { basename, extname } from 'node:path'
import { runnerAvailability } from './codex/availability.ts'
import { steeringMemory, type MemoryReceipt } from './production/learning.ts'
import { UnconfirmedSteer } from './codex/steering.ts'
import { streamEvents } from './codex/supervisor.ts'

export async function startFactory(
  cwd: string,
  port: number,
  dist: string,
  binary = 'codex',
  frontend = port,
  worktreeBase = process.env.FACTORY_WORKTREES || undefined,
  readGitHub: GitHubReader = github,
) {
  let host = ''
  let closed = false
  const scopes = await discoverProjects(cwd, undefined, worktreeBase)
  const setup = checkoutSetup()
  const steeringReceipts = new WeakMap<object, Map<string, MemoryReceipt>>()
  const contexts = new Map<string, ReturnType<typeof workspaceRuntime>>()
  let desktopState: 'initial' | 'hidden' | 'visible' = 'initial'
  function restore(runtime: ReturnType<typeof workspaceRuntime>) {
    if (status.phase !== 'ready' || closed || desktopState !== 'visible') return 0
    try {
      return runtime.resumeAfterShutdown()
    } catch (error) {
      console.warn('Session recovery deferred.', error)
      return 0
    }
  }
  async function context(id: string) {
    const dir = await scopes.checkout(id)
    if (closed) throw Error('Workspace closed.')
    let runtime = contexts.get(id)
    if (!runtime) {
      runtime = workspaceRuntime(id, dir, binary, dist, () => [
        frontend,
        Number(host.split(':')[1]),
      ])
      contexts.set(id, runtime)
      restore(runtime)
    }
    runtime.check()
    return runtime
  }
  const ui = renderer(dist)
  const types: Record<string, string> = {
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.html': 'text/html',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.glb': 'model/gltf-binary',
    '.hdr': 'image/vnd.radiance',
    '.woff2': 'font/woff2',
  }

  const probe = runnerAvailability(cwd, binary)
  let status = await probe.check()
  const version = () => (status.phase === 'ready' ? status.version : 'Codex CLI unavailable')
  function requireRunner() {
    if (status.phase === 'unavailable') throw Error(status.reason)
  }
  const root = await context('root')
  const login = profileLogin()
  const rootPin = servicePin(scopes.rootPin, root.journal)
  const server = createServer(async (req, res) => {
    const url = req.url || '/'
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers.host !== host) {
      res.writeHead(403).end()
      return
    }
    if (req.method === 'GET') {
      const file = url === '/' ? '/index.html' : url
      try {
        const bytes = file.startsWith('/') ? await ui.read(file.slice(1)) : undefined
        if (!bytes) {
          res.writeHead(404).end()
          return
        }
        res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
        // Only Vite's fingerprinted static assets survive a reload. The shell,
        // journal, API responses and errors must always come from this service.
        if (/^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css|woff2|glb|hdr)$/.test(file))
          res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
        res.end(
          file === '/index.html'
            ? bytes
                .toString()
                .replace('<head>', '<head><meta name="factory-server" content="local">')
            : bytes,
        )
      } catch {
        res
          .writeHead(503, { 'Retry-After': '1', 'Content-Type': 'text/plain; charset=utf-8' })
          .end('Factory is waiting for a complete renderer build. Retry after pnpm build finishes.')
      }
      return
    }
    // Never accept OS paths, shell strings, command flags, or arbitrary Codex thread IDs from a client.
    if (
      req.method !== 'POST' ||
      req.headers.origin !== 'http://' + host ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers['x-factory'] !== '1'
    ) {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Content-Type', 'application/json')
    try {
      let raw = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        raw += part
        if (
          raw.length >
          (url === '/api/state' ? 32000000 : url === '/api/review-clips' ? 22400000 : 300000)
        )
          throw Error('Request is too large.')
      }
      const body = JSON.parse(raw)
      if (
        desktopState === 'hidden' &&
        ['/api/start', '/api/resume', '/api/goals', '/api/production'].includes(url) &&
        body.action?.type !== 'read' &&
        body.action !== 'list'
      )
        throw Error('Reopen Factory to continue.')
      const scope = String(req.headers['x-factory-workspace'] || 'root')
      if (!/^(root|[a-f0-9]{24})$/.test(scope)) throw Error('Unknown workspace')
      const pin = req.headers['x-factory-root']
      const browser = req.headers['sec-fetch-site'] !== undefined
      if (pin !== undefined ? pin !== rootPin : browser && url !== '/api/info') {
        res.writeHead(409).end(
          JSON.stringify({
            error: 'Workspace changed. Reopen the original folder or open Factory in a new tab.',
          }),
        )
        return
      }
      if (contexts.get('root') !== root) throw Error('Workspace changed. Restart Factory.')
      if (scope !== 'root' || url === '/api/projects' || url === '/api/checkout-status')
        root.check()
      if (url === '/api/checkout-status') {
        res.end(JSON.stringify(await scopes.preview(scope, body)))
        return
      }
      if (url === '/api/projects') {
        const result = await scopes.handle(scope, body)
        res.end(
          JSON.stringify({
            ...result,
            choices: result.choices.map((t) => ({
              ...t,
              active:
                (contexts.get(t.id)?.runner.activeCount() || 0) +
                (contexts.get(t.id)?.production.activeCount() || 0),
            })),
          }),
        )
        return
      }
      const healthOp = url === '/api/workspace-health' ? healthRequest.parse(body) : undefined
      const teamDelivery =
        url === '/api/team-deliveries' ? teamDeliveryRequest.parse(body) : undefined
      // A Team read is only meaningful from an already active discussion.
      // Never let a stale workspace header start another checkout's scheduler.
      if (teamDelivery && !contexts.has(scope)) throw Error('Open the source discussion first.')
      const history =
        url === '/api/delivery-history' ? deliveryHistoryRequest.parse(body) : undefined
      const delivery = url === '/api/repair-delivery' ? deliveryRequest.parse(body) : undefined
      const signingIn = url === '/api/codex-login'
      if (
        signingIn &&
        (pin !== rootPin ||
          !contexts.has(scope) ||
          !body ||
          !profileDirectory(body.id) ||
          Object.keys(body).length !== 1)
      )
        throw Error('Reopen the checkout profile before signing in.')
      if (
        url === '/api/codex-profile' &&
        (!contexts.has(scope) ||
          !body ||
          typeof body !== 'object' ||
          Array.isArray(body) ||
          Object.keys(body).length)
      )
        throw Error('Open the checkout before inspecting its Codex profile.')
      const runtime = await context(scope)
      const { cwd, storage, preview, runner, loops, source, catalog, backups, check } = runtime
      const guard = () => {
        if (closed || contexts.get('root') !== root || contexts.get(scope) !== runtime)
          throw Error('Workspace closed.')
        if (runtime !== root) root.check()
        check()
      }
      if (signingIn) {
        const controller = new AbortController()
        res.once('close', () => controller.abort())
        if (res.destroyed) return
        const profile = await login.start(cwd, binary, body.id, controller.signal, guard)
        guard()
        if (profileDirectory(profile.id) === 'app') {
          for (const active of contexts.values()) active.catalog.invalidate()
        } else catalog.invalidate()
        res.end(JSON.stringify(profile))
        return
      }
      if (url === '/api/codex-profile') {
        guard()
        const profile = await inspectProfile(cwd, binary)
        guard()
        res.end(JSON.stringify(profile))
        return
      }
      if (teamDelivery) {
        res.end(
          JSON.stringify(
            await teamDeliveries(teamDelivery, {
              runtime,
              scope,
              scopes,
              check: guard,
              active: (id) => contexts.get(id),
            }),
          ),
        )
        return
      }
      if (history) {
        res.end(
          JSON.stringify(await deliveryHistory(history, { runtime, scope, scopes, check: guard })),
        )
        return
      }
      if (delivery) {
        res.end(
          JSON.stringify(await deliverRepair(delivery, { runtime, scope, scopes, check: guard })),
        )
        return
      }
      if (healthOp) {
        // A status read never touches a job or attempts to repair the journal.
        // Recheck the binding after filesystem I/O, before accessing a retained runtime.
        const disk = await diskUsage(cwd, storage.file)
        guard()
        const health: WorkspaceHealth = {
          disk,
          journal:
            healthOp.action === 'retry-journal' ? runner.retryJournal() : runner.journalStatus(),
          checkedAt: Date.now(),
        }
        res.end(JSON.stringify(health))
        return
      }
      if (url === '/api/artifacts') {
        guard()
        res.end(JSON.stringify(storage.readArtifacts(body)))
        return
      }
      if (url === '/api/backups') {
        res.end(JSON.stringify(await backups(body)))
        return
      }
      const project = 'local/' + basename(cwd)
      if (url === '/api/board') {
        guard()
        if (body?.action?.type === 'manage') requireRunner()
        const result = await runtime.board.handle(body)
        guard()
        res.end(JSON.stringify(result))
        return
      }
      if (url === '/api/production/checkout') {
        guard()
        res.setHeader('Cache-Control', 'no-store')
        const result = await setup(runtime, body, guard, () => scopes.prepareRepository(scope))
        guard()
        res.end(JSON.stringify(result))
        return
      }
      if (url === '/api/production/preview') {
        guard()
        res.setHeader('Cache-Control', 'no-store')
        const response = await runtime.sandboxApp.handle(body)
        guard()
        res.end(JSON.stringify(response))
        return
      }
      if (url === '/api/production/browser') {
        guard()
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify(runtime.production.browser(body)))
        return
      }
      if (url === '/api/production') {
        guard()
        res.end(JSON.stringify(runtime.production.handle(body)))
        return
      }
      if (url === '/api/review-clips') {
        guard()
        res.end(JSON.stringify(storage.reviewClips(project, body)))
        return
      }
      if (url === '/api/browser') {
        res.end(JSON.stringify(await preview.handle(body)))
        return
      }
      if (url === '/api/models') {
        requireRunner()
        guard()
        const models = await catalog()
        guard()
        res.end(JSON.stringify(models))
        return
      }
      if (url === '/api/source') {
        res.end(JSON.stringify(await source(body)))
        return
      }
      if (url === '/api/repair-changes') {
        const query = repairQuery.parse(body)
        const goal = storage.goals().find((g) => g.id === query.id && g.repo === project)
        if (!goal?.repair || goal.repair.target !== scope || goal.status !== 'review')
          throw Error('Open a completed repair in its checkout to inspect changes.')
        const result = await repairReview(cwd, goal.repair, guard, query.selected)
        guard()
        res.end(JSON.stringify(result))
        return
      }
      if (url === '/api/repairs') {
        res.end(
          JSON.stringify(
            await repairs(body, {
              scope,
              runtime,
              scopes,
              context,
              active: (id) => contexts.get(id),
              check: guard,
            }),
          ),
        )
        return
      }
      if (url === '/api/branch-review') {
        const result = await branchReview(cwd, body)
        guard()
        res.end(JSON.stringify(result))
        return
      }
      if (url === '/api/tree') {
        res.end(JSON.stringify(await workingTree(cwd, body)))
        return
      }
      if (url === '/api/github') {
        res.end(JSON.stringify(await readGitHub(cwd, body)))
        return
      }
      if (url === '/api/state') {
        if (body.key) {
          const input = stateChange.parse(body)
          const expected = req.headers['x-factory-revision']
          // Let compareAndSave return the normal conflict for a stale workspace.
          if (
            input.key === 'tasks' &&
            input.value.some((row) => row.decision === 'Approved') &&
            (typeof expected === 'string' ? expected === storage.revision('tasks') : !browser)
          ) {
            const revision = storage.revision('tasks')
            const recording = assertApprovalChanges(
              storage.snapshot().tasks ?? [],
              input.value,
              storage,
            )
            if (recording.some((t) => t.goal || t.repairProof)) {
              const verifying = verifyRepairDecisions(recording, storage.goals(), cwd, scope, guard)
              if (verifying) {
                await verifying
                guard()
                // A renderer edit may have landed during Git I/O. Preserve the
                // normal revision conflict for the browser and fail closed for
                // clients without an expected revision.
                if (storage.revision('tasks') === revision) {
                  assertApprovalChanges(storage.snapshot().tasks ?? [], input.value, storage)
                } else if (typeof expected !== 'string') {
                  throw Error('The review changed. Refresh before approving.')
                }
              }
            }
          }
          if (typeof expected !== 'string') {
            // Non-browser fixture clients may seed an isolated store directly.
            if (browser) {
              res
                .writeHead(428)
                .end(JSON.stringify({ error: 'Reopen Factory before saving changes.' }))
              return
            }
            storage.save(input)
            res.end('{}')
            return
          }
          const result = storage.compareAndSave(input, expected)
          if (result.phase === 'conflict') res.writeHead(409)
          else if (input.key === 'team') runtime.production.channelChanged()
          res.end(JSON.stringify(result))
          return
        }
        const { data: snapshot, revisions } = storage.readWorkspace()
        if (snapshot.library === undefined || req.headers['x-factory-overview'] === '1')
          res.setHeader('X-Factory-Overview', JSON.stringify(projectOverview(cwd)))
        res.setHeader('X-Factory-Revisions', JSON.stringify(revisions))
        res.end(JSON.stringify(snapshot))
        return
      }
      if (url === '/api/notices') {
        if (!Number.isSafeInteger(body.after) || body.after < 0)
          throw Error('Invalid friction cursor.')
        res.end(JSON.stringify(storage.notices(body.after)))
        return
      }
      if (url === '/api/scheduled') {
        if (body.after !== undefined && (!Number.isSafeInteger(body.after) || body.after < 0))
          throw Error('Invalid schedule cursor.')
        res.end(JSON.stringify(storage.tickets(body.after)))
        return
      }
      if (url === '/api/builder-checkout') {
        waitingBuilder(loops.handle({ action: 'list' }), body.proposal, project)
        const preview = await builderCheckout(cwd, body.proposal)
        check()
        waitingBuilder(loops.handle({ action: 'list' }), body.proposal, project)
        res.end(JSON.stringify(preview))
        return
      }
      if (url === '/api/goal-drafts') {
        res.end(JSON.stringify(storage.goalDrafts(project, body)))
        return
      }
      if (url === '/api/goals') {
        let verified: import('../shared/loops.ts').BuilderDecision['checkout']
        if (body.action === 'recheck-delivery') {
          res.end(JSON.stringify(await loops.recheck(body, project, guard, requireRunner)))
          return
        }
        if (body.action === 'approve-builder') {
          const goal = waitingBuilder(loops.handle({ action: 'list' }), body.proposal, project)
          if (goal.write) {
            const preview = await builderCheckout(cwd, body.proposal)
            guard()
            if (goal.repair) assertRepairCheckout(goal.repair, scope, preview.git)
            if (preview.revision !== body.checkout)
              throw Error(
                'The checkout changed. Refresh checkout status and review the handoff again.',
              )
            // Record only the server's observations, never client-supplied branch metadata.
            verified = { revision: preview.revision, git: preview.git }
          }
        }
        if (body.action === 'start') {
          // Without a request ID this is always a new launch. Preserve the
          // runner diagnostic even when setup probes omit the brief.
          if (!body.requestId) requireRunner()
          const start = loopRequest.parse(body)
          if (start.action !== 'start') throw Error('Invalid launch request.')
          const { requestId, input, draftRevision } = start
          if (input.pipeline?.repo !== undefined && input.pipeline.repo !== project)
            throw Error('This team belongs to another project.')
          if (input.repo !== project) throw Error('Open the matching checkout to start this goal.')
          if (input.repair && !requestId)
            throw Error('Launch the saved repair draft in this checkout.')
          if (draftRevision && !requestId) throw Error('A saved draft requires a request ID.')
          // Never dispatch a replay. A second catalog can lag behind a durable
          // receipt. Require exactly one matching launch in both places.
          if (requestId) {
            const matches = storage.goals().filter((g) => g.requestId === requestId)
            if (matches.length) {
              const [saved] = matches
              if (matches.length !== 1 || !sameGoalInput(saved, input))
                throw Error('This request ID was used with different goal input.')
              const rows = loops.handle({ action: 'list' })
              const accepted = rows.filter((g) => g.requestId === requestId)
              if (
                accepted.length !== 1 ||
                accepted[0].id !== saved.id ||
                !sameGoalInput(accepted[0], input)
              )
                throw Error('Launch saved. Refresh the goal list before continuing.')
              res.end(JSON.stringify(rows))
              return
            }
            if (input.repair) {
              if (!draftRevision || !input.pipeline || (input.write && !input.reviewBuilders))
                throw Error(
                  'Save the repair draft with a team and require approval for Builder edits.',
                )
              const preview = await builderCheckout(cwd, requestId)
              guard()
              assertRepairCheckout(input.repair, scope, preview.git)
            }
            if (draftRevision) storage.assertGoalDraft(project, requestId, draftRevision, input)
            else storage.assertNoGoalDraft(project, requestId)
          }
          if (input.write && input.pipeline) {
            const library = storage.profiles()
            if (library.length) {
              const problem = builderRoutingError(
                input.pipeline,
                library,
                project,
                storage.readProduction(project)?.staffing?.excluded,
              )
              if (problem) throw Error(problem)
            } else if (
              input.pipeline.steps.some((s) => s.role === 'Builder' && s.agent !== 'build')
            ) {
              throw Error('Open the saved project team before assigning an engineer.')
            }
          }
          if (requestId) requireRunner()
        }
        if (
          body.action === 'revise-delivery' ||
          body.action === 'answer-blocker' ||
          body.action === 'extend-cycle' ||
          body.action === 'retry-stall'
        ) {
          const goal = loops
            .handle({ action: 'list' })
            .find((g) => g.id === body.id && g.repo === project)
          if (!goal) throw Error('Open the original checkout to request changes.')
          if (
            !goal.guides?.some(
              (item) =>
                item.job === body.job &&
                (body.action === 'revise-delivery' ? item.revision : item.receipt === body.receipt),
            )
          )
            requireRunner()
        }
        if (body.action === 'resume-revision') {
          if (!loops.handle({ action: 'list' }).some((g) => g.id === body.id && g.repo === project))
            throw Error('Open the original checkout to resume this revision.')
          requireRunner()
        }
        if (body.action === 'resume' || body.action === 'approve-builder') requireRunner()
        res.end(JSON.stringify(loops.handle(body, verified)))
        return
      }
      if (url === '/api/pause') {
        guard()
        res.end(JSON.stringify(runner.pause(pauseRequest.parse(body).id)))
        return
      }
      if (url === '/api/resume') {
        guard()
        requireRunner()
        const { id, requestId } = resumeRequest.parse(body)
        res.end(JSON.stringify(runner.resume(id, requestId, project)))
        return
      }
      const job = runner.find(body.id)
      if (url === '/api/info') {
        const key = identity(cwd)
        if (body.refresh === true) {
          const unavailable = status.phase !== 'ready'
          status = await probe.check(true)
          if (unavailable) for (const c of contexts.values()) restore(c)
        }
        res.end(
          JSON.stringify({
            project,
            cwd,
            version: version(),
            checkoutId: key ? checkoutId(cwd, key) : undefined,
            runnerStatus: status,
            rootPin,
          }),
        )
        return
      }
      if (url === '/api/start') {
        requireRunner()
        const input = startRequest.parse(body)
        const { prompt, id, requestId, access, effort, model, browser, side, origin, queueId } =
          input
        const expected = req.headers['x-factory-tasks']
        const replay = () => {
          const existing = requestId && storage.find(requestId)
          if (!existing) return false
          assertLaunchRetry(existing.owner, input)
          res.end(JSON.stringify({ id: existing.id }))
          return true
        }
        if (replay()) return
        if (origin && origin.repo !== project)
          throw Error('Open the matching checkout to run this task.')
        if (id && (!job?.thread || !job.done || access !== job.access))
          throw Error('Cannot resume that thread with the requested permissions.')
        if (expected && expected !== storage.revision('tasks'))
          throw Error('Sessions changed in another window. Reload before starting a new turn.')
        const validate = (queueRevision?: string) => {
          if (queueId === undefined) return { ...ciLaunch(input), queueRevision: undefined }
          if (id) throw Error('A queue launch must start a new thread.')
          const { saved, rows } = storage.checkQueue(queueId, requestId, project)
          assertLaunchEvidence(saved, rows, storage)
          const launch = ciLaunch(
            input,
            saved.investigation,
            saved.investigation ? withHandoff('', saved, rows) : '',
          )
          const revision = launch.phase === 'verify' ? ciQueueRevision(saved, rows) : undefined
          if (queueRevision && queueRevision !== revision)
            throw Error('This delivery changed while checking GitHub. Reopen the queue.')
          return { ...launch, queueRevision: revision }
        }
        const investigation = validate()
        if (investigation.phase === 'verify') {
          const stillOpen = () => {
            guard()
            if (res.destroyed) throw Error('The investigation window closed.')
          }
          try {
            await verifyCiLaunch(cwd, investigation.pin, readGitHub, stillOpen)
          } catch (error) {
            stillOpen()
            if (replay()) return
            throw error
          }
          // A competing window can finish a launch or edit the queue while gh reads.
          stillOpen()
          if (replay()) return
          requireRunner()
          // Other sessions can finish during this read. A new session's
          // source and Knowledge are checked atomically by storage.start.
          if (queueId !== undefined) validate(investigation.queueRevision)
        }
        if (!id && access === 'workspace-write' && (input.session || origin)) {
          const roster = storage.profiles()
          const assignment = {
            profileId: input.session?.profileId,
            profileRole: input.session?.profileRole,
            profile: origin?.reporter,
          }
          const allowed = roster.length
            ? canAgentWrite(
                roster,
                project,
                assignment,
                storage.readProduction(project)?.staffing?.excluded,
              )
            : (!assignment.profileRole || assignment.profileRole === 'Builder') &&
              (assignment.profileId
                ? assignment.profileId === 'build'
                : !assignment.profile || assignment.profile === 'Builder')
          if (!allowed || input.session?.handoff)
            throw Error(
              'Only an assigned engineer can edit this project. Hand the change to a Builder.',
            )
        }
        const handoff = input.session?.handoff
        const status =
          handoff && access === 'read-only'
            ? deliveryContext(runtime.production.conversationState(), handoff.channel)
            : ''
        const lifecycle =
          !id && !side && access === 'workspace-write'
            ? sessionChecks(() => storage.readProduction(project), input.session?.title ?? prompt)
            : ''
        const decisions = [
          skillContext(storage.decisions(project)),
          advice(cwd, handoff?.topic || input.session?.instructions || prompt),
          lifecycle,
          status,
        ]
          .filter(Boolean)
          .join('\n\n')
        const next = runner.start(
          {
            prompt: decisions ? decisions + '\n\n' + prompt : prompt,
            access,
            effort,
            model,
            browser,
            side,
            origin,
            ...(handoff && { teamParents: discussionParents(input, storage) }),
            thread: job?.thread,
          },
          requestId,
          input,
        )
        res.end(JSON.stringify({ id: next.id }))
        return
      }
      if (!job) throw Error('This job is not available in the current workspace.')
      if (url === '/api/steer') {
        const input = steerRequest.parse(body)
        if (!job.steer || job.done) throw Error('This turn is no longer accepting instructions.')
        try {
          let receipts = steeringReceipts.get(job)
          if (!receipts) {
            receipts = new Map()
            steeringReceipts.set(job, receipts)
          }
          const memory = input.blockerId ? undefined : steeringMemory(cwd, input.text, guard)
          await job.steer(
            input.requestId,
            input.text,
            input.blockerId,
            memory ? () => receipts.set(input.requestId, memory()) : undefined,
          )
          res.end(
            JSON.stringify({
              status: 'accepted',
              requestId: input.requestId,
              memory: receipts.get(input.requestId),
            }),
          )
        } catch (error) {
          if (!(error instanceof UnconfirmedSteer)) throw error
          res.writeHead(202).end(JSON.stringify({ status: 'pending', requestId: input.requestId }))
        }
        return
      }
      if (url === '/api/stop') {
        job.stop()
        res.end('{}')
        return
      }
      if (url !== '/api/events') throw Error('Unknown action')
      streamEvents(job, body.offset ?? 0, res)
    } catch (e) {
      if (url === '/api/team-deliveries') {
        res.writeHead(400).end(
          JSON.stringify({
            error: 'Could not verify this approval. Refresh the fix in its Team thread.',
          }),
        )
        return
      }
      if (url === '/api/delivery-history') {
        res.writeHead(400).end(
          JSON.stringify({
            error: 'Could not verify this delivery. Refresh the history and try again.',
          }),
        )
        return
      }
      if (url === '/api/workspace-health') {
        res.writeHead(400).end(
          JSON.stringify({
            error: 'Storage check failed. Verify the open checkout and local service.',
          }),
        )
        return
      }
      res
        .writeHead(400)
        .end(JSON.stringify({ error: e instanceof Error ? e.message : 'Invalid request' }))
    }
  })

  await new Promise<void>((ready, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => ready())
  }).catch((e) => {
    for (const c of contexts.values()) c.close()
    throw e
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('Missing local address')
  host = '127.0.0.1:' + addr.port
  const clock = setInterval(() => {
    if (desktopState === 'hidden') return
    for (const [id, c] of contexts) {
      try {
        c.check()
      } catch {
        c.close()
        contexts.delete(id)
        continue
      }
      try {
        c.storage.tick()
      } catch (error) {
        console.error('Factory could not queue scheduled work. Retrying in 10 seconds.', error)
      }
    }
  }, 10000)
  return {
    url: 'http://' + host,
    checkoutPath(project: string, workspace?: string) {
      if (closed) return
      return [...contexts].find(([id, runtime]) => {
        if (workspace && id !== workspace) return false
        const key = identity(runtime.cwd)
        if (!key || checkoutId(runtime.cwd, key) !== project) return false
        runtime.check()
        return true
      })?.[1].cwd
    },
    pauseForShutdown() {
      if (closed || desktopState === 'hidden') return
      desktopState = 'hidden'
      try {
        for (const runtime of contexts.values()) runtime.pauseForShutdown()
      } catch (error) {
        desktopState = 'visible'
        for (const runtime of contexts.values()) restore(runtime)
        throw error
      }
    },
    resumeAfterShutdown() {
      if (closed || desktopState === 'visible') return 0
      desktopState = 'visible'
      let count = 0
      for (const runtime of contexts.values()) count += restore(runtime)
      return count
    },
    busy: () =>
      [...contexts.values()].some(
        (c) =>
          c.board.busy() ||
          c.production.busy() ||
          c.runner.activeCount() ||
          c.runner.journalStatus().pending,
      ),
    get version() {
      return version()
    },
    close() {
      if (closed) return
      clearInterval(clock)
      closed = true
      login.cancel()
      ui.close()
      for (const c of contexts.values()) c.close()
      server.close()
      server.closeAllConnections()
    },
  }
}
