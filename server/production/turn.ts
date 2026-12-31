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
export async function isolatedTurn(
  {
    cwd,
    binary,
    signal,
    browser,
    observe,
  }: {
    cwd: string
    binary: string
    signal: AbortSignal
    observe?: (line: string) => void
    browser?: ReturnType<import('../browser.ts').PreviewService['claim']>
  },
  directory: string,
  access: Access,
  model: string,
  prompt: string,
) {
  signal.throwIfAborted()
  const job = launch(directory, { access, model, prompt, effort: 'medium' }, binary, {
    ephemeral: true,
    browser,
    profileCwd: cwd,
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
  if (job.outcome !== 'completed') {
    const reason = JSON.parse(job.events.at(-1) ?? '{}').message
    // Keep raw CLI diagnostics and paths out of the production journal.
    const policy = 'Codex did not confirm the requested trial model and sandbox.'
    throw Error(
      reason === policy
        ? policy
        : 'The isolated Codex turn failed. Check the Factory login and model selection.',
    )
  }
  return job.events
}
