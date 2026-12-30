import { Plus, SquarePen, Target } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function NewWork({ session, goal }: { session: () => void; goal?: () => void }) {
  return (
    <>
      <Tooltip delayDuration={350}>
        <TooltipTrigger asChild>
          <Button
            className={goal ? 'new-session' : 'new'}
            variant={goal ? 'ghost' : 'default'}
            aria-label="New session"
            aria-keyshortcuts="Meta+n Control+n"
            onClick={session}
          >
            {goal ? <SquarePen /> : <Plus data-icon="inline-start" />}
            <span>New session</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          New session · Ask one agent to investigate or make a focused change
        </TooltipContent>
      </Tooltip>
      {goal && (
        <Tooltip delayDuration={350}>
          <TooltipTrigger asChild>
            <Button
              className="new new-goal"
              aria-label="New goal"
              aria-keyshortcuts="Meta+Shift+g Control+Shift+g"
              onClick={goal}
            >
              <Target />
              <span>New goal</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Give a team a result to build, test and review</TooltipContent>
        </Tooltip>
      )}
    </>
  )
}
