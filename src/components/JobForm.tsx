import { useEffect, useState } from 'react'
import { addDays, addWeeks, format, parseISO, startOfWeek } from 'date-fns'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { Fulfilment, Job, JobStatus, JobType, Quote, Vehicle, VehicleType } from '../lib/types'
import {
  FULFILMENTS, FULFILMENT_LABEL, JOB_STATUSES, JOB_STATUS_LABEL,
  VEHICLE_LABEL, VEHICLE_TYPES,
} from '../lib/constants'
import { Alert, Button, Checkbox, Field, Input, Modal, Select, Textarea, cx } from './ui'
import { moneyExact } from '../lib/format'

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

interface Props {
  open: boolean
  onClose: () => void
  leadId: string
  quotes: Quote[]
  job: Job | null
  onSaved: () => void
}

export default function JobForm({ open, onClose, leadId, quotes, job, onSaved }: Props) {
  const { profile } = useAuth()
  const [vehicles, setVehicles] = useState<Vehicle[]>([])

  const [type, setType] = useState<JobType>('one_off')
  const [jobDate, setJobDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [weeks, setWeeks] = useState('4')
  const [days, setDays] = useState<number[]>([])
  const [quoteId, setQuoteId] = useState('')
  const [collection, setCollection] = useState('')
  const [delivery, setDelivery] = useState('')
  const [description, setDescription] = useState('')
  const [vehicle, setVehicle] = useState<VehicleType | ''>('')
  const [fulfilment, setFulfilment] = useState<Fulfilment>('own_fleet')
  const [vehicleId, setVehicleId] = useState('')
  const [carrier, setCarrier] = useState('')
  const [charged, setCharged] = useState('')
  const [paid, setPaid] = useState('')
  const [status, setStatus] = useState<JobStatus>('planned')
  const [podReceived, setPodReceived] = useState(false)
  const [invoiceRaised, setInvoiceRaised] = useState(false)
  const [isPaid, setIsPaid] = useState(false)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('vehicles').select('*').eq('active', true).order('type')
      .then(({ data }) => setVehicles((data as Vehicle[]) ?? []))
  }, [])

  useEffect(() => {
    if (!open) return
    setError(null)

    if (job) {
      setType(job.type)
      setJobDate(job.job_date)
      setQuoteId(job.quote_id ?? '')
      setCollection(job.collection_postcode ?? '')
      setDelivery(job.delivery_postcode ?? '')
      setDescription(job.description ?? '')
      setVehicle(job.vehicle ?? '')
      setFulfilment(job.fulfilment)
      setVehicleId(job.vehicle_id ?? '')
      setCarrier(job.carrier_name ?? '')
      setCharged(String(job.rate_charged))
      setPaid(String(job.rate_paid))
      setStatus(job.status)
      setPodReceived(job.pod_received)
      setInvoiceRaised(job.invoice_raised)
      setIsPaid(job.paid)
    } else {
      const accepted = quotes.find((q) => q.status === 'accepted')
      setType('one_off')
      setJobDate(format(new Date(), 'yyyy-MM-dd'))
      setWeeks('4')
      setDays([])
      setQuoteId(accepted?.id ?? '')
      setCollection(''); setDelivery(''); setDescription('')
      setVehicle(''); setFulfilment('own_fleet'); setVehicleId(''); setCarrier('')
      setCharged(''); setPaid(''); setStatus('planned')
      setPodReceived(false); setInvoiceRaised(false); setIsPaid(false)
    }
  }, [open, job, quotes])

  /** Every date a recurring booking should create a job row for. */
  function recurringDates(): string[] {
    const start = parseISO(jobDate)
    const weekCount = Math.max(1, Math.min(52, Number(weeks) || 1))
    const chosen = days.length ? days : [(start.getDay() + 6) % 7] // default to the start day
    const weekStart = startOfWeek(start, { weekStartsOn: 1 })
    const out: string[] = []

    for (let w = 0; w < weekCount; w++) {
      for (const d of chosen) {
        const date = addDays(addWeeks(weekStart, w), d)
        if (date >= start) out.push(format(date, 'yyyy-MM-dd'))
      }
    }
    return [...new Set(out)].sort()
  }

  async function save() {
    if (fulfilment === 'subcontract' && !carrier.trim()) {
      setError('Add the carrier name for a subcontracted job.'); return
    }
    setSaving(true); setError(null)

    const base = {
      lead_id: leadId,
      quote_id: quoteId || null,
      created_by: profile!.id,
      collection_postcode: collection || null,
      delivery_postcode: delivery || null,
      description: description || null,
      vehicle: vehicle || null,
      fulfilment,
      vehicle_id: fulfilment === 'own_fleet' ? (vehicleId || null) : null,
      carrier_name: fulfilment === 'subcontract' ? carrier : null,
      rate_charged: Number(charged) || 0,
      rate_paid: fulfilment === 'subcontract' ? (Number(paid) || 0) : 0,
      status,
      pod_received: podReceived,
      invoice_raised: invoiceRaised,
      paid: isPaid,
    }

    if (job) {
      const { error } = await supabase
        .from('jobs')
        .update({ ...base, type, job_date: jobDate })
        .eq('id', job.id)
      setSaving(false)
      if (error) { setError(error.message); return }
    } else if (type === 'recurring') {
      // Materialise one row per date so the fleet week view and margin
      // reporting work off real jobs rather than a recurrence rule.
      const group = crypto.randomUUID()
      const rows = recurringDates().map((d) => ({
        ...base, type: 'recurring' as const, recurrence_group: group, job_date: d,
      }))
      if (!rows.length) { setError('That recurrence produces no dates.'); setSaving(false); return }
      const { error } = await supabase.from('jobs').insert(rows)
      setSaving(false)
      if (error) { setError(error.message); return }
    } else {
      const { error } = await supabase
        .from('jobs')
        .insert({ ...base, type: 'one_off' as const, job_date: jobDate })
      setSaving(false)
      if (error) { setError(error.message); return }
    }

    onSaved()
    onClose()
  }

  const margin = (Number(charged) || 0) - (fulfilment === 'subcontract' ? (Number(paid) || 0) : 0)
  const marginPct = Number(charged) > 0 ? (margin / Number(charged)) * 100 : 0
  const previewCount = !job && type === 'recurring' ? recurringDates().length : 0

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={job ? `Edit ${job.job_ref}` : 'New job'}
      subtitle={job ? undefined : 'Won work — run it on your own fleet or sub it out.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>
            {job ? 'Save changes' : previewCount > 1 ? `Create ${previewCount} jobs` : 'Create job'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}

        <div className="grid gap-3 sm:grid-cols-2">
          {!job && (
            <Field label="Booking type">
              <Select value={type} onChange={(e) => setType(e.target.value as JobType)}>
                <option value="one_off">One-off load</option>
                <option value="recurring">Recurring / contract</option>
              </Select>
            </Field>
          )}
          <Field label={type === 'recurring' && !job ? 'First date' : 'Job date'} required>
            <Input type="date" value={jobDate} onChange={(e) => setJobDate(e.target.value)} />
          </Field>

          {type === 'recurring' && !job && (
            <>
              <Field label="Repeat for (weeks)">
                <Input type="number" min={1} max={52} value={weeks} onChange={(e) => setWeeks(e.target.value)} />
              </Field>
              <Field label="Days of the week" className="sm:col-span-2" hint="Leave empty to repeat weekly on the first date's day.">
                <div className="flex flex-wrap gap-1.5">
                  {DAY_NAMES.map((d, i) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}
                      className={cx(
                        'rounded-lg px-3 py-1.5 text-xs font-medium ring-1 transition',
                        days.includes(i)
                          ? 'bg-brand-700 text-white ring-brand-700'
                          : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50',
                      )}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </Field>
            </>
          )}

          <Field label="Collection postcode">
            <Input value={collection} onChange={(e) => setCollection(e.target.value)} placeholder="WV1 1AA" />
          </Field>
          <Field label="Delivery postcode">
            <Input value={delivery} onChange={(e) => setDelivery(e.target.value)} placeholder="G1 1AA" />
          </Field>

          <Field label="Vehicle type">
            <Select value={vehicle} onChange={(e) => setVehicle(e.target.value as VehicleType | '')}>
              <option value="">Not set</option>
              {VEHICLE_TYPES.map((v) => <option key={v} value={v}>{VEHICLE_LABEL[v]}</option>)}
            </Select>
          </Field>
          <Field label="Against quote">
            <Select value={quoteId} onChange={(e) => setQuoteId(e.target.value)}>
              <option value="">None</option>
              {quotes.map((q) => (
                <option key={q.id} value={q.id}>{q.quote_ref} — {moneyExact(q.total_value)}</option>
              ))}
            </Select>
          </Field>

          <Field label="Description" className="sm:col-span-2">
            <Textarea
              className="min-h-16"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="12 pallets, tail lift required, book in by 10am"
            />
          </Field>
        </div>

        {/* --- fulfilment + money --- */}
        <div className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Fulfilment">
              <Select value={fulfilment} onChange={(e) => setFulfilment(e.target.value as Fulfilment)}>
                {FULFILMENTS.map((f) => <option key={f} value={f}>{FULFILMENT_LABEL[f]}</option>)}
              </Select>
            </Field>

            {fulfilment === 'own_fleet' ? (
              <Field label="Vehicle">
                <Select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                  <option value="">Unassigned</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}{v.registration ? ` (${v.registration})` : ''}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field label="Carrier" required hint="The Haulage Exchange subcontractor.">
                <Input value={carrier} onChange={(e) => setCarrier(e.target.value)} />
              </Field>
            )}

            <Field label="Rate charged to customer (£)">
              <Input type="number" min={0} step="0.01" value={charged} onChange={(e) => setCharged(e.target.value)} />
            </Field>

            {fulfilment === 'subcontract' && (
              <Field label="Rate paid to carrier (£)">
                <Input type="number" min={0} step="0.01" value={paid} onChange={(e) => setPaid(e.target.value)} />
              </Field>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 text-sm">
            <span className="text-slate-600">
              {fulfilment === 'subcontract' ? 'Margin' : 'Revenue'}
              {type === 'recurring' && !job && previewCount > 1 && (
                <span className="text-slate-400"> per job</span>
              )}
            </span>
            <span className={cx(
              'font-semibold tabular',
              fulfilment === 'subcontract' && margin <= 0 ? 'text-rose-600' : 'text-slate-900',
            )}>
              {moneyExact(margin)}
              {fulfilment === 'subcontract' && Number(charged) > 0 && (
                <span className="ml-1.5 text-xs font-normal text-slate-500">{marginPct.toFixed(1)}%</span>
              )}
            </span>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as JobStatus)}>
              {JOB_STATUSES.map((s) => <option key={s} value={s}>{JOB_STATUS_LABEL[s]}</option>)}
            </Select>
          </Field>
          <div className="flex flex-wrap items-center gap-4 pt-5">
            <Checkbox label="POD received" checked={podReceived} onChange={setPodReceived} />
            <Checkbox label="Invoiced" checked={invoiceRaised} onChange={setInvoiceRaised} />
            <Checkbox label="Paid" checked={isPaid} onChange={setIsPaid} />
          </div>
        </div>
      </div>
    </Modal>
  )
}
