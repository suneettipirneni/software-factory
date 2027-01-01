import { reasoning, modelId, type Runtime } from '../../shared/models.ts'
export type Access = 'read-only' | 'workspace-write'
export type Effort = Runtime['effort']
export type Request = {
  goalHistory?: ReturnType<typeof import('./goalHistory.ts').goalHistory>
  goalTool?: 'milestones' | 'baseline'
  teamParents?: string[] | { work: string[]; social: string[]; posted: string[] }
  origin?: import('../../shared/friction.ts').NoticeOrigin
  prompt: string
  browser?: import('../../shared/contracts.ts').PreviewGrant
  side?: boolean
  access: Access
  effort: Effort
  model?: string
  thread?: string
}

// Codex starts read-only threads offline. Only turn/start exposes their
// network switch, so apply it on every turn, including resumes and rechecks.
export function agentNetwork(access: Access, setting: string | undefined, previewOnly: boolean) {
  const enabled = !previewOnly && (setting === undefined || setting === '1')
  return {
    enabled,
    config: {
      web_search: enabled ? 'live' : 'disabled',
      'sandbox_workspace_write.network_access': access === 'workspace-write' && enabled,
    },
    turn:
      access === 'read-only' ? { sandboxPolicy: { type: 'readOnly', networkAccess: enabled } } : {},
  }
}

export function sessionParams(cwd: string, { access, effort, model, thread, prompt }: Request) {
  if (
    !['read-only', 'workspace-write'].includes(access) ||
    !reasoning.safeParse(effort).success ||
    !modelId.optional().safeParse(model).success
  )
    throw Error('Invalid Codex permissions or effort')
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 65000)
    throw Error('Enter between 1 and 65,000 characters.')
  if (thread && !/^[0-9a-f-]{36}$/i.test(thread)) throw Error('Invalid thread')
  return {
    cwd,
    ...(model ? { model } : {}),
    approvalPolicy: 'never',
    sandbox: access,
    config: { 'features.multi_agent': false },
    ...(thread ? { threadId: thread } : {}),
  }
}
type Item = {
  id: string
  type: string
  text?: string
  command?: string
  status?: string
  aggregatedOutput?: string
  exitCode?: number
  changes?: { path: string; kind: { type: string }; diff: string }[]
  tool?: string
  result?: unknown
  arguments?: unknown
}
export function convertItem(item: Item) {
  const { id, type } = item
  if (type === 'agentMessage') return { id, type: 'agent_message', text: item.text }
  if (type === 'commandExecution')
    return {
      id,
      type: 'command_execution',
      command: item.command,
      status: item.status,
      exit_code: item.exitCode,
      aggregated_output: item.aggregatedOutput,
    }
  if (type === 'fileChange')
    return {
      id,
      type: 'file_change',
      status: item.status,
      changes: item.changes?.map((c) => ({ path: c.path, kind: c.kind.type, diff: c.diff })),
    }
  if (type === 'mcpToolCall')
    return {
      id,
      type: 'mcp_tool_call',
      tool: item.tool,
      arguments: item.arguments,
      status: item.status,
      result: item.result,
    }
}
