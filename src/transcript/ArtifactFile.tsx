import { useState, useEffect } from 'react'
import { File, ImageIcon, LoaderCircle, Film } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTrigger } from '@/components/ui/dialog'
import { Lightbox } from '@/components/ui/lightbox'
import type { Artifact } from '../../shared/artifacts'
import { request } from '../workspace/storage'
import type { Task } from '../tasks/types'

type Preview =
  | { phase: 'loading' }
  | { phase: 'failed' }
  | { phase: 'ready'; url: string; kind: 'image' | 'video' | 'file' | 'text'; text?: string }
const media: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
}
export type VideoAction = (
  file: Artifact,
  close: () => void,
  pause: () => number,
) => React.ReactNode
type Item = { file: Artifact; source: Task }
function PreviewFile({
  items,
  index,
  move,
  startAt,
  close,
  videoAction,
}: {
  items: Item[]
  index: number
  videoAction?: VideoAction
  close: () => void
  startAt?: number
  move: (index: number) => void
}) {
  const { file, source: task } = items[index]
  const { repo, id: source } = task
  const [state, set] = useState<Preview>({ phase: 'loading' })
  const [retry, attempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    async function read() {
      try {
        const { meta, base64 } = await request<{ meta: Artifact; base64: string }>(
          'artifacts',
          { repo, source, job: file.job, artifact: file.id },
          controller.signal,
        )
        if (controller.signal.aborted) return
        if (
          meta.job !== file.job ||
          meta.id !== file.id ||
          meta.name !== file.name ||
          meta.bytes !== file.bytes ||
          meta.caption !== file.caption
        )
          throw Error()
        const binary = atob(base64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        if (bytes.length !== file.bytes) throw Error()
        const ext = file.name.split('.').at(-1)!.toLowerCase()
        const mime = Object.hasOwn(media, ext) ? media[ext] : 'application/octet-stream'
        url = URL.createObjectURL(new Blob([bytes], { type: mime }))
        const kind = mime.startsWith('image/')
          ? 'image'
          : mime.startsWith('video/')
            ? 'video'
            : file.bytes <= 262144 && /^(txt|md|json|csv|diff|patch)$/.test(ext)
              ? 'text'
              : 'file'
        set({
          phase: 'ready',
          url,
          kind,
          text: kind === 'text' ? new TextDecoder().decode(bytes) : undefined,
        })
      } catch {
        if (!controller.signal.aborted) set({ phase: 'failed' })
      }
    }
    void read()
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [file.id, file.job, file.name, file.caption, file.bytes, source, repo, retry])
  return (
    <Lightbox
      startAt={startAt}
      afterPlayback={(pause) => videoAction?.(file, close, pause)}
      title={file.name}
      caption={file.caption}
      media={state.phase === 'ready' ? state : undefined}
      gallery={items.length > 1 ? { index, count: items.length, move } : undefined}
      download={{ name: file.name, label: 'Download · ' + file.bytes.toLocaleString() + ' bytes' }}
    >
      {state.phase === 'loading' ? (
        <div role="status">
          <LoaderCircle className="size-4 animate-spin" />
          Loading artifact…
        </div>
      ) : state.phase === 'failed' ? (
        <div role="alert">
          This artifact is unavailable.
          <Button
            variant="outline"
            onClick={() => {
              set({ phase: 'loading' })
              attempt(retry + 1)
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}
    </Lightbox>
  )
}
export function ArtifactFile({
  file,
  task,
  context,
  startAt,
  videoAction,
  items,
}: {
  file: Artifact
  task: Task
  videoAction?: VideoAction
  context?: string
  startAt?: number
  items?: Item[]
}) {
  const [gallery, show] = useState<{ items: Item[]; index: number }>()
  function toggle(open: boolean) {
    if (!open) return show(undefined)
    const group =
      items?.filter(
        (i) =>
          i.source.repo === task.repo && i.source.job === i.file.job && i.source.source === 'Codex',
      ) ?? []
    const index = group.findIndex((i) => i.file.id === file.id && i.file.job === file.job)
    show(index < 0 ? { items: [{ file, source: task }], index: 0 } : { items: group, index })
  }
  const Icon = /\.(png|jpe?g|gif|webp)$/i.test(file.name)
    ? ImageIcon
    : /\.(webm|mp4)$/i.test(file.name)
      ? Film
      : File
  return (
    <Dialog open={!!gallery} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          disabled={task.source !== 'Codex'}
          className="h-auto w-full min-w-0 justify-start gap-3 px-3 py-2 text-left"
        >
          <Icon className="text-primary" />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate">{file.name}</span>
            <span className="truncate text-xs font-normal text-muted-foreground">
              {file.caption}
            </span>
          </span>
          {context && (
            <span
              className={
                startAt === undefined
                  ? 'max-w-[35%] truncate text-xs text-muted-foreground'
                  : 'shrink-0 rounded bg-primary/10 px-1.5 py-1 font-mono text-xs text-primary'
              }
            >
              {context}
            </span>
          )}
        </Button>
      </DialogTrigger>
      {gallery && (
        <PreviewFile
          key={gallery.index}
          startAt={startAt}
          videoAction={videoAction}
          {...gallery}
          close={() => show((active) => (active === gallery ? undefined : active))}
          move={(index) => show({ ...gallery, index })}
        />
      )}
    </Dialog>
  )
}
