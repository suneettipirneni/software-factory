import { workerRuntime, type Assignment } from '../../shared/production/agentRuntime.ts'
import { disposeTrialFolder } from './dispose.ts'
import { runnerMessage } from '../../shared/production/runnerGuidance.ts'
import { mkdtemp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, type Access } from '../harness.ts'

// Accept a single JSON response with or without a Markdown code fence.
// Never extract a fragment from a conflicting or ambiguous response.
export function decisionJSON(message: string): unknown {
  const fenced = /^\s*\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}\s*$/i.exec(message)
  try {
    return JSON.parse(fenced?.[1] ?? message)
  } catch {
    return undefined
  }
}

// Each role uses a new ephemeral session. The source checkout identifies
// the Factory login only. Codex runs in the isolated directory.
type Worker = Assignment & {
  cwd: string
  binary: string
  signal: AbortSignal
  observe?: (line: string) => void
  channelOnly?: boolean
  // Opt in per role. Never inherit the execution-wide channels reader via ...run.
  publicChannels?: import('../codex/channelDirectory.ts').ReadChannels
  issueNotice?: (command: string) => import('./issueReader.ts').IssueNotice
  issueChat?: NonNullable<ReturnType<typeof import('./activity.ts').workConversation>>['chat']
  teamSpace?: import('./teamSpace.ts').TeamSpace
  outputSchema?: object
  candidateBrowser?: ReturnType<typeof import('./candidateBrowser.ts').candidateBrowser>
  browser?: ReturnType<import('../browser.ts').PreviewService['claim']>
}
export async function isolatedTurn(
  worker: Worker,
  directory: string,
  access: Access,
  model: string,
  prompt: string,
) {
  worker.signal.throwIfAborted()
  if (access === 'read-only') return execute()
  // Git-aware tests need temporary repos outside the checkout. Grant exactly
  // one private scratch root per turn, plus the scoped team directory for paired builders.
  const scratch = await mkdtemp(join(await realpath(tmpdir()), 'factory-scratch-'))
  try {
    return await execute(scratch)
  } finally {
    await disposeTrialFolder(scratch)
  }

  async function execute(trialScratch?: string) {
    const { cwd, binary, signal, browser, observe } = worker
    signal.throwIfAborted()
    const job = launch(directory, { access, prompt, ...workerRuntime(model, worker) }, binary, {
      ephemeral: true,
      browser,
      channelOnly: worker.channelOnly,
      channels: worker.publicChannels,
      issueChat: worker.issueChat,
      issueNotice: worker.issueNotice,
      outputSchema: worker.outputSchema,
      candidateBrowser: worker.candidateBrowser,
      profileCwd: cwd,
      trialScratch,
      teamSpace: trialScratch && worker.issueChat ? worker.teamSpace : undefined,
      record: observe
        ? (_, line) => {
            if (signal.aborted) return
            // Display-only activity must never interrupt a worker or replace
            // verification of the original event stream.
            try {
              observe(line)
            } catch {
              return
            }
          }
        : undefined,
    })
    const stop = () => job.stop()
    signal.addEventListener('abort', stop, { once: true })
    try {
      await new Promise<void>((resolve) => {
        function update() {
          if (!job.done) return
          job.updates.off('update', update)
          resolve()
        }
        job.updates.on('update', update)
        update()
      })
    } finally {
      signal.removeEventListener('abort', stop)
    }
    signal.throwIfAborted()
    if (job.outcome !== 'completed') throw Error(runnerMessage(job.runnerCause ?? 'unknown', model))
    return job.events
  }
}
