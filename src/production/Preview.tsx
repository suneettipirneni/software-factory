import { frameSource } from '../../shared/production/preview'
import { useState } from 'react'
import { AppWindow, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

export function Preview({ html }: { html: string }) {
  const [version, restart] = useState(0)
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <AppWindow />
          Preview app
        </Button>
      </DialogTrigger>
      <DialogContent className="grid-rows-[auto_minmax(0,1fr)] h-[min(88dvh,900px)] sm:max-w-[min(94vw,1120px)]">
        <DialogHeader className="pr-8">
          <div className="flex flex-wrap items-center gap-3">
            <DialogTitle>App preview</DialogTitle>
            <Button type="button" size="xs" variant="ghost" onClick={() => restart((v) => v + 1)}>
              <RotateCcw />
              Restart
            </Button>
          </div>
          <DialogDescription>
            Only index.html runs here. External files, network requests, navigation and persistent
            storage are restricted. Use sample data. Closing the preview clears your changes.
          </DialogDescription>
        </DialogHeader>
        <iframe
          key={version}
          className="h-full w-full rounded-md border bg-white"
          title="Isolated app preview"
          sandbox="allow-scripts allow-forms"
          referrerPolicy="no-referrer"
          srcDoc={frameSource(html)}
        />
      </DialogContent>
    </Dialog>
  )
}
