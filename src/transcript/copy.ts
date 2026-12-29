import { toast } from 'sonner'
export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success('Copied to clipboard')
  } catch {
    toast.error('Clipboard unavailable')
  }
}
