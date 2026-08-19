import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, Building2, Download, ExternalLink, FileText, Mail, MapPin, Pencil,
  Phone, PhoneOff, Plus, Trash2, Truck,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type {
  Call, CallOutcome, Job, Lead, LossReason, Profile, Quote, QuoteLine, QuoteStatus,
} from '../lib/types'
import {
  CALL_OUTCOMES, CALL_OUTCOME_LABEL, FULFILMENT_LABEL, JOB_STATUS_LABEL, JOB_STATUS_STYLE,
  LEAD_SOURCE_LABEL, LEAD_STATUSES, LEAD_STATUS_LABEL, LEAD_STATUS_STYLE, LOSS_REASONS,
  LOSS_REASON_LABEL, OUTCOME_TO_STATUS, QUOTE_STATUS_LABEL, QUOTE_STATUS_STYLE,
  QUOTE_TYPE_LABEL, VEHICLE_LABEL,
} from '../lib/constants'
import {
  Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Input, LoadingBlock,
  Modal, PageHeader, Select, Textarea, cx,
} from '../components/ui'
import LeadForm, { type LeadDraft } from '../components/LeadForm'
import QuoteEditor from '../components/QuoteEditor'
import JobForm from '../components/JobForm'
import { dateTime, isoDate, money, moneyExact, shortDate } from '../lib/format'

