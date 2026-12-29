// Only identifiers cross the API. The local service chooses both file paths.
export type BackupRequest =
  | { action: 'list' }
  | { action: 'create'; requestId: string }
  | { action: 'recover'; id: string; requestId: string }

export type Backup = { id: string; created: number; bytes: number; path: string }
export type BackupStatus =
  | { phase: 'memory' }
  | {
      phase: 'ready'
      databaseBytes: number
      availableBytes: number
      reserveBytes: number
      busy: boolean
      backups: Backup[]
    }

export type BackupReceipt = {
  phase: 'created' | 'recovered'
  file: Backup
  jobs: number
  events: number
  goals: number
  interrupted: number
}
