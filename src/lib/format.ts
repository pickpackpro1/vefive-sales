import { format, parseISO, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subDays } from 'date-fns'

const gbp = new Intl.NumberFormat('en-GB', {
  style: 'currency', currency: 'GBP', maximumFractionDigits: 0,
})

const gbpExact = new Intl.NumberFormat('en-GB', {
  style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 2,
})

export const money = (n: number | null | undefined) => gbp.format(Number(n ?? 0))
export const moneyExact = (n: number | null | undefined) => gbpExact.format(Number(n ?? 0))

export const num = (n: number | null | undefined) =>
  new Intl.NumberFormat('en-GB').format(Number(n ?? 0))

export const pct = (n: number | null | undefined) => `${Number(n ?? 0).toFixed(1)}%`

export const isoDate = (d: Date) => format(d, 'yyyy-MM-dd')

export const shortDate = (s: string | null | undefined) =>
  s ? format(parseISO(s), 'd MMM yyyy') : '—'

export const dateTime = (s: string | null | undefined) =>
  s ? format(parseISO(s), 'd MMM yyyy, HH:mm') : '—'

export const dayLabel = (s: string) => format(parseISO(s), 'EEE d')

/** Whole days since a timestamp — used for the stale-lead warnings. */
export const daysSince = (s: string | null | undefined) => {
  if (!s) return Infinity
  return Math.floor((Date.now() - parseISO(s).getTime()) / 86_400_000)
}

export type RangeKey = 'today' | 'week' | 'month' | 'last30'

/** Monday-start weeks, matching how the weekly targets are set. */
export function dateRange(key: RangeKey): { from: string; to: string; label: string } {
  const now = new Date()
  switch (key) {
    case 'today':
      return { from: isoDate(now), to: isoDate(now), label: 'Today' }
    case 'week':
      return {
        from: isoDate(startOfWeek(now, { weekStartsOn: 1 })),
        to: isoDate(endOfWeek(now, { weekStartsOn: 1 })),
        label: 'This week',
      }
    case 'month':
      return { from: isoDate(startOfMonth(now)), to: isoDate(endOfMonth(now)), label: 'This month' }
    case 'last30':
      return { from: isoDate(subDays(now, 29)), to: isoDate(now), label: 'Last 30 days' }
  }
}

export const initials = (name: string | null | undefined) =>
  (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')

/** Outward code of a UK postcode: "B15 2TT" -> "B15". Used for lane grouping. */
export const outwardCode = (postcode: string | null | undefined) => {
  if (!postcode) return null
  const cleaned = postcode.trim().toUpperCase().replace(/\s+/g, ' ')
  const m = cleaned.match(/^([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}$/)
  if (m) return m[1]!
  return cleaned.split(' ')[0] || null
}
