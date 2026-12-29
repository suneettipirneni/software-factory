import { useEffect, useRef, useState } from 'react'
import { Check, Copy, GitCommitHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Toggle } from '@/components/ui/toggle'
import type { BranchComparison } from '../../shared/branchReview'
import { branchContext } from '../../shared/branchTopic'
import { copy } from '../transcript/copy'
import './branchNavigator.css'

type Props = {
  data: BranchComparison
  active: string
  reviewed: string[]
  open: (id: string) => void
  selected: string[]
  select: (ids: string[]) => void
}

const limit = 20
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

function selectionAfter(ids: string[], id: string, checked: boolean) {
  if (ids.includes(id) === checked) return ids
  if (!checked) return ids.filter((item) => item !== id)
  return ids.length < limit ? [...ids, id] : ids
}

function gitLabel(value: string) {
  return /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(value) ? branchContext(value) : value
}

export function BranchNavigator(props: Props) {
  // Filters and scroll position belong to one pinned comparison.
  const { branch, head, base, tip, ancestor } = props.data
  return <Navigator key={JSON.stringify([branch, head, base, tip, ancestor])} {...props} />
}

function Navigator({ data, active, reviewed, open, selected, select }: Props) {
  const [query, setQuery] = useState('')
  const [unreviewed, setUnreviewed] = useState(false)
  const [tab, setTab] = useState('files')
  const list = useRef<HTMLUListElement>(null)
  const done = new Set(reviewed)
  const chosen = new Set(selected)
  const term = query.trim().toLowerCase()
  const files = data.files.filter(
    (file) => (!unreviewed || !done.has(file.id)) && file.path.toLowerCase().includes(term),
  )
  const hidden = chosen.size - files.filter((file) => chosen.has(file.id)).length
  const count = data.files.filter((file) => done.has(file.id)).length
  const total = data.files.length + data.omitted
  const full = chosen.size >= limit

  useEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [term, unreviewed])

  useEffect(() => {
    const scroll = list.current
    const row = scroll?.querySelector<HTMLElement>('[data-current]')
    if (!scroll || !row) return
    // Keep keyboard and next-file navigation local to this pane.
    if (row.offsetTop < scroll.scrollTop) scroll.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > scroll.scrollTop + scroll.clientHeight)
      scroll.scrollTop = row.offsetTop + row.offsetHeight - scroll.clientHeight
  }, [active, tab])

  return (
    <section className="branch-nav" aria-label="Branch navigator">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList variant="line" aria-label="Branch review">
          <TabsTrigger value="files">
            Files <span aria-hidden>{total}</span>
          </TabsTrigger>
          <TabsTrigger value="commits">
            Commits <span aria-hidden>{data.ahead}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="files">
          <div className="branch-nav-filter">
            <Input
              type="search"
              aria-label="Filter branch paths"
              placeholder="Filter paths…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Toggle
              size="sm"
              variant="outline"
              pressed={unreviewed}
              onPressedChange={setUnreviewed}
            >
              Unreviewed
            </Toggle>
          </div>
          {total > 0 && (
            <div className="branch-nav-progress">
              {count} / {total} reviewed
              <Progress
                value={(100 * count) / total}
                aria-label="Branch review progress"
                getValueLabel={() => count + ' of ' + total + ' files reviewed'}
              />
              {data.omitted > 0 && <span>{data.omitted} omitted</span>}
            </div>
          )}
          {files.length ? (
            <ul className="branch-nav-list" aria-label="Changed files" ref={list}>
              {files.map((file) => {
                const path = gitLabel(file.path)
                const split = path.lastIndexOf('/')
                const checked = chosen.has(file.id)
                const viewed = done.has(file.id)
                const stats = file.binary ? 'Binary' : '+' + file.additions + ' −' + file.deletions
                const detail = (viewed ? 'Reviewed' : 'Unreviewed') + ' · ' + stats
                return (
                  <li
                    key={file.id}
                    className="branch-nav-file"
                    data-current={file.id === active || undefined}
                  >
                    <Checkbox
                      aria-label={'Select ' + path}
                      checked={checked}
                      disabled={full && !checked}
                      onCheckedChange={(value) => {
                        if (value === 'indeterminate') return
                        const next = selectionAfter(selected, file.id, value)
                        if (next !== selected) select(next)
                      }}
                    />
                    <div className="branch-nav-entry" title={path + '\n' + detail}>
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={'View ' + path}
                        aria-current={file.id === active}
                        aria-description={detail}
                        onClick={() => open(file.id)}
                      >
                        <span className="branch-nav-name">
                          <bdi dir="ltr">{path.slice(split + 1)}</bdi>
                        </span>
                      </Button>
                      {split >= 0 && (
                        <small className="branch-nav-name" aria-hidden>
                          <bdi dir="ltr">{path.slice(0, split)}</bdi>
                        </small>
                      )}
                      <span className="branch-nav-stat" aria-hidden>
                        {viewed && <Check className="size-3.5" />}
                        {file.binary ? (
                          'Binary'
                        ) : (
                          <>
                            <span>+{compact.format(file.additions)}</span>
                            <span>−{compact.format(file.deletions)}</span>
                          </>
                        )}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="branch-nav-empty" role="status">
              {!data.files.length
                ? data.omitted
                  ? 'No paths available'
                  : 'No changed files'
                : unreviewed && !term
                  ? 'All listed files reviewed'
                  : 'No matching paths'}
              {(term || unreviewed) && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setQuery('')
                    setUnreviewed(false)
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
          )}
        </TabsContent>
        <TabsContent value="commits">
          <Commits data={data} />
        </TabsContent>
      </Tabs>
      {!!data.files.length && (
        <div className="branch-nav-scope">
          <span role="status">
            {chosen.size ? chosen.size + ' / ' + limit + ' selected' : 'Whole branch'}
            {hidden > 0 && ' · ' + hidden + ' hidden'}
          </span>
          {chosen.size ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Clear selection"
              onClick={() => select([])}
            >
              Clear
            </Button>
          ) : (
            <span>Select up to {limit} files</span>
          )}
        </div>
      )}
    </section>
  )
}

function Commits({ data }: { data: BranchComparison }) {
  const [copying, setCopying] = useState<string | null>(null)
  async function copySha(oid: string) {
    if (copying) return
    setCopying(oid)
    try {
      await copy(oid)
    } finally {
      setCopying(null)
    }
  }
  if (!data.commits.length)
    return (
      <div className="branch-nav-empty">
        {data.ahead ? 'No commit details available' : 'No new commits'}
      </div>
    )
  return (
    <ol className="branch-nav-list" aria-label="Branch commits">
      {data.commits.length < data.ahead && (
        <li className="branch-nav-partial">
          Showing {data.commits.length} of {data.ahead} commits
        </li>
      )}
      {data.commits.map(({ oid, subject }) => (
        <li className="branch-nav-commit" key={oid}>
          <GitCommitHorizontal aria-hidden className="size-4" />
          <div>
            {gitLabel(subject) || 'Untitled commit'}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              title={oid}
              aria-busy={copying === oid}
              aria-disabled={!!copying}
              aria-label={oid.slice(0, 8) + ' · Copy commit SHA ' + oid}
              onClick={() => void copySha(oid)}
            >
              <bdi dir="ltr">{oid.slice(0, 8)}</bdi> <Copy aria-hidden />
            </Button>
          </div>
        </li>
      ))}
    </ol>
  )
}
