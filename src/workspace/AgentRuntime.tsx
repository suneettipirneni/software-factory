import { useEffect, useState } from 'react'
import { Cpu, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Choice } from '../ui'
import { connected, request } from './storage'
import { reasoning, type ModelChoice, type Runtime } from '../../shared/models'

const loading = 'Loading Codex models…'
const automatic = 'Codex default'
export function AgentRuntime({
  value,
  onChange,
  onInvalidChange,
}: {
  onInvalidChange: (invalid: boolean) => void
  value: Partial<Runtime>
  onChange: (next: Partial<Runtime>) => void
}) {
  const [models, set] = useState<ModelChoice[]>([])
  const [state, status] = useState(
    connected ? loading : 'Offline · Enter a Codex model ID or leave blank.',
  )
  const [key, retry] = useState(0)
  useEffect(() => {
    if (!connected) return
    let stale = false
    request<ModelChoice[]>('models')
      .then((rows) => {
        if (stale) return
        set(rows)
        status(rows.length ? '' : 'No models reported by the CLI.')
      })
      .catch(() => {
        if (!stale) status('Models unavailable. Enter an ID or use the CLI default.')
      })
    return () => {
      stale = true
    }
  }, [key])
  const options = Array.from(
    new Set([automatic, ...models.map((m) => m.id), ...(value.model ? [value.model] : [])]),
  )
  const choice = models.find((m) => (value.model ? m.id === value.model : m.default))
  const supported = choice?.efforts.length ? choice.efforts : reasoning.options
  const effort = value.effort || 'medium'
  const invalid = !supported.includes(effort)
  useEffect(() => onInvalidChange(invalid || state === loading), [onInvalidChange, invalid, state])
  function select(id: string) {
    const model = id === automatic ? undefined : id
    const selected = models.find((m) => (model ? m.id === model : m.default))
    const preferred =
      selected?.efforts.length && !selected.efforts.includes(effort)
        ? selected.recommended && selected.efforts.includes(selected.recommended)
          ? selected.recommended
          : selected.efforts[0]
        : effort
    onChange({ model, effort: preferred })
  }
  return (
    <div className="grid gap-2">
      <div className="runtime-fields grid grid-cols-[minmax(0,1fr)_minmax(120px,35%)] gap-3">
        <Field>
          <FieldLabel>
            <Cpu className="size-3.5" />
            Codex model
          </FieldLabel>
          {models.length ? (
            <Choice
              label="Codex model"
              options={options}
              value={value.model || automatic}
              onChange={select}
            />
          ) : (
            <Input
              aria-label="Codex model"
              disabled={state === loading}
              placeholder={automatic}
              maxLength={128}
              value={value.model || ''}
              onChange={(e) => select(e.target.value)}
            />
          )}
        </Field>
        <Field>
          <FieldLabel>Reasoning effort</FieldLabel>
          <Choice
            label="Reasoning effort"
            value={effort}
            options={[...supported]}
            onChange={(v) => onChange({ effort: reasoning.parse(v) })}
          />
        </Field>
      </div>
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        {state ||
          (choice?.id || 'Custom model') +
            ' · ' +
            (choice?.recommended ? choice.recommended + ' recommended' : 'CLI settings')}
        {connected && state && !state.startsWith('Loading') && (
          <Button
            variant="ghost"
            size="icon-xs"
            type="button"
            title="Reload models"
            onClick={() => {
              status(loading)
              retry(key + 1)
            }}
          >
            <RotateCw />
          </Button>
        )}
      </div>
      {invalid && <p role="alert">Choose a reasoning effort supported by this model.</p>}
    </div>
  )
}
