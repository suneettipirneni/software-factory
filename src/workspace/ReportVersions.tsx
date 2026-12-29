import { useState } from 'react'
import { History } from 'lucide-react'
import { MessageResponse } from '@/components/ai-elements/message'
import { Button } from '@/components/ui/button'
import { Choice, Dialog } from '../ui'
import type { Report } from './packages'
export function ReportVersions({
  report,
  restore,
  dirty,
}: {
  report: Report
  restore: (r: Report) => void
  dirty: boolean
}) {
  const versions = report.history || []
  const [index, pick] = useState<number>()
  const choices = versions.map(
    (v, i) => 'Revision ' + (versions.length - i) + ' · ' + new Date(v.at).toLocaleString(),
  )
  const row = index !== undefined ? versions[index] : undefined
  return (
    <>
      <Button size="sm" variant="outline" disabled={!versions.length} onClick={() => pick(0)}>
        <History />
        Earlier versions · {versions.length}
      </Button>
      {row && (
        <Dialog title="Report history" close={() => pick(undefined)}>
          <Choice
            label="Report revision"
            options={choices}
            value={choices[index ?? 0]}
            onChange={(v) => pick(choices.indexOf(v))}
          />
          <article className="max-h-[42vh] overflow-auto">
            <h3>{row.title}</h3>
            <MessageResponse mode="static" components={{ img: () => null }}>
              {row.body}
            </MessageResponse>
          </article>
          <p>
            {dirty
              ? 'Save the current draft before restoring.'
              : 'Restore loads an editable draft. Save it to create a new revision.'}
          </p>
          <Button
            disabled={dirty}
            onClick={() => {
              restore({ ...report, title: row.title, body: row.body })
              pick(undefined)
            }}
          >
            Restore to editor
          </Button>
        </Dialog>
      )}
    </>
  )
}
