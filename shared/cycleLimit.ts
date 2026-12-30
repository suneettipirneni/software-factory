// Only an explicit null authorizes open-ended work. Missing or invalid
// limits must not silently turn a damaged saved goal into an unlimited one.
export function canRepeat({ cycle, budget }: { cycle: number; budget: number | null }) {
  return budget === null || cycle < budget
}

export function cycleSuffix(budget: number | null) {
  return budget === null ? ' · No maximum' : ' of ' + budget
}
