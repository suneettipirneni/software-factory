import { useState, type ReactNode } from 'react'
import { AppWindow, RotateCcw, Monitor, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
  DialogHeader,
} from '@/components/ui/dialog'

export type PreviewActions = {
  decision?: ReactNode
  title?: string
  onPreview?: (open: boolean) => void
}

type Props = PreviewActions & {
  backend?: boolean
  children: (version: number) => ReactNode
}

// The device switch only resizes the same sandbox. Feedback and the reviewed
// version stay together even while the checked-out app is being exercised.
export function ReviewPreview({ backend, title, decision, children, onPreview }: Props) {
  const [session, setSession] = useState({ open: false, version: 0, phone: false })
  return (
    <Dialog
      open={session.open}
      onOpenChange={(open) => {
        setSession((s) => ({ ...s, open }))
        onPreview?.(open)
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="w-fit">
          <AppWindow />
          {backend ? 'Try app' : 'Preview app'}
        </Button>
      </DialogTrigger>
      <DialogContent className="grid h-[calc(100dvh-32px)] max-sm:h-[calc(100dvh-12px)] min-w-0 p-0! max-sm:max-w-[calc(100%-12px)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden sm:max-w-[calc(100vw-32px)]">
        <DialogHeader className="min-w-0 gap-1 border-b px-4 py-3 text-left">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 pr-8">
            <DialogTitle
              title={title}
              className="min-w-0 flex-1 truncate text-base! leading-6 font-medium max-sm:basis-full"
            >
              {title || 'App preview'}
            </DialogTitle>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="icon-sm"
                variant={!session.phone ? 'secondary' : 'ghost'}
                aria-pressed={!session.phone}
                aria-label="Fit to window"
                title="Fit to window"
                onClick={() => setSession((s) => ({ ...s, phone: false }))}
              >
                <Monitor />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant={session.phone ? 'secondary' : 'ghost'}
                aria-pressed={session.phone}
                aria-label="Phone width"
                title="Phone width"
                onClick={() => setSession((s) => ({ ...s, phone: true }))}
              >
                <Smartphone />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setSession((s) => ({ ...s, version: s.version + 1 }))}
              >
                <RotateCcw />
                Restart
              </Button>
            </div>
          </div>
          <DialogDescription className="text-left text-xs">
            {backend
              ? 'Try the app with sample data for five minutes. Closing or restarting clears the test database.'
              : 'Use sample data. This offline preview resets when you close or restart it.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] bg-muted/40">
          <div
            className={
              'mx-auto grid min-h-0 w-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] ' +
              (session.phone ? 'max-w-[390px]' : '')
            }
          >
            {session.open && children(session.version)}
          </div>
        </div>
        {decision && (
          <div className="max-h-[42dvh] min-w-0 overflow-auto border-t px-4 py-3 text-[13px]">
            {decision}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
