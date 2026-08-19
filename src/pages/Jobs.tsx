import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { endOfMonth, startOfMonth } from 'date-fns'
import { Truck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { Fulfilment, Job, JobStatus, Lead, Quote } from '../lib/types'
import {
  FULFILMENTS, FULFILMENT_LABEL, JOB_STATUSES, JOB_STATUS_LABEL, JOB_STATUS_STYLE, VEHICLE_LABEL,
} from '../lib/constants'
import {
  Alert, Badge, Button, Card, CardHeader, EmptyState, Input, LoadingBlock, PageHeader,
  Select, StatCard, cx,
} from '../components/ui'
import JobForm from '../components/JobForm'
import { isoDate, money, moneyExact, num, pct, shortDate } from '../lib/format'

export default function Jobs() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [leads, setLeads] = useState<Record<string, Lead>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [from, setFrom] = useState(isoDate(startOfMonth(new Date())))
  const [to, setTo] = useState(isoDate(endOfMonth(new Date())))
  const [fulfilment, setFulfilment] = useState<Fulfilment | 'all'>('all')
  const [status, setStatus] = useState<JobStatus | 'all'>('all')

  const [editing, setEditing] = useState<Job | null>(null)
  const [quotesForLead, setQuotesForLead] = useState<Quote[]>([])

  const load = useCallback(async () => {
    setLoading(true); setError(null)

    let q = supabase
      .from('jobs').select('*')
      .gte('job_date', from).lte('job_date', to)
      .order('job_date', { ascending: false })
      .limit(1000)

    if (fulfilment !== 'all') q = q.eq('fulfilment', fulfilment)
    if (status !== 'all') q = q.eq('status', status)

    const { data, error } = await q
    if (error) setError(error.message)
    const rows = (data as Job[]) ?? []
    setJobs(rows)

    const ids = [...new Set(rows.map((r) => r.lead_id))]
    if (ids.length) {
      const { data: leadRows } = await supabase.from('leads').select('*').in('id', ids)
      const map: Record<string, Lead> = {}
      for (const l of ((leadRows as Lead[]) ?? [])) map[l.id] = l
      setLeads(map)
    } else {
      setLeads({})
    }
    setLoading(false)
  }, [from, to, fulfilment, status])

  useEffect(() => { void load() }, [load])

  const stats = useMemo(() => {
    const live = jobs.filter((j) => j.status !== 'cancelled')
    const revenue = live.reduce((s, j) => s + Number(j.rate_charged), 0)
    const cost = live.reduce((s, j) => s + Number(j.rate_paid), 0)
    return {
      count: live.length,
      own: live.filter((j) => j.fulfilment === 'own_fleet').length,
      subbed: live.filter((j) => j.fulfilment === 'subcontract').length,
      revenue,
      cost,
      margin: revenue - cost,
      marginPct: revenue > 0 ? ((revenue - cost) / revenue) * 100 : 0,
      unpaid: live.filter((j) => j.invoice_raised && !j.paid).reduce((s, j) => s + Number(j.rate_charged), 0),
    }
  }, [jobs])

  async function openEdit(job: Job) {
    const { data } = await supabase.from('quotes').select('*').eq('lead_id', job.lead_id)
    setQuotesForLead((data as Quote[]) ?? [])
    setEditing(job)
  }

  /** Inline tick-box updates for the admin flags — no modal needed. */
  async function toggle(job: Job, field: 'pod_received' | 'invoice_raised' | 'paid') {
    const next = !job[field]
    setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, [field]: next } : j)))
    const { error } = await supabase.from('jobs').update({ [field]: next }).eq('id', job.id)
    if (error) { setError(error.message); void load() }
  }

  return (
    <>
      <PageHeader title="Jobs" subtitle="Won work — own fleet and subcontracted" />

      <div className="space-y-5 p-4 sm:p-6">
        {error && <Alert tone="error">{error}</Alert>}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Jobs"
            value={num(stats.count)}
            sub={`${stats.own} own fleet · ${stats.subbed} subbed`}
          />
          <StatCard label="Revenue" value={money(stats.revenue)} />
          <StatCard
            label="Margin"
            value={money(stats.margin)}
            sub={`${pct(stats.marginPct)} · ${money(stats.cost)} paid out`}
            tone="emerald"
          />
          <StatCard label="Invoiced, unpaid" value={money(stats.unpaid)} tone="accent" />
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-slate-600">
            From
            <Input type="date" className="mt-1" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            To
            <Input type="date" className="mt-1" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <Select className="w-auto" value={fulfilment} onChange={(e) => setFulfilment(e.target.value as Fulfilment | 'all')}>
            <option value="all">Own fleet &amp; subbed</option>
            {FULFILMENTS.map((f) => <option key={f} value={f}>{FULFILMENT_LABEL[f]}</option>)}
          </Select>
          <Select className="w-auto" value={status} onChange={(e) => setStatus(e.target.value as JobStatus | 'all')}>
            <option value="all">All statuses</option>
            {JOB_STATUSES.map((s) => <option key={s} value={s}>{JOB_STATUS_LABEL[s]}</option>)}
          </Select>
        </div>

        <Card>
          <CardHeader title="Job list" subtitle="Click a row to edit. Tick the admin boxes inline." />
          {loading ? (
            <LoadingBlock />
          ) : jobs.length === 0 ? (
            <EmptyState
              icon={<Truck className="size-10" />}
              title="No jobs in this period"
              message="Jobs are booked from a won lead's page."
              action={<Link to="/leads"><Button variant="secondary">Go to leads</Button></Link>}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Job</th>
                    <th className="px-3 py-2.5 text-left font-medium">Customer</th>
                    <th className="hidden px-3 py-2.5 text-left font-medium lg:table-cell">Lane</th>
                    <th className="px-3 py-2.5 text-left font-medium">Run by</th>
                    <th className="px-3 py-2.5 text-right font-medium">Charged</th>
                    <th className="px-3 py-2.5 text-right font-medium">Margin</th>
                    <th className="px-3 py-2.5 text-center font-medium">POD / Inv / Paid</th>
                    <th className="px-4 py-2.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jobs.map((j) => {
                    const lead = leads[j.lead_id]
                    return (
                      <tr key={j.id} className="transition hover:bg-slate-50">
                        <td className="cursor-pointer px-4 py-3" onClick={() => openEdit(j)}>
                          <p className="font-medium text-slate-900">{j.job_ref}</p>
                          <p className="text-xs text-slate-500">
                            {shortDate(j.job_date)}
                            {j.type === 'recurring' && <span className="ml-1 text-brand-600">· recurring</span>}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          {lead ? (
                            <Link to={`/leads/${lead.id}`} className="font-medium text-brand-700 hover:underline">
                              {lead.company_name}
                            </Link>
                          ) : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="hidden cursor-pointer px-3 py-3 text-slate-600 lg:table-cell" onClick={() => openEdit(j)}>
                          {[j.collection_postcode, j.delivery_postcode].filter(Boolean).join(' → ') || '—'}
                          {j.vehicle && <p className="text-xs text-slate-500">{VEHICLE_LABEL[j.vehicle]}</p>}
                        </td>
                        <td className="cursor-pointer px-3 py-3" onClick={() => openEdit(j)}>
                          <span className={cx(
                            'inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
                            j.fulfilment === 'own_fleet'
                              ? 'bg-brand-50 text-brand-800 ring-brand-200'
                              : 'bg-accent-50 text-accent-700 ring-accent-200',
                          )}>
                            {FULFILMENT_LABEL[j.fulfilment]}
                          </span>
                          {j.carrier_name && <p className="mt-0.5 text-xs text-slate-500">{j.carrier_name}</p>}
                        </td>
                        <td className="cursor-pointer px-3 py-3 text-right tabular text-slate-700" onClick={() => openEdit(j)}>
                          {moneyExact(j.rate_charged)}
                          {j.fulfilment === 'subcontract' && (
                            <p className="text-xs text-slate-400">−{moneyExact(j.rate_paid)}</p>
                          )}
                        </td>
                        <td className={cx(
                          'cursor-pointer px-3 py-3 text-right tabular font-medium',
                          Number(j.margin) <= 0 ? 'text-rose-600' : 'text-emerald-700',
                        )} onClick={() => openEdit(j)}>
                          {moneyExact(j.margin)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-center gap-3">
                            {(['pod_received', 'invoice_raised', 'paid'] as const).map((f) => (
                              <input
                                key={f}
                                type="checkbox"
                                checked={j[f]}
                                onChange={() => toggle(j, f)}
                                className="size-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
                                title={f === 'pod_received' ? 'POD received' : f === 'invoice_raised' ? 'Invoiced' : 'Paid'}
                              />
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Badge className={JOB_STATUS_STYLE[j.status]}>{JOB_STATUS_LABEL[j.status]}</Badge>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {editing && (
        <JobForm
          open={Boolean(editing)}
          onClose={() => setEditing(null)}
          leadId={editing.lead_id}
          quotes={quotesForLead}
          job={editing}
          onSaved={load}
        />
      )}
    </>
  )
}
