export type SourceFile = { path: string; id: string }
export type SourceIndex = {
  files: SourceFile[]
  limited: boolean
  tracked: boolean
  commands: string[]
}
export type Preview = { contents: string; name: string }

export type SearchOptions = { text: string; path: string; matchCase: boolean }
export type SearchHit = { line: number; before: string; match: string; after: string }
export type SearchGroup = SourceFile & { revision: string; hits: SearchHit[] }
export type SearchResult = {
  groups: SearchGroup[]
  scanned: number
  candidates: number
  reasons: string[]
}

export type FileCommit = { hash: string; author: string; date: string; subject: string }
export type FileHistory = { head: string | null; commits: FileCommit[]; limited: boolean }
export type FileComparison = {
  hash: string
  parent: string | null
  before: string | null
  after: string | null
}
