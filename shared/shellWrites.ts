function unwrap(raw: string) {
  return raw
    .trim()
    .replace(/^(?:\S*\/)?(?:ba|z)?sh\s+-\w*c\s+(['"])(.*)\1$/s, '$2')
    .trim()
}

// Keep literal output destinations visible when the shell writes a file
// without producing a file_change event. Never expand expressions or paths.
export function shellWrites(raw: string) {
  const writes: { path: string; mode: 'append' | 'write'; body: string; complete: boolean }[] = []
  const lines = unwrap(raw).split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const match =
      /^cat\s*>>?\s*(['"]?)((?:\.\/)?[\w@-][\w@./-]*)\1\s*<<(-?)\s*(['"]?)(\w+)\4\s*$/.exec(line)
    if (!match) break
    const start = i + 1
    // Only resume at an exact terminator. A snippet inside the file is data.
    while (++i < lines.length) {
      const candidate = match[3] ? lines[i].replace(/^\t+/, '') : lines[i]
      if (candidate === match[5]) break
    }
    writes.push({
      path: match[2],
      mode: /^cat\s*>>/.test(line) ? 'append' : 'write',
      body: lines.slice(start, i).join('\n'),
      complete: i < lines.length,
    })
  }
  return writes
}
