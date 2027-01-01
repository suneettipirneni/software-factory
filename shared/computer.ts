export type ComputerAccess = {
  apps: { id: string; name: string }[]
}

export type DesktopComputer = {
  control?: (checkoutId: string, action: 'check' | 'start' | 'stop') => Promise<DesktopStatus>
  status: (checkoutId: string) => Promise<ComputerAccess>
  choose: (checkoutId: string) => Promise<ComputerAccess>
  revoke: (checkoutId: string, id: string) => Promise<ComputerAccess>
}

declare global {
  interface Window {
    factoryComputer?: DesktopComputer
  }
}

export type DesktopStatus = {
  screen: boolean
  accessibility: boolean
  approvedCount?: number
  expiresAt: number | null
}
