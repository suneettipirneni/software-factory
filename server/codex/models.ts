import { codexEnvironment } from './home.ts'
import { spawn } from 'node:child_process'
import { z } from 'zod'
import { modelId, reasoning, type ModelChoice } from '../../shared/models.ts'
import { readLines } from './lines.ts'

const page = z.object({
  data: z.array(
    z.object({
      model: z.string(),
      hidden: z.boolean().optional(),
      isDefault: z.boolean().optional(),
      defaultReasoningEffort: z.string().optional(),
      supportedReasoningEfforts: z.array(z.object({ reasoningEffort: z.string() })).optional(),
    }),
  ),
  nextCursor: z.string().nullish(),
})
// Short-lived discovery client. It never starts a thread or a model turn.
export function listModels(cwd: string, binary: string) {
  return new Promise<ModelChoice[]>((resolve, reject) => {
    const child = spawn(binary, ['app-server', '--listen', 'stdio://'], {
      env: codexEnvironment(cwd),
      cwd,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const items: ModelChoice[] = []
    let done = false
    // Cold initialization can take as long as starting a work session.
    const timeout = () => finish('Model discovery timed out.')
    let timer = setTimeout(timeout, 90000)
    function finish(reason?: string) {
      if (done) return
      done = true
      clearTimeout(timer)
      child.stdin.end()
      child.kill()
      if (reason) reject(Error(reason))
      else resolve(items)
    }
    const fail = () => finish('Codex could not list models. Check the CLI connection.')
    child.on('error', fail)
    child.stdin.on('error', fail)
    child.on('close', fail)
    function send(method: string, id?: number, params?: unknown) {
      child.stdin.write(JSON.stringify({ method, id, params }) + '\n')
    }
    let request = 1
    const ask = (cursor?: string) =>
      send('model/list', ++request, { limit: 100, includeHidden: false, cursor })
    readLines(
      child.stdout,
      4 * 1024 * 1024,
      (line) => {
        if (done) return
        try {
          const event = JSON.parse(line)
          if (event.id !== request || event.method) return
          if (event.error) return fail()
          if (request === 1) {
            clearTimeout(timer)
            timer = setTimeout(timeout, 30000)
            send('initialized')
            ask()
            return
          }
          const result = page.parse(event.result)
          for (const m of result.data) {
            if (m.hidden || !modelId.safeParse(m.model).success) continue
            const efforts = (m.supportedReasoningEfforts || []).flatMap((e) => {
              const r = reasoning.safeParse(e.reasoningEffort)
              return r.success ? [r.data] : []
            })
            items.push({
              id: m.model,
              default: !!m.isDefault,
              efforts,
              recommended: reasoning.safeParse(m.defaultReasoningEffort).data,
            })
          }
          if (result.nextCursor && request < 10) ask(result.nextCursor)
          else finish()
        } catch {
          fail()
        }
      },
      fail,
    )
    send('initialize', 1, {
      clientInfo: { name: 'software_factory', title: 'Factory', version: '1.0.0' },
    })
  })
}

export function modelCatalog(cwd: string, binary: string) {
  type Catalog =
    | { phase: 'empty' }
    | { phase: 'loading'; pending: Promise<ModelChoice[]> }
    | { phase: 'ready'; models: ModelChoice[]; until: number }
  let latest: ModelChoice[] = []
  let state: Catalog = { phase: 'empty' }
  function read() {
    if (state.phase === 'loading') return state.pending
    if (state.phase === 'ready' && Date.now() < state.until) return Promise.resolve(state.models)
    const pending = listModels(cwd, binary).then(
      (models) => {
        if (state.phase !== 'loading' || state.pending !== pending)
          throw Error('Codex profile changed. Refresh models.')
        latest = models
        state = { phase: 'ready', models, until: Date.now() + 60000 }
        return models
      },
      (err) => {
        if (state.phase === 'loading' && state.pending === pending) state = { phase: 'empty' }
        throw err
      },
    )
    state = { phase: 'loading', pending }
    return pending
  }
  return Object.assign(read, {
    latest: () => latest,
    invalidate() {
      latest = []
      state = { phase: 'empty' }
    },
  })
}
