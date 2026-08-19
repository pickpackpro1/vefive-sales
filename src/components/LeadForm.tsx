import { useState } from 'react'
import type { Lead, LeadSource, LeadStatus, Profile, VehicleType } from '../lib/types'
import {
  LEAD_SOURCES, LEAD_SOURCE_LABEL, LEAD_STATUSES, LEAD_STATUS_LABEL,
  VEHICLE_LABEL, VEHICLE_TYPES,
} from '../lib/constants'
import { Checkbox, Field, Input, Select, Textarea, cx } from './ui'

export type LeadDraft = Partial<Lead> & { company_name: string }

const blank: LeadDraft = {
  company_name: '',
  contact_name: '', contact_title: '', phone: '', mobile: '', email: '', website: '',
  address: '', city: '', postcode: '', collection_area: '',
  goods_type: '', loads_per_week: null, delivery_lanes: '',
  vehicle_needed: [], tail_lift_required: false, adr_required: false,
  current_haulier: '', contract_end_date: null,
  source: 'google_maps', status: 'new', do_not_call: false,
  next_action_date: null, notes: '',
}

export function emptyLead(ownerId: string): LeadDraft {
  return { ...blank, owner_id: ownerId }
}

/**
 * Shared create/edit form. Grouped the way a rep qualifies a haulage lead:
 * who they are, where they are, what they move, then pipeline admin.
 */
export default function LeadForm({ value, onChange, reps, canAssign }: {
  value: LeadDraft
  onChange: (v: LeadDraft) => void
  reps: Profile[]
  canAssign: boolean
}) {
  const [section, setSection] = useState<'company' | 'freight' | 'pipeline'>('company')
  const set = <K extends keyof LeadDraft>(key: K, v: LeadDraft[K]) => onChange({ ...value, [key]: v })

  const toggleVehicle = (v: VehicleType) => {
    const current = value.vehicle_needed ?? []
    set('vehicle_needed', current.includes(v) ? current.filter((x) => x !== v) : [...current, v])
  }

  const tabs = [
    { key: 'company', label: 'Company' },
    { key: 'freight', label: 'Freight profile' },
    { key: 'pipeline', label: 'Pipeline' },
  ] as const

  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSection(t.key)}
            className={cx(
              'flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition',
              section === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {section === 'company' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Company name" required className="sm:col-span-2">
            <Input
              value={value.company_name}
              onChange={(e) => set('company_name', e.target.value)}
              placeholder="Midlands Packaging Ltd"
              required
            />
          </Field>
          <Field label="Contact name">
            <Input value={value.contact_name ?? ''} onChange={(e) => set('contact_name', e.target.value)} />
          </Field>
          <Field label="Contact title" hint="Transport manager, buyer, owner…">
            <Input value={value.contact_title ?? ''} onChange={(e) => set('contact_title', e.target.value)} />
          </Field>
          <Field label="Phone">
            <Input value={value.phone ?? ''} onChange={(e) => set('phone', e.target.value)} placeholder="0121 123 4567" />
          </Field>
          <Field label="Mobile">
            <Input value={value.mobile ?? ''} onChange={(e) => set('mobile', e.target.value)} />
          </Field>
          <Field label="Email">
            <Input type="email" value={value.email ?? ''} onChange={(e) => set('email', e.target.value)} />
          </Field>
          <Field label="Website / LinkedIn">
            <Input value={value.website ?? ''} onChange={(e) => set('website', e.target.value)} />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <Input value={value.address ?? ''} onChange={(e) => set('address', e.target.value)} />
          </Field>
          <Field label="Town / city">
            <Input value={value.city ?? ''} onChange={(e) => set('city', e.target.value)} />
          </Field>
          <Field label="Postcode" hint="Used with the company name to spot duplicates on import.">
            <Input value={value.postcode ?? ''} onChange={(e) => set('postcode', e.target.value)} placeholder="B15 2TT" />
          </Field>
        </div>
      )}

      {section === 'freight' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Goods type" hint="Pallets, steel, ambient food…" className="sm:col-span-2">
            <Input value={value.goods_type ?? ''} onChange={(e) => set('goods_type', e.target.value)} />
          </Field>
          <Field label="Loads per week">
            <Input
              type="number"
              min={0}
              step="0.5"
              value={value.loads_per_week ?? ''}
              onChange={(e) => set('loads_per_week', e.target.value === '' ? null : Number(e.target.value))}
            />
          </Field>
          <Field label="Collection area" hint="Outward postcode they load from, e.g. WV1">
            <Input value={value.collection_area ?? ''} onChange={(e) => set('collection_area', e.target.value)} />
          </Field>
          <Field label="Main delivery lanes" hint="Free text, e.g. Midlands → Scotland, London daily" className="sm:col-span-2">
            <Textarea
              className="min-h-16"
              value={value.delivery_lanes ?? ''}
              onChange={(e) => set('delivery_lanes', e.target.value)}
            />
          </Field>

          <Field label="Vehicle needed" className="sm:col-span-2">
            <div className="flex flex-wrap gap-2">
              {VEHICLE_TYPES.map((v) => {
                const on = (value.vehicle_needed ?? []).includes(v)
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => toggleVehicle(v)}
                    className={cx(
                      'rounded-lg px-3 py-1.5 text-sm font-medium ring-1 transition',
                      on
                        ? 'bg-brand-700 text-white ring-brand-700'
                        : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50',
                    )}
                  >
                    {VEHICLE_LABEL[v]}
                  </button>
                )
              })}
            </div>
          </Field>

          <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
            <Checkbox
              label="Tail lift required"
              checked={value.tail_lift_required ?? false}
              onChange={(v) => set('tail_lift_required', v)}
            />
            <Checkbox
              label="ADR (hazardous) required"
              checked={value.adr_required ?? false}
              onChange={(v) => set('adr_required', v)}
            />
          </div>

          <Field label="Current haulier">
            <Input value={value.current_haulier ?? ''} onChange={(e) => set('current_haulier', e.target.value)} />
          </Field>
          <Field label="Contract end date" hint="The best time to call back.">
            <Input
              type="date"
              value={value.contract_end_date ?? ''}
              onChange={(e) => set('contract_end_date', e.target.value || null)}
            />
          </Field>
        </div>
      )}

      {section === 'pipeline' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Source">
            <Select value={value.source ?? 'other'} onChange={(e) => set('source', e.target.value as LeadSource)}>
              {LEAD_SOURCES.map((s) => <option key={s} value={s}>{LEAD_SOURCE_LABEL[s]}</option>)}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={value.status ?? 'new'} onChange={(e) => set('status', e.target.value as LeadStatus)}>
              {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABEL[s]}</option>)}
            </Select>
          </Field>
          {canAssign && (
            <Field label="Owner">
              <Select value={value.owner_id ?? ''} onChange={(e) => set('owner_id', e.target.value)}>
                {reps.map((r) => <option key={r.id} value={r.id}>{r.full_name ?? r.email}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Next action date">
            <Input
              type="date"
              value={value.next_action_date ?? ''}
              onChange={(e) => set('next_action_date', e.target.value || null)}
            />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <Textarea value={value.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <Checkbox
              label="Do not call — suppress from calling lists"
              checked={value.do_not_call ?? false}
              onChange={(v) => set('do_not_call', v)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
