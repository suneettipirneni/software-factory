import { useState, useEffect } from 'react'
import { Download, File, ImageIcon, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
function PreviewFile({ file, repo, source }: { file: Artifact; repo: string; source: number }) {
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
    <DialogContent className="max-h-[86vh] overflow-auto sm:max-w-3xl">
      <DialogHeader className="min-w-0 pr-6 wrap-anywhere">
        <DialogTitle>{file.name}</DialogTitle>
        <DialogDescription>{file.caption}</DialogDescription>
      </DialogHeader>
      {state.phase === 'loading' ? (
        <div role="status">
          <LoaderCircle className="size-4 animate-spin" />
          Loading artifact…
        </div>
      ) : state.phase === 'failed' ? (
        <div role="alert">
          This artifact is unavailable.{' '}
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
      ) : (
        <>
          {state.kind === 'image' ? (
            <img
              className="mx-auto max-h-[55vh] rounded-md object-contain"
              src={state.url}
              onError={() => set({ ...state, kind: 'file' })}
              alt={file.caption}
            />
          ) : state.kind === 'video' ? (
            <video
              onError={() => set({ ...state, kind: 'file' })}
              controls
              className="max-h-[55vh] w-full"
              src={state.url}
            />
          ) : state.kind === 'text' ? (
            <pre className="max-h-[55vh] min-w-0 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap wrap-anywhere">
              {state.text}
            </pre>
          ) : (
            <p className="text-sm text-muted-foreground">
              Download this file to inspect it locally.
            </p>
          )}
          <Button asChild className="justify-self-end">
            <a href={state.url} download={file.name}>
              <Download />
              Download · {file.bytes.toLocaleString()} bytes
            </a>
          </Button>
        </>
      )}
    </DialogContent>
  )
}
export function ArtifactFile({
  file,
  task,
  context,
}: {
  file: Artifact
  task: Task
  context?: string
}) {
  const [open, toggle] = useState(false)
  const Icon = /\.(png|jpe?g|gif|webp)$/i.test(file.name) ? ImageIcon : File
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <Button
        variant="outline"
        disabled={task.source !== 'Codex'}
        className="h-auto w-full min-w-0 justify-start gap-3 px-3 py-2 text-left"
        onClick={() => toggle(true)}
      >
        <Icon className="text-primary" />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate">{file.name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{file.caption}</span>
        </span>
        {context && (
          <span className="max-w-[35%] truncate text-xs text-muted-foreground">{context}</span>
        )}
      </Button>
      {open && (
        <PreviewFile
          key={[task.repo, task.id, file.job, file.id].join('/')}
          file={file}
          repo={task.repo}
          source={task.id}
        />
      )}
    </Dialog>
  )
}
