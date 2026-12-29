// Drafts are workspace data. Keep the editor and the persistence limit in sync.
export const replyLimit = 2000

// Only evaluate completed items. A successful transport can carry a failed
// tool result, and a terminated process may have no exit code.
export function failedTool(item: Record<string, unknown>) {
  const statusFailed = item.status != null && item.status !== 'completed'
  switch (item.type) {
    case 'command_execution':
      return statusFailed || item.exit_code !== 0
    case 'file_change':
      return statusFailed
    case 'mcp_tool_call': {
      const result = item.result as { isError?: boolean; success?: boolean } | undefined
      return (
        item.status !== 'completed' ||
        !!item.error ||
        !!result?.isError ||
        result?.success === false
      )
    }
    default:
      return false
  }
}
