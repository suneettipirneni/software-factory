// Change exactly one expression in memory, in a disposable Node test process.
// Never write a planted fault into a developer checkout.
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
const { file, before, after } = JSON.parse(process.env.FACTORY_MUTATION)
const target = new URL('../../shared/production/' + file, import.meta.url)
registerHooks({
  load(url, context, next) {
    if (url !== target.href) return next(url, context)
    const source = readFileSync(target, 'utf8')
    if (source.split(before).length !== 2)
      throw Error('Mutation no longer matches a unique expression.')
    return {
      format: 'module-typescript',
      shortCircuit: true,
      source: source.replace(before, after),
    }
  },
})
