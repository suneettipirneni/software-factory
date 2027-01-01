import type { useCodexProfile } from './useCodexProfile'
import { CodexProfile, profileLabels } from './CodexProfile'
import { ComputerAccess } from './ComputerAccess'
import { FactoryUpdate } from './FactoryUpdate'
import { AppWindow, Boxes, Copy, Layers, Monitor, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, Choice } from '../ui'
import type { Skin } from '../floor/world'
import type { ConnectionCheck } from '../tasks/codex'
import type { Task } from '../tasks/types'
import { DeskControls, RunnerStatus, type useLayout } from './DeskControls'
import { RunnerNotice } from './RunnerNotice'
import './settings.css'

type Props = {
  profile: ReturnType<typeof useCodexProfile>
  desk: ReturnType<typeof useLayout>
  runner: ConnectionCheck
  available: boolean
  tasks: Task[]
  skin: Skin
  changeSkin: (skin: Skin) => void
  moving: boolean
  setMoving: (on: boolean) => void
  samples: (on: boolean) => void
  close: () => void
}
function Preference({
  title,
  detail,
  value,
  change,
}: {
  title: string
  detail: string
  value: boolean
  change: (on: boolean) => void
}) {
  return (
    <label className="preference">
      <span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
      <Switch aria-label={title} checked={value} onCheckedChange={change} />
    </label>
  )
}

export function Settings({
  profile,
  desk,
  runner,
  available,
  tasks,
  skin,
  changeSkin,
  moving,
  setMoving,
  samples,
  close,
}: Props) {
  const info = runner.info
  const computer = window.factoryComputer
  const { layout, save } = desk
  const demo = tasks.filter((t) => t.source === 'Demo').length
  async function copy() {
    if (!info) return
    try {
      await navigator.clipboard.writeText(info.cwd)
      toast.success('Workspace path copied')
    } catch {
      toast.error('Select the workspace path to copy it manually.')
    }
  }
  return (
    <Dialog title="Settings" wide close={close}>
      <div className="settings-body">
        <Tabs defaultValue="floor" key={computer && info?.checkoutId ? 'desktop' : 'browser'}>
          <TabsList className="w-full" aria-label="Settings categories">
            <TabsTrigger value="floor">
              <Boxes />
              Factory
            </TabsTrigger>
            <TabsTrigger value="layout">
              <SlidersHorizontal />
              Layout
            </TabsTrigger>
            <TabsTrigger value="samples">
              <Layers />
              Samples
            </TabsTrigger>
            {computer && info?.checkoutId && (
              <TabsTrigger value="computer">
                <AppWindow />
                Computer use
              </TabsTrigger>
            )}
          </TabsList>
          <TabsContent value="floor">
            <div className="preference">
              <span>
                <strong>3D environment</strong>
                <small>Switch scenes without leaving your workspace.</small>
              </span>
              <Choice
                label="3D environment"
                options={['Factory', 'Kitchen', 'Studio', 'Office']}
                value={skin}
                onChange={(v) => changeSkin(v as Skin)}
              />
            </div>
            <Preference
              title="Animate factory floor"
              detail="Pause scene motion while keeping live session updates."
              value={moving}
              change={setMoving}
            />
          </TabsContent>
          <TabsContent value="layout">
            <Preference
              title="Compact editor layout"
              detail="Fit more rows in lists and panels."
              value={layout.compact}
              change={(compact) => save({ ...layout, compact })}
            />
            <Preference
              title="Show agent desk"
              detail="Keep the agent roster below the factory floor."
              value={layout.crew}
              change={(crew) => save({ ...layout, crew })}
            />
            <div className="preference">
              <span>
                <strong>Sidebar widgets</strong>
                <small>
                  {layout.order.length - layout.hidden.length} of {layout.order.length} visible
                </small>
              </span>
              <DeskControls {...desk} />
            </div>
          </TabsContent>
          <TabsContent value="samples">
            <Preference
              title="Sample sessions"
              detail={
                demo
                  ? 'Turning this off removes ' +
                    demo +
                    ' editable demo sessions. Your Codex work stays in place.'
                  : 'Explore the factory with simulated work. No Codex jobs will start.'
              }
              value={demo > 0}
              change={samples}
            />
          </TabsContent>
          {computer && info?.checkoutId && (
            <TabsContent value="computer">
              <ComputerAccess
                key={info.checkoutId}
                bridge={computer}
                checkoutId={info.checkoutId}
                project={info.project}
              />
            </TabsContent>
          )}
        </Tabs>
        <details className="settings-diagnostics">
          <summary>
            <span>Runner &amp; diagnostics</span>{' '}
            <span>
              {info && !runner.error && profile.state.phase !== 'signed-in'
                ? 'Codex · ' + profileLabels[profile.state.phase]
                : available
                  ? 'Codex online'
                  : 'Offline'}
            </span>
          </summary>
          <RunnerStatus tasks={tasks} online={available} />
          <RunnerNotice runner={runner} />
          <div className="settings-runtime">
            <Monitor size={15} />
            <div className="min-w-0 flex-1">
              <strong>{info?.version || 'Local runner'}</strong>
              <code title={info?.cwd}>
                {info?.cwd || 'Run pnpm run factory to connect the local Codex CLI.'}
              </code>
            </div>
            {info && (
              <Button
                variant="ghost"
                size="icon-sm"
                title="Copy workspace path"
                aria-label="Copy workspace path"
                onClick={copy}
              >
                <Copy />
              </Button>
            )}
            {info && !runner.error && info.runnerStatus?.phase !== 'unavailable' && (
              <Button
                variant="ghost"
                size="icon-sm"
                title="Recheck Codex"
                aria-label="Recheck Codex"
                disabled={runner.pending}
                onClick={runner.retry}
              >
                <RefreshCw className={runner.pending ? 'motion-safe:animate-spin' : ''} />
              </Button>
            )}
          </div>
          {info && !runner.error && <CodexProfile key={info.cwd} {...profile} />}
          <FactoryUpdate />
        </details>
      </div>
    </Dialog>
  )
}
