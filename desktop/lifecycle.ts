export type Folder = { path: string; key: string }
export type Workspace = Folder & {
  show(): void
  hide(): void
  drain(): Promise<void>
  dispose(): void
}
type Dependencies = {
  choose(): Promise<Folder | undefined>
  confirm(): boolean
  prepare(folder: Folder): Promise<Workspace>
  report(error: unknown): void
  discard(error: unknown): boolean
  quit(): void
}
type Phase =
  | 'empty'
  | 'choosing'
  | 'opening'
  | 'switching'
  | 'active'
  | 'hidden'
  | 'installing'
  | 'closing'
  | 'quitting'
  | 'stopped'
type Exit = 'close' | 'quit'

// Opening owns the candidate until both documents are ready. Close and quit
// preempt that transaction. Quit also supersedes an in-flight window close.
export function desktopLifecycle(io: Dependencies) {
  let phase: Phase = 'empty'
  let current: Workspace | undefined
  let exit: Exit | undefined
  let pending: Promise<void> | undefined

  function activate() {
    if (pending) return pending
    if (phase === 'hidden' || phase === 'active') {
      current!.show()
      phase = 'active'
    } else if (phase === 'empty') return open()
  }

  async function switchTo(initial?: Folder) {
    const previous = phase
    let drained = false
    let candidate: Workspace | undefined
    phase = 'choosing'
    try {
      const folder = initial ?? (await io.choose())
      if (!folder || exit) return
      if (current && folder.path === current.path && folder.key === current.key) {
        current.show()
        phase = 'active'
        return
      }
      if (current && !io.confirm()) return
      phase = 'opening'
      candidate = await io.prepare(folder)
      if (exit) return
      if (current) {
        phase = 'switching'
        await current.drain()
        drained = true
        if (exit) return
      }
      const old = current
      candidate.show()
      current = candidate
      candidate = undefined
      phase = 'active'
      old?.dispose()
    } catch (error) {
      if (drained && previous === 'active' && !exit) current?.show()
      io.report(error)
    } finally {
      if (phase !== 'active') phase = previous
      candidate?.dispose()
    }
  }

  async function finish() {
    if (!current) exit = 'quit'
    if (!exit) return
    const previous = phase
    phase = exit === 'quit' ? 'quitting' : 'closing'
    if (current) {
      try {
        await current.drain()
      } catch (error) {
        if (exit === 'close' || !io.discard(error)) {
          if (exit === 'close') io.report(error)
          exit = undefined
          phase = previous
          return
        }
      }
    }
    if (exit === 'close') {
      current!.hide()
      phase = 'hidden'
      exit = undefined
    } else {
      phase = 'stopped'
      try {
        current?.dispose()
      } finally {
        current = undefined
        io.quit()
      }
    }
  }

  function run(start?: () => Promise<void>) {
    if (pending) return pending
    pending = Promise.resolve().then(async () => {
      try {
        if (start && !exit) await start()
        if (phase !== 'stopped') await finish()
      } catch (error) {
        io.report(error)
      } finally {
        pending = undefined
      }
    })
    return pending
  }
  function open(folder?: Folder) {
    if (phase === 'stopped') return Promise.resolve()
    return run(() => switchTo(folder))
  }
  function stop(intent: Exit) {
    if (phase === 'stopped') return Promise.resolve()
    if (exit !== 'quit') exit = intent
    if (phase === 'closing' && intent === 'quit') phase = 'quitting'
    return run()
  }
  async function install(commit: () => void) {
    if (pending || phase !== 'active' || !current)
      throw Error('Wait for the workspace to finish opening.')
    phase = 'installing'
    let failure: unknown = Error('Update canceled during shutdown.')
    await run(async () => {
      try {
        await current!.drain()
        if (exit) throw Error('Update canceled during shutdown.')
        commit()
      } catch (error) {
        phase = 'active'
        if (!exit) current?.show()
        failure = error
        return
      }
      failure = undefined
      phase = 'stopped'
      current!.dispose()
      current = undefined
      io.quit()
    })
    if (failure) throw failure
  }
  return { open, activate, stop, install, phase: () => phase }
}
