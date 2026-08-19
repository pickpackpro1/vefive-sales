import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import { AlertTriangle, ArrowRight, PhoneCall, Trophy } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { ActivityPoint, KpiSummary, Lead, LeaderboardRow } from '../lib/types'
import {
  Alert, Button, Card, CardHeader, EmptyState, LoadingBlock, PageHeader, StatCard, cx,
} from '../components/ui'
import { dateRange, dayLabel, isoDate, money, num, pct, shortDate, type RangeKey } from '../lib/format'
import { LEAD_STATUS_STYLE, LEAD_STATUS_LABEL } from '../lib/constants'

const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'This week' },
  { key: 'month', label: 'This month' },
  { key: 'last30', label: 'Last 30 days' },
]

export default function Dashboard() {
  const { profile, isManager } = useAuth()
  const [rangeKey, setRangeKey] = useState<RangeKey>('week')
  const [teamView, setTeamView] = useState(false)

  const [kpi, setKpi] = useState<KpiSummary | null>(null)
  const [series, setSeries] = useState<ActivityPoint[]>([])
  const [board, setBoard] = useState<LeaderboardRow[]>([])
  const [followUps, setFollowUps] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [sweeping, setSweeping] = useState(false)
  const [sweepMsg, setSweepMsg] = useState<string | null>(null)

  const range = useMemo(() => dateRange(rangeKey), [rangeKey])
  const scopeUser = teamView && isManager ? null : profile?.id ?? null

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    const today = isoDate(new Date())

    const [kpiRes, seriesRes, boardRes, followRes] = await Promise.all([
      supabase.rpc('rpc_kpi_summary', { p_from: range.from, p_to: range.to, p_user: scopeUser }),
      supabase.rpc('rpc_activity_series', { p_from: range.from, p_to: range.to, p_user: scopeUser }),
      supabase.rpc('rpc_leaderboard', { p_from: range.from, p_to: range.to }),
      supabase
        .from('leads')
        .select('*')
        .lte('next_action_date', today)
        .not('status', 'in', '(won,lost)')
        .order('next_action_date', { ascending: true })
        .limit(12),
    ])

    const firstError = kpiRes.error ?? seriesRes.error ?? boardRes.error ?? followRes.error
    if (firstError) setError(firstError.message)

    setKpi((kpiRes.data?.[0] as KpiSummary) ?? null)
    setSeries((seriesRes.data as ActivityPoint[]) ?? [])
    setBoard((boardRes.data as LeaderboardRow[]) ?? [])
    setFollowUps((followRes.data as Lead[]) ?? [])
    setLoading(false)
  }, [range.from, range.to, scopeUser])

  useEffect(() => { void load() }, [load])

  async function sweepStale() {
    setSweeping(true); setSweepMsg(null)
    const { data, error } = await supabase.rpc('rpc_sweep_stale_to_nurture')
    setSweeping(false)
    if (error) { setSweepMsg(error.message); return }
    setSweepMsg(`${data ?? 0} lead${data === 1 ? '' : 's'} moved to Nurture.`)
    void load()
  }

  // Weekly targets only make sense against the weekly range.
  const targets = useMemo(() => {
    if (rangeKey !== 'week') return null
    if (scopeUser) {
      const me = board.find((b) => b.user_id === scopeUser)
      return me
        ? { dials: me.target_dials, contacts: me.target_contacts, quotes: me.target_quotes }
        : null
    }
    return board.reduce(
      (acc, r) => ({
        dials: acc.dials + r.target_dials,
        contacts: acc.contacts + r.target_contacts,
        quotes: acc.quotes + r.target_quotes,
      }),
      { dials: 0, contacts: 0, quotes: 0 },
    )
  }, [board, rangeKey, scopeUser])

  const chartData = series.map((p) => ({
    name: dayLabel(p.day),
    Dials: p.dials,
    'Reached DM': p.dm_reached,
    'Quotes sent': p.quotes_sent,
    Wins: p.wins,
  }))

  return (
    <>
      <PageHeader
        title={`Good ${greeting()}, ${profile?.full_name?.split(' ')[0] ?? 'there'}`}
        subtitle={`${range.label} · ${teamView && isManager ? 'whole team' : 'your numbers'}`}
        actions={
          <>
            {isManager && (
              <div className="flex rounded-lg bg-slate-100 p-0.5">
                {[false, true].map((v) => (
                  <button
                    key={String(v)}
                    onClick={() => setTeamView(v)}
                    className={cx(
                      'rounded-md px-3 py-1.5 text-xs font-medium transition',
                      teamView === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
                    )}
                  >
                    {v ? 'Team' : 'Me'}
                  </button>
                ))}
              </div>
            )}
            <div className="flex rounded-lg bg-slate-100 p-0.5">
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  onClick={() => setRangeKey(r.key)}
                  className={cx(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition',
                    rangeKey === r.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </>
        }
      />

      <div className="space-y-5 p-4 sm:p-6">
        {error && <Alert tone="error">{error}</Alert>}
        {sweepMsg && <Alert tone="info">{sweepMsg}</Alert>}

        {loading ? (
          <LoadingBlock />
        ) : (
          <>
            {/* --- headline KPIs --- */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard
                label="Dials"
                value={num(kpi?.dials)}
                sub={`${num(kpi?.unique_companies)} companies touched`}
                target={targets ? `${num(targets.dials)} target` : undefined}
                progress={targets?.dials ? ((kpi?.dials ?? 0) / targets.dials) * 100 : undefined}
              />
              <StatCard
                label="Decision makers reached"
                value={num(kpi?.dm_reached)}
                sub={`${pct(kpi?.connect_rate)} connect rate`}
                target={targets ? `${num(targets.contacts)} target` : undefined}
                progress={targets?.contacts ? ((kpi?.dm_reached ?? 0) / targets.contacts) * 100 : undefined}
                tone="accent"
              />
              <StatCard
                label="Quotes sent"
                value={num(kpi?.quotes_sent)}
                sub={`${money(kpi?.quoted_value)} quoted`}
                target={targets ? `${num(targets.quotes)} target` : undefined}
                progress={targets?.quotes ? ((kpi?.quotes_sent ?? 0) / targets.quotes) * 100 : undefined}
                tone="accent"
              />
              <StatCard
                label="Revenue won"
                value={money(kpi?.revenue_won)}
                sub={`${num(kpi?.wins)} won · ${pct(kpi?.win_rate)} win rate`}
                tone="emerald"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Callbacks booked" value={num(kpi?.callbacks_booked)} />
              <StatCard label="New leads added" value={num(kpi?.new_leads)} />
              <StatCard label="Due today or overdue" value={num(followUps.length)} />
              <StatCard
                label="Stale leads"
                value={num(kpi?.stale_leads)}
                sub="Untouched past the nurture cut-off"
              />
            </div>

            {(kpi?.stale_leads ?? 0) > 0 && (
              <Card className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-amber-400 p-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-500" />
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {num(kpi?.stale_leads)} lead{kpi?.stale_leads === 1 ? '' : 's'} have gone cold
                    </p>
                    <p className="text-xs text-slate-500">
                      Move them to Nurture so the active pipeline stays honest.
                    </p>
                  </div>
                </div>
                <Button variant="secondary" size="sm" loading={sweeping} onClick={sweepStale}>
                  Move to Nurture
                </Button>
              </Card>
            )}

            {/* --- activity chart --- */}
            <Card>
              <CardHeader
                title="Daily activity"
                subtitle="Dials and decision makers reached against quotes and wins"
              />
              <div className="h-72 p-4">
                {chartData.length === 0 ? (
                  <EmptyState title="No activity in this range" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }}
                        cursor={{ fill: '#f1f5f9' }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="Dials" fill="#b0c9ee" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Reached DM" fill="#0b3c7a" radius={[3, 3, 0, 0]} />
                      <Line type="monotone" dataKey="Quotes sent" stroke="#f47b20" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="Wins" stroke="#059669" strokeWidth={2} dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <div className="grid gap-5 xl:grid-cols-2">
              {/* --- leaderboard --- */}
              <Card>
                <CardHeader
                  title={<span className="flex items-center gap-2"><Trophy className="size-4 text-accent-500" /> Leaderboard</span>}
                  subtitle={range.label}
                />
                {board.length === 0 ? (
                  <EmptyState title="No reps yet" message="Team members appear here once they sign up." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 text-left font-medium">Rep</th>
                          <th className="px-3 py-2.5 text-right font-medium">Dials</th>
                          <th className="px-3 py-2.5 text-right font-medium">Reached</th>
                          <th className="px-3 py-2.5 text-right font-medium">Conn.</th>
                          <th className="px-3 py-2.5 text-right font-medium">Quotes</th>
                          <th className="px-4 py-2.5 text-right font-medium">Won</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {board.map((r) => (
                          <tr key={r.user_id} className={cx(r.user_id === profile?.id && 'bg-brand-50/50')}>
                            <td className="px-4 py-2.5 font-medium text-slate-800">
                              {r.full_name ?? '—'}
                              {r.user_id === profile?.id && (
                                <span className="ml-1.5 text-xs font-normal text-brand-600">you</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular text-slate-700">
                              {num(r.dials)}
                              <span className="text-xs text-slate-400">/{num(r.target_dials)}</span>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular text-slate-700">{num(r.dm_reached)}</td>
                            <td className="px-3 py-2.5 text-right tabular text-slate-700">{pct(r.connect_rate)}</td>
                            <td className="px-3 py-2.5 text-right tabular text-slate-700">
                              {num(r.quotes_sent)}
                              <span className="text-xs text-slate-400">/{num(r.target_quotes)}</span>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular font-medium text-slate-900">
                              {money(r.revenue_won)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              {/* --- follow-ups --- */}
              <Card>
                <CardHeader
                  title={<span className="flex items-center gap-2"><PhoneCall className="size-4 text-brand-600" /> Call these next</span>}
                  subtitle="Callbacks due today or already overdue"
                  action={<Link to="/leads" className="text-xs font-medium text-brand-700 hover:underline">All leads</Link>}
                />
                {followUps.length === 0 ? (
                  <EmptyState title="Nothing due" message="No callbacks are outstanding. Work the New column." />
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {followUps.map((l) => (
                      <li key={l.id}>
                        <Link
                          to={`/leads/${l.id}`}
                          className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-slate-50"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900">{l.company_name}</p>
                            <p className="truncate text-xs text-slate-500">
                              {[l.contact_name, l.phone].filter(Boolean).join(' · ') || 'No contact details'}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className={cx(
                              'rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
                              LEAD_STATUS_STYLE[l.status],
                            )}>
                              {LEAD_STATUS_LABEL[l.status]}
                            </span>
                            <span className="hidden text-xs text-slate-500 sm:block">
                              {shortDate(l.next_action_date)}
                            </span>
                            <ArrowRight className="size-4 text-slate-300" />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </>
        )}
      </div>
    </>
  )
}

function greeting() {
  const h = new Date().getHours()
  if (h < 12) return 'morning'
  if (h < 18) return 'afternoon'
  return 'evening'
}
