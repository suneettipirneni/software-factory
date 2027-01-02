import { defaultComponents } from 'streamdown'
import { MessageResponse } from '@/components/ai-elements/message'
import { Profile, useMentionRoster } from './Profile'
import { mentionRanges } from '../../shared/teammateMentions'
import { Children, type ReactNode, createContext, useContext, type ComponentProps } from 'react'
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
const Quoted = createContext(false)
const groups = ['everyone', 'here', 'channel'].map((name) => ({ id: '', name }))

function MentionText({ text }: { text: string }) {
  const people = useMentionRoster()
  const quoted = useContext(Quoted)
  if (quoted) return text
  const pieces: ReactNode[] = []
  let offset = 0
  for (const { person, start, end } of mentionRanges(text, [...people, ...groups])) {
    const name = text.slice(start, end)
    pieces.push(
      text.slice(offset, start),
      person.id ? (
        <Profile key={start} id={person.id} mention={name}>
          <span>{name}</span>
        </Profile>
      ) : (
        <span key={start} className="team-mention">
          {name}
        </span>
      ),
    )
    offset = end
  }
  return pieces.length ? [...pieces, text.slice(offset)] : text
}

function prose(children: ReactNode) {
  return Children.map(children, (child) =>
    typeof child === 'string' && child.includes('@') ? <MentionText text={child} /> : child,
  )
}

// Only decorate prose. Never introduce a second action inside Markdown links,
// buttons, code samples or quoted messages.
const components: NonNullable<WorkMessageProps['components']> = {
  img: () => null,
  a: (props) => (
    <Quoted.Provider value={true}>
      <WorkAnchor {...props} />
    </Quoted.Provider>
  ),
  p: (props) => <defaultComponents.p {...props}>{prose(props.children)}</defaultComponents.p>,
  li: (props) => <defaultComponents.li {...props}>{prose(props.children)}</defaultComponents.li>,
  strong: (props) => (
    <defaultComponents.strong {...props}>{prose(props.children)}</defaultComponents.strong>
  ),
  em: ({ node, children, ...props }) => <em {...props}>{prose(children)}</em>,
  blockquote: (props) => (
    <Quoted.Provider value={true}>
      <defaultComponents.blockquote {...props} />
    </Quoted.Provider>
  ),
}

export default function RichMessage({ references, ...props }: WorkMessageProps) {
  return (
    <References.Provider value={references?.links ?? []}>
      <MessageResponse {...props} components={components}>
        {references?.display ?? props.children}
      </MessageResponse>
    </References.Provider>
  )
}
