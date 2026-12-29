export type BranchRefs = {
  branch: string
  head: string
  refs: { ref: string; oid: string }[]
  omitted: number
}

export type BranchSelection = {
  branch: string
  head: string
  base: string
  tip: string
}

export type BranchComparison = BranchSelection & {
  ancestor: string
  ahead: number
  behind: number
  commits: { oid: string; subject: string }[]
  files: { id: string; path: string; additions: number; deletions: number; binary: boolean }[]
  omitted: number
}

export type BranchPatch = { patch: string; notice?: string }
