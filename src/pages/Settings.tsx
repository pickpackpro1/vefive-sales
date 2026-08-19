import { useEffect, useState } from 'react'
import { Plus, Trash2, Truck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { Settings, Vehicle, VehicleType } from '../lib/types'
import { VEHICLE_LABEL, VEHICLE_TYPES } from '../lib/constants'
import {
  Alert, Button, Card, CardHeader, Field, Input, LoadingBlock, PageHeader,
  Select, Textarea,
} from '../components/ui'

export default function SettingsPage() {
  const { settings, refreshSettings } = useAuth()
  const [form, setForm] = useState<Settings | null>(null)
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [newName, setNewName] = useState('')
  const [newReg, setNewReg] = useState('')
  const [newType, setNewType] = useState<VehicleType>('18t')

  useEffect(() => { if (settings) setForm(settings) }, [settings])
  useEffect(() => { void loadVehicles() }, [])

  async function loadVehicles() {
    const { data } = await supabase.from('vehicles').select('*').order('type').order('name')
    setVehicles((data as Vehicle[]) ?? [])
  }

  const set = <K extends keyof Settings>(key: K, v: Settings[K]) =>
    setForm((f) => (f ? { ...f, [key]: v } : f))

  async function save() {
    if (!form) return
    setSaving(true); setError(null); setNotice(null)

    const { id: _id, ...patch } = form
    const { error } = await supabase.from('settings').update(patch).eq('id', 1)
    setSaving(false)

    if (error) { setError(error.message); return }
    setNotice('Settings saved.')
    void refreshSettings()
  }

  async function addVehicle() {
    if (!newName.trim()) { setError('Give the vehicle a name.'); return }
    const { error } = await supabase.from('vehicles').insert({
      name: newName.trim(), registration: newReg.trim() || null, type: newType,
    })
    if (error) { setError(error.message); return }
    setNewName(''); setNewReg('')
    void loadVehicles()
  }

  async function toggleVehicle(v: Vehicle) {
    await supabase.from('vehicles').update({ active: !v.active }).eq('id', v.id)
    void loadVehicles()
  }

  async function removeVehicle(v: Vehicle) {
    const { error } = await supabase.from('vehicles').delete().eq('id', v.id)
    if (error) { setError(`${error.message} — deactivate it instead if it has jobs against it.`); return }
    void loadVehicles()
  }

  if (!form) return <LoadingBlock />

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Company details for quotes, pipeline rules, and the fleet."
        actions={<Button onClick={save} loading={saving}>Save changes</Button>}
      />

      <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <Card>
          <CardHeader title="Company" subtitle="These appear in the header of every quote PDF." />
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <Field label="Company name" className="sm:col-span-2">
              <Input value={form.company_name} onChange={(e) => set('company_name', e.target.value)} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input
                value={form.company_address ?? ''}
                onChange={(e) => set('company_address', e.target.value)}
                placeholder="Unit 5, Example Way, Birmingham B1 1AA"
              />
            </Field>
            <Field label="Phone">
              <Input value={form.company_phone ?? ''} onChange={(e) => set('company_phone', e.target.value)} />
            </Field>
            <Field label="Email">
              <Input value={form.company_email ?? ''} onChange={(e) => set('company_email', e.target.value)} />
            </Field>
            <Field label="VAT number">
              <Input value={form.vat_number ?? ''} onChange={(e) => set('vat_number', e.target.value)} />
            </Field>
            <Field label="VAT rate (%)">
              <Input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={form.vat_rate}
                onChange={(e) => set('vat_rate', Number(e.target.value))}
              />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Pipeline rules" />
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <Field
              label="Move to Nurture after (days untouched)"
              hint="Leads in New, Attempted, Contacted or Qualified drop into Nurture once they go this long without a call or quote."
            >
              <Input
                type="number"
                min={1}
                max={365}
                value={form.stale_days}
                onChange={(e) => set('stale_days', Number(e.target.value))}
              />
            </Field>
            <Field label="Quote validity (days)" hint="Pre-fills the 'valid until' date on new quotes.">
              <Input
                type="number"
                min={1}
                max={365}
                value={form.quote_validity_days}
                onChange={(e) => set('quote_validity_days', Number(e.target.value))}
              />
            </Field>
            <Field label="Quote terms" className="sm:col-span-2" hint="Printed at the foot of every quote PDF.">
              <Textarea
                className="min-h-28"
                value={form.quote_terms ?? ''}
                onChange={(e) => set('quote_terms', e.target.value)}
              />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Fleet"
            subtitle="Active vehicles set the capacity line on the Fleet week view."
          />
          <div className="divide-y divide-slate-100">
            {vehicles.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Truck className={v.active ? 'size-4 text-brand-600' : 'size-4 text-slate-300'} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{v.name}</p>
                    <p className="text-xs text-slate-500">
                      {VEHICLE_LABEL[v.type]}{v.registration ? ` · ${v.registration}` : ''}
                      {!v.active && ' · inactive'}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => toggleVehicle(v)}>
                    {v.active ? 'Deactivate' : 'Activate'}
                  </Button>
                  <Button size="sm" variant="ghost" className="text-rose-600" onClick={() => removeVehicle(v)}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-2 border-t border-slate-200 bg-slate-50 p-4 sm:grid-cols-[1fr_1fr_auto_auto]">
            <Input placeholder="Name, e.g. 18 Tonner (2)" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <Input placeholder="Registration" value={newReg} onChange={(e) => setNewReg(e.target.value)} />
            <Select className="w-auto" value={newType} onChange={(e) => setNewType(e.target.value as VehicleType)}>
              {VEHICLE_TYPES.map((t) => <option key={t} value={t}>{VEHICLE_LABEL[t]}</option>)}
            </Select>
            <Button onClick={addVehicle}><Plus className="size-4" /> Add</Button>
          </div>
        </Card>

        <div className="flex justify-end">
          <Button onClick={save} loading={saving} size="lg">Save changes</Button>
        </div>
      </div>
    </>
  )
}
