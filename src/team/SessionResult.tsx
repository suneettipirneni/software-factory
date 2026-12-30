import { ChevronDown } from 'lucide-react'
import { MessageResponse } from '@/components/ai-elements/message'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

const components = { img: () => null }

// A long standalone answer replaces its preview when opened. A result
// accompanying a posted finding keeps the finding visible above it.
export function SessionResult({
  text,
  preview,
  searching,
}: {
  text: string
  preview?: string
  searching: boolean
}) {
  return (
    <Collapsible className="group/result" defaultOpen={searching}>
      {preview && (
        <p className="whitespace-pre-wrap wrap-anywhere group-data-[state=open]/result:hidden">
          {preview}
        </p>
      )}
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="mt-1 h-6 px-1.5 text-xs text-muted-foreground">
          <ChevronDown className="size-3 -rotate-90 transition-transform group-data-[state=open]/result:rotate-0 motion-reduce:transition-none" />
          {preview ? 'Full result' : 'Session result'}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="scroll-fade-y mt-1 max-h-72 overflow-y-auto border-l-2 border-border pl-3">
          <MessageResponse components={components} mode="static">
            {text}
          </MessageResponse>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
