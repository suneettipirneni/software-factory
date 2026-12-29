export function bytes(value: number) {
  if (value < 1024) return value + ' B'
  const unit = Math.min(4, Math.floor(Math.log(value) / Math.log(1024)))
  return Number((value / 1024 ** unit).toFixed(1)) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][unit]
}
