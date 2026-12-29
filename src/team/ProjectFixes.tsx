import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { request } from '../workspace/storage'
import { branchDiscussion } from '../../shared/branchDiscussion'
import type { RepairInboxRow } from '../../shared/repairInbox'
import type { Inbox } from './Inbox'
import { ProjectFixesView } from './ProjectFixesView'
import { fixList, canOpen, initialList, type FixNavigation } from './fixList'
import { openRepair } from './openRepair'

export default function ProjectFixes({
  inbox,
  close,
  openTeam,
}: {
  inbox: Inbox
  close: () => void
  openTeam: () => void
}) {
  const project = inbox.repo
  const [state, set] = useState(initialList)
  const [navigation, navigate] = useState<FixNavigation>({ phase: 'idle' })
  const opening = useRef<AbortController | null>(null)
  const list = useRef<ReturnType<typeof fixList> | null>(null)
  const search = useRef<HTMLDivElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const jumped = useRef(false)

  useEffect(() => {
    const monitor = fixList(
      project,
      (before, signal) => request('repairs', { action: 'inbox', project, before }, signal),
      set,
    )
    list.current = monitor
    void monitor.read('start')
    const poll = () => {
      if (!opening.current && document.visibilityState === 'visible') void monitor.read('poll')
    }
    const timer = setInterval(poll, 20000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
      monitor.close()
      list.current = null
      opening.current?.abort()
    }
  }, [project])

  function thread({ receipt, channel }: RepairInboxRow) {
    if (!channel || opening.current || state.phase !== 'ready') return
    const topic = inbox.rows.find((p) => p.id === receipt.root)?.branch
    const link = topic && branchDiscussion(project, topic, inbox.rows)
    if (
      link?.phase !== 'linked' ||
      link.root.id !== receipt.root ||
      link.root.channel !== channel ||
      topic?.head !== receipt.head
    ) {
      navigate({
        phase: 'failed',
        error:
          'The original discussion is missing from this window. Reload the workspace to check for updates.',
      })
      return
    }
    jumped.current = true
    inbox.visit({ channel, parent: receipt.root, focus: receipt.root, fix: { id: receipt.id } })
    openTeam()
  }
  async function open(row: RepairInboxRow) {
    if (!canOpen(row) || opening.current || state.phase !== 'ready') return
    const controller = new AbortController()
    opening.current = controller
    navigate({ phase: 'opening', id: row.receipt.id })
    try {
      await openRepair(
        row.receipt,
        () => !controller.signal.aborted,
        row.channel,
        controller.signal,
      )
    } catch {
      if (controller.signal.aborted) return
      opening.current = null
      navigate({
        phase: 'failed',
        error: 'Could not open this fix. Check saved changes and refresh the list before retrying.',
      })
    }
  }
  function dismiss() {
    opening.current?.abort()
    list.current?.close()
    close()
  }
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value) dismiss()
      }}
    >
      <DialogContent
        className="project-fixes"
        ref={search}
        onOpenAutoFocus={(event) => {
          origin.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null
          const input = search.current?.querySelector('input')
          if (input) {
            event.preventDefault()
            input.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (!jumped.current) origin.current?.focus()
        }}
      >
        <DialogTitle className="sr-only">Project fixes</DialogTitle>
        <DialogDescription className="sr-only">
          Review isolated fixes from this project's branch discussions. Approvals refer to saved
          snapshots.
        </DialogDescription>
        <ProjectFixesView
          rows={state.rows}
          phase={state.phase}
          more={!!state.next}
          refresh={() => {
            navigate({ phase: 'idle' })
            void list.current?.read('refresh')
          }}
          loadMore={() => void list.current?.read('more')}
          thread={thread}
          open={open}
          opening={navigation.phase === 'opening' ? navigation.id : undefined}
          error={navigation.phase === 'failed' ? navigation.error : undefined}
        />
      </DialogContent>
    </Dialog>
  )
}
