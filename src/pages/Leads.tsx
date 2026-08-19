import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Building2, PhoneOff, Plus, Search, Upload } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { Lead, LeadStatus, Profile } from '../lib/types'
import {
  LEAD_STATUSES, LEAD_STATUS_LABEL, LEAD_STATUS_STYLE, LEAD_SOURCE_LABEL, VEHICLE_LABEL,
} from '../lib/constants'
import {
  Alert, Button, Card, EmptyState, Input, LoadingBlock, Modal, PageHeader, Select, cx,
} from '../components/ui'
import LeadForm, { emptyLead, type LeadDraft } from '../components/LeadForm'
import { daysSince, shortDate } from '../lib/format'

const PAGE_SIZE = 250

export default function Leads() {
  const { profile, isManager, settings } = useAuth()
  const navigate = useNavigate()

  const [leads, setLeads] = useState<Lead[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [reps, setReps] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<LeadStatus | 'all'>('all')
  const [owner, setOwner] = useState<string>('all')
  const [sort, setSort] = useState<'recent' | 'oldest_touch' | 'company'>('recent')

  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<LeadDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('profiles').select('*').eq('active', true).order('full_name')
      .then(({ data }) => setReps((data as Profile[]) ?? []))
  }, [])

  const load = useCallback(async () => {
    setLoading(true); setError(null)

    let q = supabase.from('leads').select('*')
    if (status !== 'all') q = q.eq('status', status)
    if (owner !== 'all') q = q.eq('owner_id', owner)
    if (search.trim()) {
      const s = `%${search.trim()}%`
      q = q.or(
        `company_name.ilike.${s},contact_name.ilike.${s},phone.ilike.${s},` +
        `mobile.ilike.${s},postcode.ilike.${s},city.ilike.${s},goods_type.ilike.${s}`,
      )
    }

    if (sort === 'recent') q = q.order('last_activity_at', { ascending: false })
    else if (sort === 'oldest_touch') q = q.order('last_activity_at', { ascending: true })
    else q = q.order('company_name', { ascending: true })

    const [rowsRes, countRes] = await Promise.all([
      q.limit(PAGE_SIZE),
      supabase.from('leads').select('status'),
    ])

    if (rowsRes.error) setError(rowsRes.error.message)
    setLeads((rowsRes.data as Lead[]) ?? [])

    const tally: Record<string, number> = {}
    for (const row of ((countRes.data as { status: LeadStatus }[]) ?? [])) {
      tally[row.status] = (tally[row.status] ?? 0) + 1
    }
    setCounts(tally)
    setLoading(false)
  }, [search, status, owner, sort])

  // Debounce so typing in the search box doesn't fire a query per keystroke.
  useEffect(() => {
    const t = setTimeout(() => { void load() }, search ? 300 : 0)
    return () => clearTimeout(t)
  }, [load, search])

  const total = useMemo(() => Object.values(counts).reduce((a, b) => a + b, 0), [counts])

  function openAdd() {
    setDraft(emptyLead(profile!.id))
    setSaveError(null)
    setAdding(true)
  }

  async function saveNew() {
    if (!draft?.company_name.trim()) { setSaveError('Company name is required.'); return }
    setSaving(true); setSaveError(null)

    const { data, error } = await supabase
      .from('leads')
      .insert({ ...draft, owner_id: draft.owner_id ?? profile!.id })
      .select()
      .single()

    setSaving(false)
    if (error) {
      setSaveError(
        error.code === '23505'
          ? 'A lead with this company name and postcode already exists.'
          : error.message,
      )
      return
    }
    setAdding(false)
    navigate(`/leads/${(data as Lead).id}`)
  }

  const staleDays = settings?.stale_days ?? 14

  return (
    <>
      <PageHeader
        title="Leads"
        subtitle={`${total} in the database`}
        actions={
          <>
            <Link to="/import">
              <Button variant="secondary" size="md"><Upload className="size-4" /> Import</Button>
            </Link>
            <Button onClick={openAdd}><Plus className="size-4" /> Add lead</Button>
          </>
        }
      />

      <div className="space-y-4 p-4 sm:p-6">
        {/* status chips */}
        <div className="flex flex-wrap gap-1.5">
          <Chip active={status === 'all'} onClick={() => setStatus('all')} label="All" count={total} />
          {LEAD_STATUSES.map((s) => (
            <Chip
              key={s}
              active={status === s}
              onClick={() => setStatus(s)}
              label={LEAD_STATUS_LABEL[s]}
              count={counts[s] ?? 0}
            />
          ))}
        </div>

        {/* filters */}
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              className="pl-9"
              placeholder="Search company, contact, phone, postcode…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {isManager && (
            <Select className="w-auto" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="all">All owners</option>
              {reps.map((r) => <option key={r.id} value={r.id}>{r.full_name ?? r.email}</option>)}
            </Select>
          )}
          <Select className="w-auto" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="recent">Most recent activity</option>
            <option value="oldest_touch">Longest untouched</option>
            <option value="company">Company A–Z</option>
          </Select>
        </div>

        {error && <Alert tone="error">{error}</Alert>}

        <Card>
          {loading ? (
            <LoadingBlock />
          ) : leads.length === 0 ? (
            <EmptyState
              icon={<Building2 className="size-10" />}
              title="No leads match"
              message="Adjust the filters, or import a list from Google Maps or Sales Navigator."
              action={<Link to="/import"><Button variant="secondary"><Upload className="size-4" /> Import a list</Button></Link>}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Company</th>
                    <th className="hidden px-3 py-2.5 text-left font-medium md:table-cell">Contact</th>
                    <th className="hidden px-3 py-2.5 text-left font-medium lg:table-cell">Freight</th>
                    <th className="px-3 py-2.5 text-left font-medium">Status</th>
                    <th className="hidden px-3 py-2.5 text-left font-medium sm:table-cell">Next action</th>
                    <th className="px-4 py-2.5 text-right font-medium">Last touch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {leads.map((l) => {
                    const stale = daysSince(l.last_activity_at) >= staleDays
                    return (
                      <tr
                        key={l.id}
                        onClick={() => navigate(`/leads/${l.id}`)}
                        className="cursor-pointer transition hover:bg-slate-50"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-900">{l.company_name}</span>
                            {l.do_not_call && (
                              <PhoneOff className="size-3.5 text-rose-500" aria-label="Do not call" />
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            {[l.city, l.postcode].filter(Boolean).join(' ') || LEAD_SOURCE_LABEL[l.source]}
                          </p>
                        </td>
                        <td className="hidden px-3 py-3 md:table-cell">
                          <p className="text-slate-800">{l.contact_name ?? '—'}</p>
                          <p className="text-xs text-slate-500">{l.phone ?? l.mobile ?? ''}</p>
                        </td>
                        <td className="hidden px-3 py-3 lg:table-cell">
                          <p className="text-slate-800">{l.goods_type ?? '—'}</p>
                          <p className="text-xs text-slate-500">
                            {[
                              l.loads_per_week ? `${l.loads_per_week}/wk` : null,
                              l.vehicle_needed?.map((v) => VEHICLE_LABEL[v]).join(', ') || null,
                            ].filter(Boolean).join(' · ')}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <span className={cx(
                            'inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
                            LEAD_STATUS_STYLE[l.status],
                          )}>
                            {LEAD_STATUS_LABEL[l.status]}
                          </span>
                        </td>
                        <td className="hidden px-3 py-3 text-slate-600 sm:table-cell">
                          {shortDate(l.next_action_date)}
                        </td>
                        <td className={cx(
                          'px-4 py-3 text-right text-xs tabular',
                          stale ? 'font-medium text-amber-600' : 'text-slate-500',
                        )}>
                          {formatAge(daysSince(l.last_activity_at))}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {leads.length === PAGE_SIZE && (
                <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
                  Showing the first {PAGE_SIZE}. Narrow the search or filters to see more.
                </p>
              )}
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add lead"
        subtitle="Company name is all that's required — fill in the rest as you qualify."
        wide
        footer={
          <>
            <Button variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            <Button onClick={saveNew} loading={saving}>Save lead</Button>
          </>
        }
      >
        {saveError && <div className="mb-3"><Alert tone="error">{saveError}</Alert></div>}
        {draft && (
          <LeadForm value={draft} onChange={setDraft} reps={reps} canAssign={isManager} />
        )}
      </Modal>
    </>
  )
}

function Chip({ active, onClick, label, count }: {
  active: boolean; onClick: () => void; label: string; count: number
}) {
  return (
    <button
      onClick={onClick}
      className={cx(
        'rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition',
        active
          ? 'bg-brand-700 text-white ring-brand-700'
          : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
      )}
    >
      {label}
      <span className={cx('ml-1.5 tabular', active ? 'text-brand-200' : 'text-slate-400')}>{count}</span>
    </button>
  )
}

function formatAge(days: number) {
  if (!Number.isFinite(days)) return '—'
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days}d ago`
  return `${Math.floor(days / 30)}mo ago`
}
