import { useContext, useLayoutEffect } from 'react'
import { Cpu, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Choice } from '../ui'
import { connected } from './storage'
import { ModelCatalog, loading } from './inheritedModel'
import { reasoning, resolveModel, type Runtime } from '../../shared/models'

export function AgentRuntime({
  value,
  onChange,
  onInvalidChange,
  preset,
}: {
  preset?: { allowed: string[]; model?: string; effort?: Runtime['effort']; usage: string }
  onInvalidChange: (invalid: boolean) => void
  value: Partial<Runtime>
  onChange: (next: Partial<Runtime>) => void
}) {
  const { models: catalog, status: state, reload } = useContext(ModelCatalog)
  const models = preset ? catalog.filter((m) => preset.allowed.includes(m.id)) : catalog
  const inherited = resolveModel(models)
  const automatic = preset?.model
    ? preset.model + ' · ' + preset.usage + ' team'
    : inherited
      ? inherited.id + ' · Inherited'
      : 'Model unavailable · Inherited'
  const options = Array.from(
    new Set([automatic, ...models.map((m) => m.id), ...(value.model ? [value.model] : [])]),
  )
  const choice = resolveModel(models, value.model ?? preset?.model)
  const supported = choice?.efforts.length ? choice.efforts : reasoning.options
  const effort = value.effort || 'medium'
  const invalid = !supported.includes(effort)
  useLayoutEffect(
    () => onInvalidChange(invalid || state === loading),
    [onInvalidChange, invalid, state],
  )
  function select(id: string) {
    const model = id === automatic ? undefined : id
    if (!model && preset) return onChange({ model: undefined, effort: preset.effort })
    const selected = resolveModel(models, model)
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
              placeholder="Model ID"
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
            onChange={(v) =>
              onChange({ model: value.model ?? preset?.model, effort: reasoning.parse(v) })
            }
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
            onClick={reload}
          >
            <RotateCw />
          </Button>
        )}
      </div>
      {invalid && <p role="alert">Choose a reasoning effort supported by this model.</p>}
    </div>
  )
}
