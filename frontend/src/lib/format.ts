const aed = new Intl.NumberFormat('en-AE', { maximumFractionDigits: 0 })
const aed2 = new Intl.NumberFormat('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
})

/** AED 12,500 */
export function money(value: number | string | null | undefined, decimals = false) {
  const n = Number(value ?? 0)
  return `AED ${(decimals ? aed2 : aed).format(n)}`
}

/** AED 1.7M (chart axes, tight tiles) */
export function moneyCompact(value: number | string | null | undefined) {
  return `AED ${compact.format(Number(value ?? 0))}`
}

/** 18 Dec 2026 */
export function formatDate(value: string | Date | null | undefined) {
  if (!value) return '—'
  const d = typeof value === 'string' ? new Date(value.length === 10 ? `${value}T00:00:00` : value) : value
  return Number.isNaN(d.getTime()) ? '—' : dateFmt.format(d)
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return '—'
  return dateTimeFmt.format(new Date(value))
}

export function pct(value: number | null | undefined, digits = 1) {
  return `${Number(value ?? 0).toFixed(digits)}%`
}

export function number(value: number | null | undefined) {
  return aed.format(Number(value ?? 0))
}

/** yyyy-mm-dd for <input type="date"> in local time */
export function isoDate(d: Date = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split('-').map(Number)
  const target = new Date(y, m - 1 + months, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d, lastDay))
  return isoDate(target)
}

export function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return isoDate(new Date(y, m - 1, d + days))
}

export const titleCase = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
