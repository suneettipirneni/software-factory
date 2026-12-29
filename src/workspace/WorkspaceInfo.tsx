import { WorkspaceStorage } from './WorkspaceStorage'
import { RunnerNotice } from './RunnerNotice'
import { WorkspaceBackups } from './WorkspaceBackups'
import type { ConnectionCheck } from '../tasks/codex'
import { taskRole } from '../tasks/identity.ts'
import { Braces, Copy, GitCompare, ArrowUpRight, FolderGit2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog } from '../ui'
import type { Task } from '../tasks/types'
import type { Connection } from '../tasks/codex'
import type { View } from './Navigation'
import { copy } from '../transcript/copy'
import { RunnerStatus } from './DeskControls'
import { Portrait } from './Crew'

export function WorkspaceInfo({
  connection,
  runner,
  tasks,
  navigate,
  close,
  show,
}: {
  connection?: Connection
  runner: ConnectionCheck
  tasks: Task[]
  navigate: (v: View) => void
  close: () => void
  show: (t: Task) => void
}) {
  const work = tasks.filter((t) => t.source !== 'Demo' && t.stage !== 'Done')
  const active = work.filter((t) => t.following && t.source === 'Codex')
  return (
    <Dialog title="Workspace" close={close}>
      <div className="workspace-info">
        <WorkspaceStorage />
        <RunnerStatus
          tasks={tasks}
          online={!!connection && connection.runnerStatus?.phase !== 'unavailable' && !runner.error}
        />
        <RunnerNotice runner={runner} />
        {connection ? (
          <>
            <div className="flex items-center gap-2">
              <FolderGit2 className="size-4 shrink-0" />
              <strong>{connection.project}</strong>
              <Button
                size="icon-xs"
                variant="ghost"
                title="Copy workspace path"
                onClick={() => copy(connection.cwd)}
              >
                <Copy />
              </Button>
            </div>
            <code className="break-all text-xs">{connection.cwd}</code>
            <p>
              {connection.version} · Project filters share this checkout. Switch folders with
              Projects & worktrees, or open another directory from the desktop File menu.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => navigate('Codebase')}>
                <Braces />
                Browse source
              </Button>
              <Button size="sm" variant="outline" onClick={() => navigate('Working tree')}>
                <GitCompare />
                Working tree
              </Button>
            </div>
          </>
        ) : (
          <p>Run pnpm dev or open a folder in Factory for desktop to connect Codex.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {(['Sessions', 'Needs review'] as const).map((v) => (
            <Button variant="outline" size="sm" key={v} onClick={() => navigate(v)}>
              {v} · {work.filter((t) => v === 'Sessions' || t.stage === 'Review').length}
              <ArrowUpRight />
            </Button>
          ))}
        </div>
        <WorkspaceBackups />
        <p>
          {active.length ? 'Running locally' : 'No live Codex sessions'} ·{' '}
          {work.filter((t) => t.stage === 'Queued').length} queued · Excludes samples
        </p>
        {active.map((t) => (
          <Button variant="ghost" key={t.id} onClick={() => show(t)}>
            <Portrait name={taskRole(t)} />
            <span className="truncate">{t.title}</span>
            <ArrowUpRight />
          </Button>
        ))}
      </div>
    </Dialog>
  )
}
