import { sessionCode } from '../../shared/sessionCode.ts'
import { WorkspacePage, WorkspaceToolbar } from '@/components/ui/workspace'
import { ReportVersions } from './ReportVersions'
import { useEffect, useReducer, useState } from 'react'
import { reportFlow, reportModes } from './reportFlow'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Download, FileUp, Plus, ListChecks } from 'lucide-react'
import { templates, downloadReport } from './reportTemplates'
import { toast } from 'sonner'
import { MessageResponse } from '@/components/ai-elements/message'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { PackageEditor } from './PackageEditor'
import { Status } from '../tasks/Status'
import { Tabs, TabsContent, TabsTrigger, TabsList } from '@/components/ui/tabs'
import { Dialog } from '../ui'
import { packages, type Report } from './packages'
import { stored, persist } from './storage'
import { Batch } from './LaunchQueue'
import { CombineDeliveries } from './CombineDeliveries'
import { reportTasks } from './deliverySummary'
import { type Library } from './library'
import type { useTasks } from '../tasks/useTasks'
import type { Task } from '../tasks/types'
import type { Connection } from '../tasks/codex'
import type { View } from './Navigation'
type Props = {
  repo: string
  store: ReturnType<typeof useTasks>
  connection?: Connection
  navigate: (page: View) => void
  library: Library
  show: (task: Task, tab?: string) => void
}
// Keep unfinished work in this window until the operator explicitly saves it.
const drafts = new Map<string, Report>()
export function Reports(props: Props) {
  const { repo, store, show } = props
  const [docs, setDocs] = useState(() => stored<Report[]>('reports', []))
  const empty = (): Report => ({ id: crypto.randomUUID(), title: '', body: '', repo })
  const [flow, send] = useReducer(reportFlow, repo, () => ({
    phase: 'open' as const,
    mode: 'Write' as const,
    draft: drafts.get(repo) || docs.find((r) => r.repo === repo) || empty(),
  }))
  const { draft, mode } = flow
  function set(draft: Report) {
    send({ type: 'edit', draft })
  }
  const saved = docs.find((r) => r.repo === repo && r.id === draft.id)
  const dirty =
    !!(draft.title || draft.body || saved) &&
    (draft.title !== saved?.title || draft.body !== saved?.body)
  useEffect(() => {
    if (dirty) drafts.set(repo, draft)
    else drafts.delete(repo)
  }, [repo, draft, dirty])
  function open(next: Report) {
    if (next.id === draft.id) return
    send({ type: 'open', next, dirty })
  }
  async function readFile(file: File) {
    const next = empty()
    const request = next.id
    send({ type: 'read', request })
    if (file.size > 300000) {
      send({ type: 'failed', request, message: 'Choose a file under 300 KB.' })
      return
    }
    try {
      next.title = file.name.replace(/\.\w+$/, '')
      next.body = await file.text()
      send({ type: 'imported', request, next, dirty })
    } catch {
      send({
        type: 'failed',
        request,
        message: 'Could not read the file. Choose Import Markdown to retry.',
      })
    }
  }
  const ready = draft.title.trim() && draft.body.trim()
  function save(action: 'packages' | 'saved' | 'switch' = 'saved') {
    if (!ready) return
    const history =
      saved && dirty
        ? [
            { title: saved.title, body: saved.body, at: saved.savedAt || Date.now() },
            ...(saved.history || []),
          ]
        : saved?.history
    const next = { ...draft, history, savedAt: Date.now() }
    send(action === 'switch' ? { type: 'switch' } : { type: action, draft: next })
    const list = [next, ...docs.filter((d) => d.repo !== repo || d.id !== draft.id)]
    setDocs(list)
    persist('reports', list)
  }
  const reportActions = (mode === 'Write' || mode === 'Preview') && (
    <>
      <WorkspaceToolbar>
        <p className="mr-auto text-muted-foreground">{repo}</p>
        {saved && (
          <ReportVersions
            report={saved}
            dirty={dirty}
            restore={(r) => {
              set(r)
            }}
          />
        )}
        <Button
          variant="ghost"
          size="icon"
          title="Export Markdown"
          disabled={!ready}
          onClick={() => downloadReport(draft)}
        >
          <Download />
        </Button>
        <Button
          variant="outline"
          disabled={!ready}
          onClick={() => {
            save()
            toast.success('Report saved')
          }}
        >
          Save report
        </Button>
        <Button
          disabled={!ready}
          onClick={() => {
            save('packages')
          }}
        >
          Create tasks from report
        </Button>
      </WorkspaceToolbar>
      <div className="report-deliveries">
        {reportTasks(draft, store.tasks).map((t) => (
          <Button variant="outline" key={t.id} onClick={() => show(t)}>
            <code>{sessionCode(t.id)}</code>
            <span className="truncate">{t.title}</span>
            <Status task={t} />
          </Button>
        ))}
      </div>
    </>
  )
  const panelClass =
    'min-w-0 flex-auto flex-col gap-[inherit] data-[state=active]:flex focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
  return (
    <WorkspacePage className="ops reports">
      <WorkspaceToolbar>
        <div className="library-context">
          <h2>Reports</h2>
          <p>Turn Markdown sections into reviewable work packages.</p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            open(empty())
          }}
        >
          <Plus />
          New report
        </Button>
        <Button variant="outline" asChild>
          <label>
            <FileUp />
            Import Markdown
            <input
              hidden
              type="file"
              accept=".md,.txt"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void readFile(file)
              }}
            />
          </label>
        </Button>
      </WorkspaceToolbar>
      {flow.phase === 'reading' && <p role="status">Reading Markdown…</p>}
      {flow.phase === 'read-error' && (
        <Alert>
          <AlertDescription>{flow.message}</AlertDescription>
        </Alert>
      )}
      <div className="doclist">
        {docs
          .filter((d) => d.repo === repo)
          .map((d) => (
            <Button
              variant={draft.id === d.id ? 'secondary' : 'ghost'}
              key={d.id}
              onClick={() => {
                open(d)
              }}
            >
              {d.title}
            </Button>
          ))}
      </div>
      {flow.phase === 'confirm' && (
        <Dialog decision title="Unsaved changes" close={() => send({ type: 'cancel' })}>
          <p>Save this report before switching? Both the title and body are required to save.</p>
          <Button variant="ghost" onClick={() => send({ type: 'cancel' })}>
            Keep editing
          </Button>
          <Button disabled={!ready} onClick={() => save('switch')}>
            Save and continue
          </Button>
          <Button variant="outline" onClick={() => send({ type: 'switch' })}>
            Discard changes
          </Button>
        </Dialog>
      )}
      <Tabs
        value={mode}
        onValueChange={(mode) => send({ type: 'tab', mode })}
        className="min-w-0 gap-[inherit] has-[.combine-deliveries]:flex-auto"
      >
        <TabsList aria-label="Report view">
          {reportModes.map((v) => (
            <TabsTrigger key={v} value={v}>
              {v}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="Write" className={panelClass}>
          {!draft.title && !draft.body && (
            <div className="report-templates">
              {templates.map(({ title, body, Icon }) => (
                <Button
                  key={title}
                  variant="outline"
                  onClick={() => set({ ...draft, title, body })}
                >
                  <Icon />
                  <span>
                    {title}
                    <small>3 work packages</small>
                  </span>
                  <Plus />
                </Button>
              ))}
            </div>
          )}
          <div className="report-editor">
            <Input
              aria-label="Report title"
              placeholder="Report title"
              value={draft.title}
              onChange={(e) => set({ ...draft, title: e.target.value })}
            />
            <Textarea
              aria-label="Report body"
              placeholder="Write a design in Markdown. Start each work package with ##."
              value={draft.body}
              onChange={(e) => set({ ...draft, body: e.target.value })}
            />
            <footer>
              <span>{dirty ? 'Unsaved changes' : saved ? 'Saved' : 'Markdown'}</span>
              <span>{draft.body.match(/\S+/g)?.length || 0} words</span>
              <ListChecks />
              {draft.body.trim() ? packages(draft).length : 0} packages
            </footer>
          </div>
          {reportActions}
        </TabsContent>
        <TabsContent value="Preview" className={panelClass}>
          <article>
            <h2>{draft.title}</h2>
            <MessageResponse mode="static" components={{ img: () => null }}>
              {draft.body}
            </MessageResponse>
          </article>
          {reportActions}
        </TabsContent>
        <TabsContent value="Queue" className={panelClass}>
          <Batch {...props} />
        </TabsContent>
        <TabsContent value="Combine" className={panelClass + ' @max-[666px]:data-[state=active]:block'}>
          <CombineDeliveries key={draft.id} report={draft} tasks={store.tasks} show={show} />
        </TabsContent>
      </Tabs>
      {flow.phase === 'packages' && (
        <PackageEditor
          report={draft}
          agents={props.library.list('Agents')}
          store={store}
          close={() => send({ type: 'cancel' })}
          queued={() => send({ type: 'queued' })}
        />
      )}
    </WorkspacePage>
  )
}
