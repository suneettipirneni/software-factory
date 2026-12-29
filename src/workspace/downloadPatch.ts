export function downloadPatch(patch: string, filename: string) {
  const url = URL.createObjectURL(new Blob([patch], { type: 'text/x-patch' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
