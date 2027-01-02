import { useContext } from 'react'
import { Button } from '@/components/ui/button'
import { ModelCatalog, loading } from '../workspace/inheritedModel'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { presets } from '../../shared/teamUsage'
import type { Library } from '../workspace/library'

export function TeamUsage({ library }: { library: Library }) {
  const catalog = useContext(ModelCatalog)
  const policy = library.policy
  if (!policy) return null
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-b pb-3 text-xs">
      <label className="flex items-center gap-2 font-medium">
        Team usage
        <NativeSelect
          size="sm"
          aria-label="Team usage"
          value={policy.usage}
          onChange={(event) => {
            const preset = presets.find((p) => p === event.target.value)
            if (preset) library.setUsage(preset)
          }}
        >
          {presets.map((p) => (
            <NativeSelectOption key={p} value={p}>
              {p}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </label>
      <div className="min-w-0 flex-1 basis-56 leading-relaxed text-muted-foreground" role="status">
        {policy.blocked ? (
          'No available model fits this preset. Choose another to continue.'
        ) : !policy.supported ? (
          policy.allowed.length ? (
            'This model list doesn’t support presets. Individual choices still apply.'
          ) : catalog.status === loading ? (
            'Checking available models…'
          ) : (
            <>
              Models unavailable.{' '}
              <Button type="button" size="sm" variant="ghost" onClick={catalog.reload}>
                Check again
              </Button>
            </>
          )
        ) : (
          <>
            <span className="font-medium text-foreground">
              {policy.usage === 'Frontier'
                ? 'Astra and below'
                : policy.usage === 'Everyday'
                  ? 'Sol and below'
                  : 'Luna and Terra'}
            </span>{' '}
            · UI design gets extra effort. Applies to new work.
          </>
        )}
      </div>
    </div>
  )
}
