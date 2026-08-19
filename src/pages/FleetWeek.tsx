import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { addWeeks, endOfWeek, format, parseISO, startOfWeek } from 'date-fns'
import { AlertTriangle, ChevronLeft, ChevronRight, Truck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { FleetDay, Job, Lead, Vehicle } from '../lib/types'
import { FULFILMENT_LABEL, VEHICLE_LABEL } from '../lib/constants'
import {
  Alert, Badge, Button, Card, CardHeader, LoadingBlock, PageHeader, StatCard, cx,
} from '../components/ui'
import { isoDate, money, moneyExact, num, pct } from '../lib/format'

export default function FleetWeek() {
  const [offset, setOffset] = useState(0)
  const [days, setDays] = useState<FleetDay[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [leads, setLeads] = useState<Record<string, Lead>>({})
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const week = useMemo(() => {
    const base = addWeeks(new Date(), offset)
    return {
      from: isoDate(startOfWeek(base, { weekStartsOn: 1 })),
      to: isoDate(endOfWeek(base, { weekStartsOn: 1 })),
    }
  }, [offset])

  const load = useCallback(async () => {
    setLoading(true); setError(null)

    const [fleetRes, jobsRes, vehRes] = await Promise.all([
      supabase.rpc('rpc_fleet_week', { p_from: week.from, p_to: week.to }),
      supabase
        .from('jobs').select('*')
        .gte('job_date', week.from).lte('job_date', week.to)
        .neq('status', 'cancelled')
        .order('job_date'),
      supabase.from('vehicles').select('*').eq('active', true),
    ])

    if (fleetRes.error) setError(fleetRes.error.message)
    setDays((fleetRes.data as FleetDay[]) ?? [])
    const rows = (jobsRes.data as Job[]) ?? []
    setJobs(rows)
    setVehicles((vehRes.data as Vehicle[]) ?? [])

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
  }, [week.from, week.to])

  useEffect(() => { void load() }, [load])

  const capacity = vehicles.length

  const totals = useMemo(() => {
    const own = days.reduce((s, d) => s + Number(d.own_fleet), 0)
    const sub = days.reduce((s, d) => s + Number(d.subcontracted), 0)
    const revenue = days.reduce((s, d) => s + Number(d.revenue), 0)
    const margin = days.reduce((s, d) => s + Number(d.margin), 0)
    return {
      own, sub, total: own + sub, revenue, margin,
      marginPct: revenue > 0 ? (margin / revenue) * 100 : 0,
      // Days where own-fleet demand met or exceeded the vehicles available.
      tightDays: days.filter((d) => capacity > 0 && Number(d.own_fleet) >= capacity).length,
    }
  }, [days, capacity])

  const jobsByDay = useMemo(() => {
    const map: Record<string, Job[]> = {}
    for (const j of jobs) (map[j.job_date] ??= []).push(j)
    return map
  }, [jobs])

  const weekLabel = `${format(parseISO(week.from), 'd MMM')} – ${format(parseISO(week.to), 'd MMM yyyy')}`

  return (
    <>
      <PageHeader
        title="Fleet week"
        subtitle={weekLabel}
        actions={
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" onClick={() => setOffset(offset - 1)} aria-label="Previous week">
              <ChevronLeft className="size-4" />
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setOffset(0)}>This week</Button>
            <Button variant="secondary" size="sm" onClick={() => setOffset(offset + 1)} aria-label="Next week">
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
      />

      <div className="space-y-5 p-4 sm:p-6">
        {error && <Alert tone="error">{error}</Alert>}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Jobs this week"
            value={num(totals.total)}
            sub={`${totals.own} own fleet · ${totals.sub} subbed`}
          />
          <StatCard
            label="Own fleet share"
            value={totals.total ? pct((totals.own / totals.total) * 100) : '—'}
            sub={`${capacity} vehicle${capacity === 1 ? '' : 's'} available`}
          />
          <StatCard label="Revenue" value={money(totals.revenue)} />
          <StatCard label="Margin" value={money(totals.margin)} sub={pct(totals.marginPct)} tone="emerald" />
        </div>

        {totals.tightDays > 0 && (
          <Alert tone="warning">
            <span className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                <strong>{totals.tightDays} day{totals.tightDays === 1 ? '' : 's'}</strong> this week have
                own-fleet work at or beyond your {capacity}-vehicle capacity. Anything else that comes in
                on those days goes to Haulage Exchange.
              </span>
            </span>
          </Alert>
        )}

        {loading ? (
          <LoadingBlock />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {days.map((d) => {
              const dayJobs = jobsByDay[d.day] ?? []
              const own = Number(d.own_fleet)
              const sub = Number(d.subcontracted)
              const tight = capacity > 0 && own >= capacity

              return (
                <Card key={d.day} className={cx('overflow-hidden', tight && 'ring-2 ring-amber-300')}>
                  <div className={cx(
                    'flex items-center justify-between px-4 py-2.5',
                    tight ? 'bg-amber-50' : 'bg-slate-50',
                  )}>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {format(parseISO(d.day), 'EEEE')}
                      </p>
                      <p className="text-xs text-slate-500">{format(parseISO(d.day), 'd MMM')}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold tabular text-slate-900">{own + sub}</p>
                      <p className="text-xs text-slate-500">job{own + sub === 1 ? '' : 's'}</p>
                    </div>
                  </div>

                  {/* capacity bar: filled segments = own fleet used */}
                  {capacity > 0 && (
                    <div className="flex gap-1 px-4 pt-3">
                      {Array.from({ length: capacity }).map((_, i) => (
                        <div
                          key={i}
                          className={cx(
                            'h-1.5 flex-1 rounded-full',
                            i < own ? (tight ? 'bg-amber-500' : 'bg-brand-600') : 'bg-slate-200',
                          )}
                        />
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-3 px-4 py-2 text-xs">
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span className="size-2 rounded-full bg-brand-600" /> {own} own
                    </span>
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span className="size-2 rounded-full bg-accent-500" /> {sub} subbed
                    </span>
                  </div>

                  {dayJobs.length > 0 && (
                    <ul className="divide-y divide-slate-100 border-t border-slate-100">
                      {dayJobs.map((j) => {
                        const lead = leads[j.lead_id]
                        return (
                          <li key={j.id} className="px-4 py-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                {lead ? (
                                  <Link to={`/leads/${lead.id}`} className="block truncate text-sm font-medium text-brand-700 hover:underline">
                                    {lead.company_name}
                                  </Link>
                                ) : (
                                  <span className="text-sm font-medium text-slate-800">{j.job_ref}</span>
                                )}
                                <p className="truncate text-xs text-slate-500">
                                  {[j.collection_postcode, j.delivery_postcode].filter(Boolean).join(' → ') || j.job_ref}
                                </p>
                              </div>
                              <span className={cx(
                                'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset',
                                j.fulfilment === 'own_fleet'
                                  ? 'bg-brand-50 text-brand-800 ring-brand-200'
                                  : 'bg-accent-50 text-accent-700 ring-accent-200',
                              )}>
                                {j.fulfilment === 'own_fleet' ? 'Own' : 'HX'}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-xs">
                              <span className="text-slate-500">
                                {j.vehicle ? VEHICLE_LABEL[j.vehicle] : FULFILMENT_LABEL[j.fulfilment]}
                              </span>
                              <span className={cx(
                                'tabular font-medium',
                                Number(j.margin) <= 0 ? 'text-rose-600' : 'text-emerald-700',
                              )}>
                                {moneyExact(j.margin)}
                              </span>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}

                  {dayJobs.length === 0 && (
                    <p className="px-4 py-6 text-center text-xs text-slate-400">Nothing booked</p>
                  )}
                </Card>
              )
            })}
          </div>
        )}

        <Card>
          <CardHeader
            title="Fleet"
            subtitle="Vehicles counted as capacity. Add or retire them in Settings."
          />
          <div className="flex flex-wrap gap-2 p-4">
            {vehicles.length === 0 ? (
              <p className="text-sm text-slate-500">No active vehicles configured.</p>
            ) : (
              vehicles.map((v) => (
                <Badge key={v.id} className="bg-brand-50 text-brand-800 ring-brand-200">
                  <Truck className="mr-1.5 size-3" />
                  {v.name}{v.registration ? ` · ${v.registration}` : ''}
                </Badge>
              ))
            )}
          </div>
        </Card>
      </div>
    </>
  )
}
