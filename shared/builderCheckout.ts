export type BuilderCheckout = {
  proposal: string
  revision: string
  directory: string
  git?: {
    branch: string
    head?: string
    commit?: string
    staged: number
    unstaged: number
    untracked: number
    conflicts: number
    omitted: number
  }
}
