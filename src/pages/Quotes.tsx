import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { Download, FileText } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { Lead, LossReason, Profile, Quote, QuoteLine, QuoteStatus } from '../lib/types'
import {
  LOSS_REASONS, LOSS_REASON_LABEL, QUOTE_STATUSES, QUOTE_STATUS_LABEL,
  QUOTE_STATUS_STYLE, QUOTE_TYPE_LABEL,
} from '../lib/constants'
import {
  Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingBlock, PageHeader,
  Select, StatCard, cx,
} from '../components/ui'
import { money, moneyExact, num, pct, shortDate } from '../lib/format'

const LOSS_COLOURS: Record<LossReason, string> = {
  price: '#f47b20',
  already_contracted: '#0b3c7a',
  no_volume: '#7fa5e0',
  timing: '#94a3b8',
}

export default function Quotes() {
  const { profile, settings, isManager } = useAuth()

  const [quotes, setQuotes] = useState<Quote[]>([])
  const [leads, setLeads] = useState<Record<string, Lead>>({})
  const [reps, setReps] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [status, setStatus] = useState<QuoteStatus | 'all'>('all')
  const [ownerFilter, setOwnerFilter] = useState('all')

  const load = useCallback(async () => {
    setLoading(true); setError(null)

    let q = supabase.from('quotes').select('*').order('created_at', { ascending: false }).limit(500)
    if (status !== 'all') q = q.eq('status', status)
    if (ownerFilter !== 'all') q = q.eq('user_id', ownerFilter)

    const [quotesRes, repsRes] = await Promise.all([
      q,
      supabase.from('profiles').select('*').eq('active', true).order('full_name'),
    ])

    if (quotesRes.error) setError(quotesRes.error.message)
    const rows = (quotesRes.data as Quote[]) ?? []
    setQuotes(rows)
    setReps((repsRes.data as Profile[]) ?? [])

    const ids = [...new Set(rows.map((r) => r.lead_id))]
    if (ids.length) {
      const { data } = await supabase.from('leads').select('*').in('id', ids)
      const map: Record<string, Lead> = {}
      for (const l of ((data as Lead[]) ?? [])) map[l.id] = l
      setLeads(map)
    } else {
      setLeads({})
    }
    setLoading(false)
  }, [status, ownerFilter])

  useEffect(() => { void load() }, [load])

  const stats = useMemo(() => {
    const decided = quotes.filter((q) => q.status === 'accepted' || q.status === 'lost')
    const accepted = quotes.filter((q) => q.status === 'accepted')
    const outstanding = quotes.filter((q) => q.status === 'sent')
    return {
      total: quotes.length,
      outstandingCount: outstanding.length,
      outstandingValue: outstanding.reduce((s, q) => s + Number(q.total_value), 0),
      wonValue: accepted.reduce((s, q) => s + Number(q.total_value), 0),
      winRate: decided.length ? (accepted.length / decided.length) * 100 : 0,
      avgValue: quotes.length
        ? quotes.reduce((s, q) => s + Number(q.total_value), 0) / quotes.length
        : 0,
    }
  }, [quotes])

  const lossBreakdown = useMemo(() => {
    const tally: Record<string, number> = {}
    for (const q of quotes) {
      if (q.status === 'lost' && q.lost_reason) {
        tally[q.lost_reason] = (tally[q.lost_reason] ?? 0) + 1
      }
    }
    return LOSS_REASONS
      .map((r) => ({ name: LOSS_REASON_LABEL[r], value: tally[r] ?? 0, reason: r }))
      .filter((d) => d.value > 0)
  }, [quotes])

  async function downloadQuote(quote: Quote) {
    const lead = leads[quote.lead_id]
    if (!lead || !settings) return
    const { data, error } = await supabase
      .from('quote_lines').select('*').eq('quote_id', quote.id).order('position')
    if (error) { setError(error.message); return }
    const rep = reps.find((r) => r.id === quote.user_id)
    // Loaded on demand — jsPDF is large and most sessions never generate a PDF.
    const { generateQuotePdf } = await import('../lib/pdf')
    generateQuotePdf(quote, (data as QuoteLine[]) ?? [], lead, settings, rep?.full_name ?? profile?.full_name ?? '')
  }

  return (
    <>
      <PageHeader title="Quotes" subtitle={`${stats.total} in view`} />

      <div className="space-y-5 p-4 sm:p-6">
        {error && <Alert tone="error">{error}</Alert>}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Out for decision"
            value={num(stats.outstandingCount)}
            sub={`${money(stats.outstandingValue)} in play`}
            tone="accent"
          />
          <StatCard label="Won value" value={money(stats.wonValue)} tone="emerald" />
          <StatCard label="Win rate" value={pct(stats.winRate)} sub="Of quotes decided" />
          <StatCard label="Average quote" value={money(stats.avgValue)} />
        </div>

        <div className="flex flex-wrap gap-2">
          <Select className="w-auto" value={status} onChange={(e) => setStatus(e.target.value as QuoteStatus | 'all')}>
            <option value="all">All statuses</option>
            {QUOTE_STATUSES.map((s) => <option key={s} value={s}>{QUOTE_STATUS_LABEL[s]}</option>)}
          </Select>
          {isManager && (
            <Select className="w-auto" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
              <option value="all">All reps</option>
              {reps.map((r) => <option key={r.id} value={r.id}>{r.full_name ?? r.email}</option>)}
            </Select>
          )}
        </div>

        <div className="grid gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader title="All quotes" />
            {loading ? (
              <LoadingBlock />
            ) : quotes.length === 0 ? (
              <EmptyState
                icon={<FileText className="size-10" />}
                title="No quotes yet"
                message="Quotes are raised from a lead's page once you know the lane and volume."
                action={<Link to="/leads"><Button variant="secondary">Go to leads</Button></Link>}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Ref</th>
                      <th className="px-3 py-2.5 text-left font-medium">Customer</th>
                      <th className="hidden px-3 py-2.5 text-left font-medium lg:table-cell">Basis</th>
                      <th className="px-3 py-2.5 text-left font-medium">Status</th>
                      <th className="px-3 py-2.5 text-right font-medium">Value</th>
                      <th className="px-4 py-2.5 text-right font-medium">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {quotes.map((q) => {
                      const lead = leads[q.lead_id]
                      return (
                        <tr key={q.id} className="transition hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{q.quote_ref}</p>
                            <p className="text-xs text-slate-500">
                              {q.sent_at ? `Sent ${shortDate(q.sent_at)}` : shortDate(q.created_at)}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            {lead ? (
                              <Link to={`/leads/${lead.id}`} className="font-medium text-brand-700 hover:underline">
                                {lead.company_name}
                              </Link>
                            ) : <span className="text-slate-400">—</span>}
                          </td>
                          <td className="hidden px-3 py-3 text-slate-600 lg:table-cell">
                            {QUOTE_TYPE_LABEL[q.type]}
                          </td>
                          <td className="px-3 py-3">
                            <Badge className={QUOTE_STATUS_STYLE[q.status]}>{QUOTE_STATUS_LABEL[q.status]}</Badge>
                            {q.status === 'lost' && q.lost_reason && (
                              <p className="mt-0.5 text-xs text-slate-500">{LOSS_REASON_LABEL[q.lost_reason]}</p>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-medium tabular text-slate-900">
                            {moneyExact(q.total_value)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button size="sm" variant="ghost" onClick={() => downloadQuote(q)} disabled={!lead}>
                              <Download className="size-3.5" />
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Why we lose" subtitle="Loss reasons across the quotes in view" />
            {lossBreakdown.length === 0 ? (
              <EmptyState title="Nothing lost yet" message="Loss reasons appear here as quotes are marked lost." />
            ) : (
              <>
                <div className="h-56 p-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={lossBreakdown} dataKey="value" nameKey="name" innerRadius={45} outerRadius={78} paddingAngle={2}>
                        {lossBreakdown.map((d) => (
                          <Cell key={d.reason} fill={LOSS_COLOURS[d.reason]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-1.5 px-4 pb-4">
                  {lossBreakdown.map((d) => (
                    <li key={d.reason} className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 text-slate-600">
                        <span className={cx('size-2.5 rounded-full')} style={{ background: LOSS_COLOURS[d.reason] }} />
                        {d.name}
                      </span>
                      <span className="font-medium tabular text-slate-900">{d.value}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
