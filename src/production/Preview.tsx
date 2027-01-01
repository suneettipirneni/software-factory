import { frameSource } from '../../shared/production/preview'
import { ReviewPreview, type PreviewActions } from './ReviewPreview'
import { useMemo } from 'react'

export function Preview({ html, ...actions }: { html: string } & PreviewActions) {
  const source = useMemo(() => frameSource(html), [html])
  return (
    <ReviewPreview {...actions}>
      {(version) => (
        <iframe
          key={version}
          className="h-full w-full border-0 bg-white"
          title="Isolated app preview"
          sandbox="allow-scripts allow-forms"
          referrerPolicy="no-referrer"
          srcDoc={source}
        />
      )}
    </ReviewPreview>
  )
}
