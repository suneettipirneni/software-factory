import { useRef, useState, createContext, useContext, type ComponentProps } from 'react'
import {
  Bold,
  Code,
  Heading2,
  Italic,
  Link2,
  List,
  ListChecks,
  Quote,
  Strikethrough,
  Table2,
} from 'lucide-react'
import { Streamdown } from 'streamdown'
import { Textarea } from '@/components/ui/textarea'
import './ticket-markdown.css'

const supported = [
  'p',
  'a',
  'br',
  'hr',
  'strong',
  'em',
  'del',
  'pre',
  'code',
  'ul',
  'ol',
  'li',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'input',
  'table',
  'thead',
  'tbody',
  'th',
  'tr',
  'td',
  'img',
  'sup',
  'sub',
  'div',
  'span',
]
function external(href?: string) {
  return href && /^(https?:\/\/|mailto:)/i.test(href) ? href : undefined
}

// GFM synthesizes the checkbox without a source position. Copy the parent
// list marker's offset so toggling edits one character in the original text.
type Node = {
  tagName?: string
  position?: { start: { offset?: number } }
  properties?: Record<string, unknown>
  children?: Node[]
}
function taskPositions() {
  function visit(node: Node, parentOffset?: number) {
    const offset = node.tagName === 'li' ? node.position?.start.offset : parentOffset
    if (node.tagName === 'input' && node.properties && offset !== undefined)
      node.properties['data-start'] = offset
    node.children?.forEach((child) => visit(child, offset))
  }
  return (node: Node) => visit(node)
}

function taskOffset(text: string, position?: number) {
  if (position === undefined) return
  const marker = text.slice(position).match(/^(?:[-*+]|\d+[.)])[ \t]+\[[xX ]\]/)
  if (marker) return position + marker[0].length - 2
}

type Body = { text: string; change?: (value: string) => void }
const EditorContext = createContext<Body>({ text: '' })
const renderers: ComponentProps<typeof Streamdown>['components'] = {
  h1: 'h2',
  h2: 'h3',
  h3: 'h4',
  h4: 'h5',
  h5: 'h6',
  h6: 'h6',
  p: 'p',
  ol: 'ol',
  ul: 'ul',
  li: 'li',
  blockquote: 'blockquote',
  code: 'code',
  pre: 'pre',
  strong: 'strong',
  hr: 'hr',
  td: 'td',
  th: 'th',
  tr: 'tr',
  thead: 'thead',
  tbody: 'tbody',
  table: ({ children }) => (
    <div className="ticket-table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  input: function TaskBox({ checked, node }) {
    const { change, text } = useContext(EditorContext)
    const start = node?.properties['data-start']
    const at = typeof start === 'number' ? taskOffset(text, start) : undefined
    return (
      <input
        type="checkbox"
        checked={!!checked}
        disabled={!change || at === undefined}
        onChange={(e) => {
          if (change && at !== undefined)
            change(text.slice(0, at) + (e.target.checked ? 'x' : ' ') + text.slice(at + 1))
        }}
        aria-label={checked ? 'Completed task' : 'Open task'}
      />
    )
  },
  a: ({ href, children }) =>
    external(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ src, alt }) =>
    typeof src === 'string' && external(src) ? (
      <a href={src} target="_blank" rel="noopener noreferrer">
        {alt || 'View image'}
      </a>
    ) : (
      <span>{alt}</span>
    ),
}
// Treat ticket text as untrusted. Never fetch remote images in a private
// workspace. Keep links explicit and leave previews free of raw HTML.
export function TicketMarkdown({ text, change }: Body) {
  return (
    <EditorContext.Provider value={{ text, change }}>
      <Streamdown
        mode="static"
        rehypePlugins={[taskPositions]}
        skipHtml
        allowedElements={supported}
        unwrapDisallowed
        parseIncompleteMarkdown={false}
        controls={false}
        className="ticket-markdown"
        components={renderers}
      >
        {text}
      </Streamdown>
    </EditorContext.Provider>
  )
}

