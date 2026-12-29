// Quotes and previews are buttons. Only decorate simple inline spans so
// links, images and code-block controls never become interactive inside them.
export function InlineExcerpt({ text }: { text: string }) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, index) => {
    if (index % 2 === 0) return part
    return part.startsWith('`') ? (
      <code key={index} className="rounded bg-muted px-1 font-mono text-[0.94em]">
        {part.slice(1, -1)}
      </code>
    ) : (
      <b key={index} className="font-semibold">
        {part.slice(2, -2)}
      </b>
    )
  })
}
