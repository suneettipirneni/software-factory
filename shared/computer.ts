export type ComputerAccess = {
  apps: { id: string; name: string }[]
}

export type DesktopComputer = {
  status: (checkoutId: string) => Promise<ComputerAccess>
  choose: (checkoutId: string) => Promise<ComputerAccess>
  revoke: (checkoutId: string, id: string) => Promise<ComputerAccess>
}

declare global {
  interface Window {
    factoryComputer?: DesktopComputer
  }
}
