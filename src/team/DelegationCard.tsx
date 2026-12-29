import { ArrowRight, ChevronRight, CornerUpLeft, MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Label } from '@/components/ui/label'
import type { Delegation } from '../../shared/delegation'
import { sessionCode } from '../../shared/sessionCode'
import type { ThreadExcerpt } from './delegate'
import './delegation.css'

type Context = {
  options: ThreadExcerpt[]
  attached: string[]
  attach: (ids: string[]) => void
}

function ThreadContext({ options, attached, attach }: Context) {
  return (
    <Collapsible className="delegation-options">
      <CollapsibleTrigger asChild>
        <Button type="button" size="xs" variant="ghost" className="delegation-toggle">
          <ChevronRight aria-hidden /> Thread context
          <span>
            {attached.length} of {options.length} added
          </span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p>Add excerpts to the prompt. Unchecked messages stay out.</p>
        <div className="delegation-list">
          {options.map((o) => {
            const checked = attached.includes(o.id)
            return (
              <Label key={o.id}>
                <Checkbox
                  checked={checked}
                  onCheckedChange={(on) =>
                    attach(on === true ? [...attached, o.id] : attached.filter((id) => id !== o.id))
                  }
                />
                <span>
                  <strong>
                    <bdi>{o.author}</bdi>
                    {o.clipped && ' · Excerpt'}
                  </strong>
                  <bdi>{o.body}</bdi>
                </span>
              </Label>
            )
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function DelegationCard({
  source,
  recipient,
  open,
  compose,
}: {
  source: Delegation
  recipient?: string
  open?: () => void
  compose?: Context
}) {
  return (
    <Card size="sm" className="delegation" role="group" aria-label="Team delegation">
      <div className="delegation-route">
        <MessagesSquare aria-hidden />
        <span> You </span>
        <ArrowRight aria-hidden />
        <strong>
          <bdi>{recipient || 'Choose agent'}</bdi>
        </strong>
        <bdi>#{source.channel}</bdi>
        {open && (
          <Button type="button" variant="link" size="xs" onClick={open}>
            <CornerUpLeft aria-hidden />
            Source message
          </Button>
        )}
      </div>
      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button className="delegation-toggle" size="xs" variant="ghost" type="button">
            <ChevronRight aria-hidden />
            <span>
              {source.author === 'You' ? (
                'Your message'
              ) : (
                <>
                  From <bdi>{source.author}</bdi>
                </>
              )}
              {source.task !== undefined && ' · ' + sessionCode(source.task)}
            </span>
            <bdi>{source.excerpt}</bdi>
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <blockquote tabIndex={0}>
            <bdi>{source.excerpt}</bdi>
          </blockquote>
          <p>Saved excerpt · {new Date(source.created).toLocaleString()}</p>
        </CollapsibleContent>
      </Collapsible>
      {!!compose?.options.length && <ThreadContext {...compose} />}
      {!compose && !open && (
        <p>Original message unavailable or changed. Showing the saved excerpt.</p>
      )}
    </Card>
  )
}
