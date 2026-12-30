// This is a comparison key for observed evidence, never a command executor.
// Only unwrap a literal Node test invocation. Do not infer equivalence for
// changed directories, environment settings, filters or shell expressions.
export function standaloneSuite(command: string) {
  const wrapper = command.match(/^\/bin\/(?:zsh|bash|sh) -l?c (['"])(node --test [\w./-]+)\1$/)
  return wrapper?.[2] ?? command
}

// Codex sometimes writes the regression and runs it in the same command.
// A named failure proves the test process actually started. Limit extraction
// to a single literal append to that same file. Never credit a compound pass.
export function failureSuite(command: string, named: boolean) {
  if (named) {
    const wrapper = command.match(/^\/bin\/(?:zsh|bash|sh) -l?c "(echo .*?)"$/)
    const body = wrapper ? wrapper[1].replaceAll('\\"', '"') : command
    const append = body.match(
      /^echo (?:"[^"\\$`\r\n]+"|'[^'\\$`\r\n]+') >> ([\w./-]+) && (node --test \1)$/,
    )
    if (append && !append[1].startsWith('-')) return append[2]
  }
  return standaloneSuite(command)
}
