import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { Quote, QuoteLine, QuoteType, VehicleType } from '../lib/types'
import { QUOTE_TYPES, QUOTE_TYPE_LABEL, VEHICLE_LABEL, VEHICLE_TYPES } from '../lib/constants'
import { Alert, Button, Field, Input, Modal, Select, Textarea } from './ui'
import { moneyExact } from '../lib/format'
import { addDays, format } from 'date-fns'

interface DraftLine {
  id?: string
  description: string
  lane_from: string
  lane_to: string
  vehicle: VehicleType | ''
  rate: string
  quantity: string
}

const blankLine = (): DraftLine => ({
  description: '', lane_from: '', lane_to: '', vehicle: '', rate: '', quantity: '1',
})

export default function QuoteEditor({ open, onClose, leadId, quote, onSaved }: {
  open: boolean
  onClose: () => void
  leadId: string
  quote: Quote | null
  onSaved: () => void
}) {
  const { profile, settings } = useAuth()
  const [type, setType] = useState<QuoteType>('lane')
  const [validUntil, setValidUntil] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([blankLine()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)

    if (quote) {
      setType(quote.type)
      setValidUntil(quote.valid_until ?? '')
      setNotes(quote.notes ?? '')
      supabase
        .from('quote_lines').select('*').eq('quote_id', quote.id).order('position')
        .then(({ data }) => {
          const rows = (data as QuoteLine[]) ?? []
          setLines(rows.length ? rows.map((l) => ({
            id: l.id,
            description: l.description ?? '',
            lane_from: l.lane_from ?? '',
            lane_to: l.lane_to ?? '',
            vehicle: l.vehicle ?? '',
            rate: String(l.rate),
            quantity: String(l.quantity),
          })) : [blankLine()])
        })
    } else {
      setType('lane')
      setValidUntil(format(addDays(new Date(), settings?.quote_validity_days ?? 30), 'yyyy-MM-dd'))
      setNotes('')
      setLines([blankLine()])
    }
  }, [open, quote, settings?.quote_validity_days])

  const setLine = (i: number, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)))

  const total = lines.reduce(
    (sum, l) => sum + (Number(l.rate) || 0) * (Number(l.quantity) || 0),
    0,
  )

  async function save() {
    const usable = lines.filter((l) => Number(l.rate) > 0 || l.description.trim())
    if (!usable.length) { setError('Add at least one priced line.'); return }

    setSaving(true); setError(null)

    let quoteId = quote?.id
    if (quoteId) {
      const { error } = await supabase
        .from('quotes')
        .update({ type, valid_until: validUntil || null, notes: notes || null })
        .eq('id', quoteId)
      if (error) { setError(error.message); setSaving(false); return }
    } else {
      const { data, error } = await supabase
        .from('quotes')
        .insert({
          lead_id: leadId,
          user_id: profile!.id,
          type,
          status: 'draft',
          valid_until: validUntil || null,
          notes: notes || null,
        })
        .select()
        .single()
      if (error || !data) { setError(error?.message ?? 'Could not create the quote.'); setSaving(false); return }
      quoteId = (data as Quote).id
    }

    // Replace the line set wholesale — simpler than diffing and the row
    // counts here are tiny. The DB trigger recalculates the quote total.
    const del = await supabase.from('quote_lines').delete().eq('quote_id', quoteId)
    if (del.error) { setError(del.error.message); setSaving(false); return }

    const ins = await supabase.from('quote_lines').insert(
      usable.map((l, i) => ({
        quote_id: quoteId,
        description: l.description || null,
        lane_from: l.lane_from || null,
        lane_to: l.lane_to || null,
        vehicle: l.vehicle || null,
        rate: Number(l.rate) || 0,
        quantity: Number(l.quantity) || 1,
        position: i,
      })),
    )

    setSaving(false)
    if (ins.error) { setError(ins.error.message); return }

    onSaved()
    onClose()
  }

  const showLanes = type !== 'day_rate'

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={quote ? `Edit ${quote.quote_ref}` : 'New quote'}
      subtitle="Rates are net of VAT — VAT is added on the PDF."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving}>{quote ? 'Save changes' : 'Create quote'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Quote basis">
            <Select value={type} onChange={(e) => setType(e.target.value as QuoteType)}>
              {QUOTE_TYPES.map((t) => <option key={t} value={t}>{QUOTE_TYPE_LABEL[t]}</option>)}
            </Select>
          </Field>
          <Field label="Valid until">
            <Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700">
              {type === 'rate_card' ? 'Lanes' : type === 'day_rate' ? 'Day rates' : 'Rate'}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setLines([...lines, blankLine()])}>
              <Plus className="size-3.5" /> Add line
            </Button>
          </div>

          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
                <div className="grid gap-2 sm:grid-cols-12">
                  <Input
                    className="sm:col-span-4"
                    placeholder="Description"
                    value={l.description}
                    onChange={(e) => setLine(i, { description: e.target.value })}
                  />
                  {showLanes && (
                    <>
                      <Input
                        className="sm:col-span-2"
                        placeholder="From"
                        value={l.lane_from}
                        onChange={(e) => setLine(i, { lane_from: e.target.value })}
                      />
                      <Input
                        className="sm:col-span-2"
                        placeholder="To"
                        value={l.lane_to}
                        onChange={(e) => setLine(i, { lane_to: e.target.value })}
                      />
                    </>
                  )}
                  <Select
                    className={showLanes ? 'sm:col-span-2' : 'sm:col-span-4'}
                    value={l.vehicle}
                    onChange={(e) => setLine(i, { vehicle: e.target.value as VehicleType | '' })}
                  >
                    <option value="">Vehicle…</option>
                    {VEHICLE_TYPES.map((v) => <option key={v} value={v}>{VEHICLE_LABEL[v]}</option>)}
                  </Select>
                  <Input
                    className="sm:col-span-1"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="Rate"
                    value={l.rate}
                    onChange={(e) => setLine(i, { rate: e.target.value })}
                  />
                  <div className="flex gap-2 sm:col-span-1">
                    <Input
                      type="number"
                      min={0}
                      step="0.5"
                      placeholder="Qty"
                      value={l.quantity}
                      onChange={(e) => setLine(i, { quantity: e.target.value })}
                    />
                    {lines.length > 1 && (
                      <button
                        onClick={() => setLines(lines.filter((_, idx) => idx !== i))}
                        className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Remove line"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-1.5 text-right text-xs text-slate-500 tabular">
                  Line total {moneyExact((Number(l.rate) || 0) * (Number(l.quantity) || 0))}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-end gap-3 border-t border-slate-200 pt-3">
            <span className="text-sm text-slate-600">Quote value (net)</span>
            <span className="text-lg font-semibold text-slate-900 tabular">{moneyExact(total)}</span>
          </div>
        </div>

        <Field label="Notes for the customer" hint="Appears on the PDF above the terms.">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}
