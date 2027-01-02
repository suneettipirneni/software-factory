import { defaultComponents } from 'streamdown'
import { MessageResponse } from '@/components/ai-elements/message'
import { createContext, useContext, type ComponentProps } from 'react'
import { Pressable } from '@/components/ui/button'
import type { WorkLink } from './workLinks'
import type { WorkMessageProps } from './WorkCards'

// MessageResponse memoizes Markdown by text. Read live destinations through
// context so a refresh cannot leave a link pointing at an old session.
const References = createContext<WorkLink[]>([])
function WorkAnchor(props: ComponentProps<typeof defaultComponents.a>) {
  const links = useContext(References)
  const item = links.find(
    (link) => props.href === '#factory-work-' + link.code && props.children === link.label,
  )
  if (!item) return <defaultComponents.a {...props} />
  return (
    <Pressable
      type="button"
      data-work-code={item.code}
      title={item.kind + ' · ' + item.title + ' · ' + item.status}
      className="team-work-code"
      onClick={item.open}
    >
      {props.children}
    </Pressable>
  )
}
const components = { img: () => null, a: WorkAnchor }

export default function RichMessage({ references, ...props }: WorkMessageProps) {
  return (
    <References.Provider value={references?.links ?? []}>
      <MessageResponse {...props} components={components}>
        {references?.display ?? props.children}
      </MessageResponse>
    </References.Provider>
  )
}