export default function LeadDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { profile, settings, isManager } = useAuth()

  const [lead, setLead] = useState<Lead | null>(null)
  const [calls, setCalls] = useState<Call[]>([])
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [reps, setReps] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // call logger
  const [callNotes, setCallNotes] = useState('')
  const [callbackDate, setCallbackDate] = useState('')
  const [logging, setLogging] = useState<CallOutcome | null>(null)

  // modals
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<LeadDraft | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [quoteEditorOpen, setQuoteEditorOpen] = useState(false)
  const [activeQuote, setActiveQuote] = useState<Quote | null>(null)
  const [jobFormOpen, setJobFormOpen] = useState(false)
  const [activeJob, setActiveJob] = useState<Job | null>(null)
  const [decidingQuote, setDecidingQuote] = useState<Quote | null>(null)
  const [lossReason, setLossReason] = useState<LossReason>('price')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    setLoading(true); setError(null)

    const [leadRes, callsRes, quotesRes, jobsRes, repsRes] = await Promise.all([
      supabase.from('leads').select('*').eq('id', id).maybeSingle(),
      supabase.from('calls').select('*').eq('lead_id', id).order('created_at', { ascending: false }),
      supabase.from('quotes').select('*').eq('lead_id', id).order('created_at', { ascending: false }),
      supabase.from('jobs').select('*').eq('lead_id', id).order('job_date', { ascending: false }),
      supabase.from('profiles').select('*').eq('active', true).order('full_name'),
    ])

    if (leadRes.error) setError(leadRes.error.message)
    setLead((leadRes.data as Lead) ?? null)
    setCalls((callsRes.data as Call[]) ?? [])
    setQuotes((quotesRes.data as Quote[]) ?? [])
    setJobs((jobsRes.data as Job[]) ?? [])
    setReps((repsRes.data as Profile[]) ?? [])
    setLoading(false)
  }, [id])

  useEffect(() => { void load() }, [load])

  /* ------------------------- call logging ------------------------- */

  async function logCall(outcome: CallOutcome) {
    if (!lead || !profile) return

    // A callback with no date would silently drop off the follow-up list.
    if (outcome === 'call_back' && !callbackDate) {
      setError('Pick a callback date first.')
      return
    }

    setLogging(outcome); setError(null)

    const { error: callError } = await supabase.from('calls').insert({
      lead_id: lead.id,
      user_id: profile.id,
      outcome,
      callback_date: outcome === 'call_back' ? callbackDate : null,
      notes: callNotes.trim() || null,
    })

    if (callError) { setError(callError.message); setLogging(null); return }

    // Advance the pipeline to match what just happened on the phone.
    const nextStatus = OUTCOME_TO_STATUS[outcome]
    const patch: Partial<Lead> = {}
    if (nextStatus && nextStatus !== lead.status) {
      // Never drag a lead backwards out of a later stage.
      const rank = (s: string) => LEAD_STATUSES.indexOf(s as never)
      if (outcome === 'not_interested' || outcome === 'won' || rank(nextStatus) > rank(lead.status)) {
        patch.status = nextStatus
      }
    }
    if (outcome === 'call_back') patch.next_action_date = callbackDate
    if (outcome === 'wrong_number') patch.do_not_call = true
    if (outcome === 'not_interested') patch.lost_reason = lead.lost_reason ?? 'timing'

    if (Object.keys(patch).length) {
      await supabase.from('leads').update(patch).eq('id', lead.id)
    }

    setCallNotes(''); setCallbackDate(''); setLogging(null)
    void load()
  }

  /* --------------------------- lead edit -------------------------- */

  function openEdit() {
    if (!lead) return
    setDraft({ ...lead })
    setEditing(true)
  }

  async function saveEdit() {
    if (!draft || !lead) return
    setSavingEdit(true)
    const { id: _id, created_at: _c, updated_at: _u, last_activity_at: _l, ...patch } = draft as Lead
    const { error } = await supabase.from('leads').update(patch).eq('id', lead.id)
    setSavingEdit(false)
    if (error) { setError(error.message); return }
    setEditing(false)
    void load()
  }

  async function setStatus(status: Lead['status']) {
    if (!lead) return
    await supabase.from('leads').update({ status }).eq('id', lead.id)
    void load()
  }

  async function deleteLead() {
    if (!lead) return
    if (jobs.length) {
      setError('This lead has jobs against it. Cancel or reassign those first.')
      setConfirmDelete(false)
      return
    }
    const { error } = await supabase.from('leads').delete().eq('id', lead.id)
    if (error) { setError(error.message); setConfirmDelete(false); return }
    navigate('/leads')
  }

  /* --------------------------- quotes ----------------------------- */

  async function markQuote(quote: Quote, status: QuoteStatus, reason?: LossReason) {
    const patch: Partial<Quote> = { status }
    if (status === 'sent') patch.sent_at = new Date().toISOString()
    if (status === 'accepted' || status === 'lost') patch.decided_at = new Date().toISOString()
    if (status === 'lost') patch.lost_reason = reason ?? 'price'

    const { error } = await supabase.from('quotes').update(patch).eq('id', quote.id)
    if (error) { setError(error.message); return }

    // Keep the lead's pipeline stage honest about what happened to the quote.
    if (lead) {
      if (status === 'sent' && !['won', 'lost'].includes(lead.status)) {
        await supabase.from('leads').update({ status: 'quoted' }).eq('id', lead.id)
      }
      if (status === 'accepted') {
        await supabase.from('leads').update({ status: 'won' }).eq('id', lead.id)
      }
      if (status === 'lost') {
        await supabase.from('leads').update({ status: 'lost', lost_reason: reason ?? 'price' }).eq('id', lead.id)
      }
    }
    setDecidingQuote(null)
    void load()
  }

  async function downloadQuote(quote: Quote) {
    if (!lead || !settings) return
    const { data, error } = await supabase
      .from('quote_lines').select('*').eq('quote_id', quote.id).order('position')
    if (error) { setError(error.message); return }

    const rep = reps.find((r) => r.id === quote.user_id)
    // Loaded on demand — jsPDF is large and most sessions never generate a PDF.
    const { generateQuotePdf } = await import('../lib/pdf')
    generateQuotePdf(
      quote,
      (data as QuoteLine[]) ?? [],
      lead,
      settings,
      rep?.full_name ?? profile?.full_name ?? '',
    )
  }

  async function deleteQuote(quote: Quote) {
    await supabase.from('quotes').delete().eq('id', quote.id)
    void load()
  }

  /* ---------------------------- derived --------------------------- */

  const jobTotals = useMemo(() => {
    const live = jobs.filter((j) => j.status !== 'cancelled')
    return {
      count: live.length,
      revenue: live.reduce((s, j) => s + Number(j.rate_charged), 0),
      margin: live.reduce((s, j) => s + Number(j.margin), 0),
      subbed: live.filter((j) => j.fulfilment === 'subcontract').length,
    }
  }, [jobs])

  const owner = reps.find((r) => r.id === lead?.owner_id)

  if (loading) return <LoadingBlock />
  if (!lead) {
    return (
      <EmptyState
        title="Lead not found"
        message="It may have been deleted, or it belongs to another rep."
        action={<Link to="/leads"><Button variant="secondary">Back to leads</Button></Link>}
      />
    )
  }

  return (
    <>
      <PageHeader
        title={lead.company_name}
        subtitle={[owner?.full_name && `Owned by ${owner.full_name}`, LEAD_SOURCE_LABEL[lead.source]]
          .filter(Boolean).join(' · ')}
        actions={
          <>
            <Link to="/leads">
              <Button variant="ghost" size="md"><ArrowLeft className="size-4" /> Leads</Button>
            </Link>
            <Button variant="secondary" onClick={openEdit}><Pencil className="size-4" /> Edit</Button>
            <Button variant="secondary" onClick={() => { setActiveQuote(null); setQuoteEditorOpen(true) }}>
              <FileText className="size-4" /> New quote
            </Button>
            <Button onClick={() => { setActiveJob(null); setJobFormOpen(true) }}>
              <Truck className="size-4" /> New job
            </Button>
          </>
        }
      />

      <div className="space-y-5 p-4 sm:p-6">
        {error && <Alert tone="error">{error}</Alert>}
        {lead.do_not_call && (
          <Alert tone="warning">
            <span className="flex items-center gap-2">
              <PhoneOff className="size-4" /> Marked <strong>do not call</strong> — leave this one alone.
            </span>
          </Alert>
        )}

        {/* status strip */}
        <div className="flex flex-wrap items-center gap-1.5">
          {LEAD_STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={cx(
                'rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset transition',
                lead.status === s
                  ? LEAD_STATUS_STYLE[s] + ' ring-2'
                  : 'bg-white text-slate-500 ring-slate-200 hover:bg-slate-50',
              )}
            >
              {LEAD_STATUS_LABEL[s]}
            </button>
          ))}
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          {/* ---------------- left: calling ---------------- */}
          <div className="space-y-5 lg:col-span-2">
            <Card>
              <CardHeader
                title="Log a call"
                subtitle="Tap the outcome — notes and callback date are optional extras."
              />
              <div className="space-y-3 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Notes (optional)" className="sm:col-span-2">
                    <Textarea
                      className="min-h-16"
                      value={callNotes}
                      onChange={(e) => setCallNotes(e.target.value)}
                      placeholder="Spoke to Dave — uses 3 pallets a week to Glasgow, unhappy with current carrier's PODs."
                    />
                  </Field>
                  <Field label="Callback date" hint="Required if you pick 'Call back'.">
                    <Input
                      type="date"
                      min={isoDate(new Date())}
                      value={callbackDate}
                      onChange={(e) => setCallbackDate(e.target.value)}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {CALL_OUTCOMES.map((o) => (
                    <Button
                      key={o}
                      variant={o === 'won' ? 'accent' : o === 'not_interested' ? 'secondary' : 'secondary'}
                      loading={logging === o}
                      disabled={logging !== null || lead.do_not_call}
                      onClick={() => logCall(o)}
                      className="justify-center"
                    >
                      {CALL_OUTCOME_LABEL[o]}
                    </Button>
                  ))}
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader title="Call history" subtitle={`${calls.length} logged`} />
              {calls.length === 0 ? (
                <EmptyState icon={<Phone className="size-8" />} title="No calls yet" />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {calls.map((c) => {
                    const rep = reps.find((r) => r.id === c.user_id)
                    return (
                      <li key={c.id} className="flex gap-3 px-4 py-3">
                        <div className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-400" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-slate-900">
                              {CALL_OUTCOME_LABEL[c.outcome]}
                            </span>
                            {c.callback_date && (
                              <Badge className="bg-sky-50 text-sky-800 ring-sky-200">
                                Callback {shortDate(c.callback_date)}
                              </Badge>
                            )}
                          </div>
                          {c.notes && <p className="mt-0.5 text-sm text-slate-600">{c.notes}</p>}
                          <p className="mt-0.5 text-xs text-slate-400">
                            {dateTime(c.created_at)} · {rep?.full_name ?? 'Unknown'}
                          </p>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>
          </div>

          {/* ---------------- right: the record ---------------- */}
          <div className="space-y-5">
            <Card>
              <CardHeader title="Company" />
              <dl className="divide-y divide-slate-100 text-sm">
                <Row label="Contact" value={
                  lead.contact_name
                    ? `${lead.contact_name}${lead.contact_title ? `, ${lead.contact_title}` : ''}`
                    : null
                } />
                <Row label="Phone" value={lead.phone} href={lead.phone ? `tel:${lead.phone}` : undefined} icon={<Phone className="size-3.5" />} />
                <Row label="Mobile" value={lead.mobile} href={lead.mobile ? `tel:${lead.mobile}` : undefined} />
                <Row label="Email" value={lead.email} href={lead.email ? `mailto:${lead.email}` : undefined} icon={<Mail className="size-3.5" />} />
                <Row label="Website" value={lead.website} href={lead.website ?? undefined} external icon={<ExternalLink className="size-3.5" />} />
                <Row label="Address" value={[lead.address, lead.city, lead.postcode].filter(Boolean).join(', ')} icon={<MapPin className="size-3.5" />} />
                <Row label="Next action" value={shortDate(lead.next_action_date)} />
                <Row label="Last touch" value={dateTime(lead.last_activity_at)} />
              </dl>
            </Card>

            <Card>
              <CardHeader title="Freight profile" />
              <dl className="divide-y divide-slate-100 text-sm">
                <Row label="Goods" value={lead.goods_type} />
                <Row label="Loads / week" value={lead.loads_per_week ? String(lead.loads_per_week) : null} />
                <Row label="Collection area" value={lead.collection_area} />
                <Row label="Lanes" value={lead.delivery_lanes} />
                <Row
                  label="Vehicles"
                  value={lead.vehicle_needed?.length ? lead.vehicle_needed.map((v) => VEHICLE_LABEL[v]).join(', ') : null}
                />
                <Row
                  label="Requirements"
                  value={[lead.tail_lift_required && 'Tail lift', lead.adr_required && 'ADR']
                    .filter(Boolean).join(', ') || null}
                />
                <Row label="Current haulier" value={lead.current_haulier} />
                <Row label="Contract ends" value={shortDate(lead.contract_end_date)} />
              </dl>
            </Card>

            {lead.notes && (
              <Card>
                <CardHeader title="Notes" />
                <p className="whitespace-pre-wrap px-4 py-3 text-sm text-slate-600">{lead.notes}</p>
              </Card>
            )}

            {(isManager || lead.owner_id === profile?.id) && (
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} className="text-rose-600 hover:bg-rose-50">
                <Trash2 className="size-4" /> Delete lead
              </Button>
            )}
          </div>
        </div>

        {/* ---------------- quotes ---------------- */}
        <Card>
          <CardHeader
            title="Quotes"
            subtitle={quotes.length ? `${quotes.length} on this lead` : undefined}
            action={
              <Button size="sm" variant="secondary" onClick={() => { setActiveQuote(null); setQuoteEditorOpen(true) }}>
                <Plus className="size-3.5" /> New quote
              </Button>
            }
          />
          {quotes.length === 0 ? (
            <EmptyState icon={<FileText className="size-8" />} title="No quotes yet" message="Quote the lane once you know the volume." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Ref</th>
                    <th className="px-3 py-2.5 text-left font-medium">Basis</th>
                    <th className="px-3 py-2.5 text-left font-medium">Status</th>
                    <th className="px-3 py-2.5 text-right font-medium">Value</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {quotes.map((q) => (
                    <tr key={q.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{q.quote_ref}</p>
                        <p className="text-xs text-slate-500">
                          {q.sent_at ? `Sent ${shortDate(q.sent_at)}` : `Created ${shortDate(q.created_at)}`}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{QUOTE_TYPE_LABEL[q.type]}</td>
                      <td className="px-3 py-3">
                        <Badge className={QUOTE_STATUS_STYLE[q.status]}>{QUOTE_STATUS_LABEL[q.status]}</Badge>
                        {q.status === 'lost' && q.lost_reason && (
                          <p className="mt-0.5 text-xs text-slate-500">{LOSS_REASON_LABEL[q.lost_reason]}</p>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-medium tabular text-slate-900">
                        {moneyExact(q.total_value)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button size="sm" variant="ghost" onClick={() => downloadQuote(q)} title="Download PDF">
                            <Download className="size-3.5" /> PDF
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => { setActiveQuote(q); setQuoteEditorOpen(true) }}>
                            Edit
                          </Button>
                          {q.status === 'draft' && (
                            <Button size="sm" variant="secondary" onClick={() => markQuote(q, 'sent')}>Mark sent</Button>
                          )}
                          {q.status === 'sent' && (
                            <>
                              <Button size="sm" variant="accent" onClick={() => markQuote(q, 'accepted')}>Won</Button>
                              <Button size="sm" variant="secondary" onClick={() => { setDecidingQuote(q); setLossReason('price') }}>
                                Lost
                              </Button>
                            </>
                          )}
                          {q.status === 'draft' && (
                            <Button size="sm" variant="ghost" className="text-rose-600" onClick={() => deleteQuote(q)}>
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* ---------------- jobs ---------------- */}
        <Card>
          <CardHeader
            title="Jobs"
            subtitle={
              jobTotals.count
                ? `${jobTotals.count} live · ${money(jobTotals.revenue)} revenue · ${money(jobTotals.margin)} margin · ${jobTotals.subbed} subbed out`
                : undefined
            }
            action={
              <Button size="sm" variant="secondary" onClick={() => { setActiveJob(null); setJobFormOpen(true) }}>
                <Plus className="size-3.5" /> New job
              </Button>
            }
          />
          {jobs.length === 0 ? (
            <EmptyState icon={<Truck className="size-8" />} title="No jobs booked" message="Once they're a customer, book the work here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Ref / date</th>
                    <th className="px-3 py-2.5 text-left font-medium">Lane</th>
                    <th className="px-3 py-2.5 text-left font-medium">Run by</th>
                    <th className="px-3 py-2.5 text-right font-medium">Charged</th>
                    <th className="px-3 py-2.5 text-right font-medium">Margin</th>
                    <th className="px-4 py-2.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jobs.map((j) => (
                    <tr
                      key={j.id}
                      onClick={() => { setActiveJob(j); setJobFormOpen(true) }}
                      className="cursor-pointer transition hover:bg-slate-50"
                    >
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{j.job_ref}</p>
                        <p className="text-xs text-slate-500">{shortDate(j.job_date)}</p>
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {[j.collection_postcode, j.delivery_postcode].filter(Boolean).join(' → ') || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-slate-800">{FULFILMENT_LABEL[j.fulfilment]}</p>
                        {j.carrier_name && <p className="text-xs text-slate-500">{j.carrier_name}</p>}
                      </td>
                      <td className="px-3 py-3 text-right tabular text-slate-700">{moneyExact(j.rate_charged)}</td>
                      <td className={cx(
                        'px-3 py-3 text-right tabular font-medium',
                        Number(j.margin) <= 0 ? 'text-rose-600' : 'text-emerald-700',
                      )}>
                        {moneyExact(j.margin)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Badge className={JOB_STATUS_STYLE[j.status]}>{JOB_STATUS_LABEL[j.status]}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* ---------------- modals ---------------- */}
      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title="Edit lead"
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
            <Button onClick={saveEdit} loading={savingEdit}>Save</Button>
          </>
        }
      >
        {draft && <LeadForm value={draft} onChange={setDraft} reps={reps} canAssign={isManager} />}
      </Modal>

      <QuoteEditor
        open={quoteEditorOpen}
        onClose={() => setQuoteEditorOpen(false)}
        leadId={lead.id}
        quote={activeQuote}
        onSaved={load}
      />

      <JobForm
        open={jobFormOpen}
        onClose={() => setJobFormOpen(false)}
        leadId={lead.id}
        quotes={quotes}
        job={activeJob}
        onSaved={load}
      />

      <Modal
        open={Boolean(decidingQuote)}
        onClose={() => setDecidingQuote(null)}
        title="Why was it lost?"
        subtitle="This feeds the loss-reason breakdown on the Quotes page."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDecidingQuote(null)}>Cancel</Button>
            <Button onClick={() => decidingQuote && markQuote(decidingQuote, 'lost', lossReason)}>
              Mark lost
            </Button>
          </>
        }
      >
        <Field label="Loss reason">
          <Select value={lossReason} onChange={(e) => setLossReason(e.target.value as LossReason)}>
            {LOSS_REASONS.map((r) => <option key={r} value={r}>{LOSS_REASON_LABEL[r]}</option>)}
          </Select>
        </Field>
      </Modal>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this lead?"
        subtitle="Calls and quotes attached to it are deleted too. This cannot be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="danger" onClick={deleteLead}>Delete</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          <Building2 className="mr-1.5 inline size-4 text-slate-400" />
          {lead.company_name} — {calls.length} call{calls.length === 1 ? '' : 's'} and {quotes.length} quote
          {quotes.length === 1 ? '' : 's'} will go with it.
        </p>
      </Modal>
    </>
  )
}

function Row({ label, value, href, external, icon }: {
  label: string
  value?: string | null
  href?: string
  external?: boolean
  icon?: React.ReactNode
}) {
  if (!value || value === '—') {
    return (
      <div className="flex justify-between gap-4 px-4 py-2.5">
        <dt className="text-slate-500">{label}</dt>
        <dd className="text-slate-400">—</dd>
      </div>
    )
  }
  return (
    <div className="flex justify-between gap-4 px-4 py-2.5">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 text-right text-slate-800">
        {href ? (
          <a
            href={external && !/^https?:\/\//i.test(href) ? `https://${href}` : href}
            target={external ? '_blank' : undefined}
            rel={external ? 'noreferrer' : undefined}
            className="inline-flex items-center gap-1.5 break-all font-medium text-brand-700 hover:underline"
          >
            {icon}{value}
          </a>
        ) : (
          <span className="break-words">{value}</span>
        )}
      </dd>
    </div>
  )
}
