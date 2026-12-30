// An identity for comparing independent probes only. Failed-suite reruns
// still require the original invocation. Never execute this representation.
export function probeIdentity(part: string) {
  const cmd = part.replace(/^(?:env\s+)?(?:\w+=\S+\s+)*(?:\S*\/)?/, '')
  // Keep quoted arguments intact, including whitespace and # inside test
  // names or assertion scripts. Only erase presentation outside quotes.
  const words = cmd.match(/(?:[^\s'"\\]|\\.|'[^']*'|"(?:[^"\\]|\\.)*")+/gs) ?? []
  const args: string[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (word.startsWith('#')) break
    if (/^(?:[12]?>>?|&>)/.test(word)) {
      if (/^(?:[12]?>>?|&>)$/.test(word)) i++
      continue
    }
    if (/^(?:--(?:verbose|silent|quiet|no-color|color|colors|no-colors)|-q|-v)$/.test(word))
      continue
    if (/^--(?:test-)?reporter(?:=|$)/.test(word)) {
      if (!word.includes('=')) i++
      continue
    }
    args.push(word)
  }
  if (args.at(-1) === '--') args.pop()
  return args.join(' ').replace(/^(npm|pnpm|yarn|bun) run test\b/, '$1 test')
}

export function executableProbe(command: string, executed: boolean) {
  if (
    !command ||
    /^(?:git|rg|grep|egrep|fgrep|ag|du|stat|file|sort|cut|awk|diff|less|more|jq|cat|echo|printf|find|ls|sed|head|tail|wc|test)\b/.test(
      command,
    )
  )
    return false
  if (/^(?:node (?:--check|-c)|python3? -m py_compile)\b/.test(command)) return false
  const inline =
    /^(?:node|deno|bun|python[\d.]*|ruby|php|tsx|ts-node|perl|bash|sh|zsh) (?:[\w=.-]+ )*-(?:e|c|p|-eval) (.*)$/s.exec(
      command,
    )
  if (inline) return inlineProbe(inline[1])
  if (executed) return true
  // Match the runner itself. Seeing a suite name in a command argument or
  // importing an assertion module is insufficient.
  if (
    /^(?:(?:npm|pnpm|yarn|bun|cargo|go|dotnet|deno|mix|gradle|mvn) test\b|node (?:--[\w-]+(?:=\S+)? )*--test(?: |$)|python[\d.]* -m (?:pytest|unittest)\b)/.test(
      command,
    )
  )
    return true
  if (
    /^(?:(?:npx|pnpm exec|yarn|bunx) )?(?:pytest|vitest|jest|playwright test|rspec|ctest|bats|phpunit|verify)(?: |$)/.test(
      command,
    )
  )
    return true
  if (!/^(?:node|deno|bun|python[\d.]*|ruby|php|tsx|ts-node|perl|bash|sh|zsh) /.test(command))
    return false
  return /\b(?:assert(?:\.\w+)*|expect)\s*\(|\b(?:throw|raise)\s+\w|\bassert\s+(?!from\b)[\w(]/.test(
    command,
  )
}

// Do not treat constant comparisons, quoted examples or a printed runner
// summary as a behavioral probe. The Reviewer still judges relevance.
function inlineProbe(raw: string) {
  const code = raw
    .replace(/^(['"])(.*)\1$/s, '$2')
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, '0')
  for (const statement of code.split(/[;\n]/)) {
    const assertion = /\b(?:assert(?:\.\w+)*|expect)\s*\(|\bassert\s+(?!from\b)/.exec(statement)
    if (assertion) {
      const expression = statement
        .slice(assertion.index + assertion[0].length)
        .replace(/\b(?:true|false|null|undefined|None|and|or|not|is|in)\b/gi, '')
      if (/\b[A-Za-z_]\w*/.test(expression)) return true
    }
    if (/\bif\b.*\b(?:throw|raise)\b/.test(statement)) return true
  }
  return false
}