const tools = [
  { icon: Heading2, title: 'Heading', line: '## ', example: 'Heading' },
  { icon: Bold, title: 'Bold', wrap: '**', key: 'b', example: 'bold text' },
  { icon: Italic, title: 'Italic', wrap: '_', key: 'i', example: 'italic text' },
  { icon: Strikethrough, title: 'Strikethrough', wrap: '~~', example: 'removed text' },
  { icon: Code, title: 'Code', wrap: '`', example: 'code' },
  { icon: Link2, title: 'Link', wrap: '[', end: '](https://)', key: 'k', example: 'link text' },
  { icon: Quote, title: 'Quote', line: '> ', example: 'Quote' },
  { icon: List, title: 'Bulleted list', line: '- ', example: 'Item' },
  { icon: ListChecks, title: 'Task list', line: '- [ ] ', example: 'Task' },
  {
    icon: Table2,
    title: 'Table',
    line: '',
    example: '| Check | Result |\n| --- | --- |\n| Example | Pending |',
  },
]
export function MarkdownEditor({
  value,
  change,
  label = 'Description',
  id,
  limit = 6000,
  preview = false,
  toolsVisible = true,
  compact = false,
  placeholder = 'Describe the work and how to verify it…',
}: {
  value: string
  change: (text: string) => void
  label?: string
  id?: string
  limit?: number
  preview?: boolean
  toolsVisible?: boolean
  compact?: boolean
  placeholder?: string
}) {
  const [selectedMode, set] = useState<'write' | 'preview'>(preview && value ? 'preview' : 'write')
  const mode = toolsVisible ? selectedMode : 'write'
  const ref = useRef<HTMLTextAreaElement>(null)
  const [warning, warn] = useState(false)
  function format(tool: (typeof tools)[number]) {
    const field = ref.current
    if (!field) return
    const a = field.selectionStart,
      b = field.selectionEnd
    const selected = value.slice(a, b)
    const code = tool.title === 'Code' && selected.includes('\n')
    const before = code ? '```\n' : (tool.wrap ?? tool.line ?? '')
    const after = code ? '\n```' : (tool.end ?? tool.wrap ?? '')
    const prefix = (!tool.wrap || code) && a > 0 && value[a - 1] !== '\n' ? '\n' : ''
    const content = selected || tool.example
    const body = tool.line ? content.split('\n').join('\n' + tool.line) : content
    const next = value.slice(0, a) + prefix + before + body + after + value.slice(b)
    if (next.length > limit) {
      warn(true)
      return
    }
    warn(false)
    change(next)
    const start = a + prefix.length + before.length
    requestAnimationFrame(() => {
      if (!field.isConnected || field.value !== next) return
      field.focus()
      if (tool.title === 'Link' && selected)
        field.setSelectionRange(start + body.length + 2, start + body.length + 10)
      else field.setSelectionRange(start, start + body.length)
    })
  }
  return (
    <div className="ticket-editor" data-compact={compact || undefined}>
      {toolsVisible && (
        <div className="ticket-tools">
          <div role="group" aria-label={id ? 'Markdown mode' : label + ' mode'}>
            <button type="button" aria-pressed={mode === 'write'} onClick={() => set('write')}>
              Write
            </button>
            <button type="button" aria-pressed={mode === 'preview'} onClick={() => set('preview')}>
              Preview
            </button>
          </div>
          {mode === 'write' && (
            <div role="group" aria-label={id ? 'Markdown formatting' : label + ' formatting'}>
              {tools.map((tool) => (
                <button
                  type="button"
                  key={tool.title}
                  aria-label={tool.title}
                  title={tool.title}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => format(tool)}
                >
                  <tool.icon size={15} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {mode === 'write' ? (
        <Textarea
          ref={ref}
          id={id}
          aria-label={label}
          maxLength={limit}
          value={value}
          onChange={(e) => {
            warn(false)
            change(e.target.value)
          }}
          placeholder={placeholder}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.altKey || !(e.ctrlKey || e.metaKey)) return
            const tool = tools.find((t) => t.key === e.key.toLowerCase())
            if (tool) {
              e.preventDefault()
              format(tool)
            }
          }}
        />
      ) : (
        <div
          className="ticket-preview"
          role="region"
          aria-label={id ? 'Markdown preview' : label + ' preview'}
          tabIndex={0}
        >
          {value.trim() ? (
            <TicketMarkdown text={value} change={change} />
          ) : (
            'Nothing to preview yet.'
          )}
        </div>
      )}
      {warning && <p role="alert">This would exceed {limit} characters.</p>}
    </div>
  )
}
