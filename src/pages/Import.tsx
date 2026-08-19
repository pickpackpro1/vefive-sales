import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ClipboardPaste, FileSpreadsheet, Upload } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { LeadSource, Profile, VehicleType } from '../lib/types'
import { LEAD_SOURCES, LEAD_SOURCE_LABEL } from '../lib/constants'
import {
  Alert, Button, Card, CardHeader, Field, PageHeader, Select, Textarea, cx,
} from '../components/ui'
import {
  IMPORT_FIELDS, coerceDate, coerceNumber, coerceVehicles, dedupeKey, guessMapping,
  parseCsvFile, parsePastedList, type ImportFieldKey,
} from '../lib/csv'

type Mode = 'file' | 'paste'

interface StagedLead {
  company_name: string
  [key: string]: string | number | boolean | string[] | null
}

interface Result {
  inserted: number
  duplicates: number
  failed: number
  messages: string[]
}

export default function Import() {
  const { profile, isManager } = useAuth()
  const fileRef = useRef<HTMLInputElement>(null)

  const [mode, setMode] = useState<Mode>('file')
  const [reps, setReps] = useState<Profile[]>([])
  const [ownerId, setOwnerId] = useState(profile?.id ?? '')
  const [source, setSource] = useState<LeadSource>('google_maps')

  const [headers, setHeaders] = useState<string[]>([])
  const [rows, setRows] = useState<Record<string, string>[]>([])
  const [mapping, setMapping] = useState<Record<string, ImportFieldKey | ''>>({})
  const [pasted, setPasted] = useState('')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  useEffect(() => {
    supabase.from('profiles').select('*').eq('active', true).order('full_name')
      .then(({ data }) => setReps((data as Profile[]) ?? []))
  }, [])

  async function onFile(file: File) {
    setError(null); setResult(null)
    try {
      const parsed = await parseCsvFile(file)
      if (!parsed.headers.length) { setError('No columns found — is the first row a header row?'); return }
      setHeaders(parsed.headers)
      setRows(parsed.rows)
      setMapping(guessMapping(parsed.headers))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.')
    }
  }

  /** Rows to actually insert, after mapping and coercion. */
  const staged: StagedLead[] = useMemo(() => {
    if (mode === 'paste') {
      return parsePastedList(pasted).map((p) => ({
        company_name: p.company_name,
        phone: p.phone ?? null,
        email: p.email ?? null,
        website: p.website ?? null,
        address: p.address ?? null,
        city: p.city ?? null,
        postcode: p.postcode ?? null,
      }))
    }

    const companyCol = Object.entries(mapping).find(([, f]) => f === 'company_name')?.[0]
    if (!companyCol) return []

    return rows
      .map((row) => {
        const out: StagedLead = { company_name: (row[companyCol] ?? '').trim() }
        for (const [header, field] of Object.entries(mapping)) {
          if (!field || field === 'company_name') continue
          const raw = (row[header] ?? '').trim()
          if (!raw) continue

          if (field === 'loads_per_week') out[field] = coerceNumber(raw)
          else if (field === 'contract_end_date') out[field] = coerceDate(raw)
          else if (field === 'vehicle_needed') out[field] = coerceVehicles(raw) as VehicleType[]
          else out[field] = raw
        }
        return out
      })
      .filter((r) => r.company_name)
  }, [mode, pasted, rows, mapping])

  const companyMapped = mode === 'paste' || Object.values(mapping).includes('company_name')

  async function runImport() {
    if (!staged.length) return
    setBusy(true); setError(null); setResult(null)

    // Drop duplicates inside the file itself first.
    const seen = new Set<string>()
    const unique = staged.filter((r) => {
      const k = dedupeKey(r.company_name, r.postcode as string | null)
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    let duplicates = staged.length - unique.length

    // Then against leads already visible to this user.
    const { data: existing } = await supabase.from('leads').select('company_name, postcode')
    const existingKeys = new Set(
      ((existing as { company_name: string; postcode: string | null }[]) ?? [])
        .map((l) => dedupeKey(l.company_name, l.postcode)),
    )

    const fresh = unique.filter((r) => {
      const dupe = existingKeys.has(dedupeKey(r.company_name, r.postcode as string | null))
      if (dupe) duplicates++
      return !dupe
    })

    let inserted = 0
    let failed = 0
    const messages: string[] = []
    const owner = isManager ? (ownerId || profile!.id) : profile!.id

    const payload = fresh.map((r) => ({ ...r, owner_id: owner, source, status: 'new' as const }))

    // Insert in chunks. A chunk that trips the unique index is retried row by
    // row so one clash doesn't lose the other 49 leads in the batch.
    for (let i = 0; i < payload.length; i += 50) {
      const chunk = payload.slice(i, i + 50)
      const { error } = await supabase.from('leads').insert(chunk)

      if (!error) { inserted += chunk.length; continue }

      for (const row of chunk) {
        const single = await supabase.from('leads').insert(row)
        if (!single.error) inserted++
        else if (single.error.code === '23505') duplicates++
        else {
          failed++
          if (messages.length < 5) messages.push(`${row.company_name}: ${single.error.message}`)
        }
      }
    }

    setBusy(false)
    setResult({ inserted, duplicates, failed, messages })
    setRows([]); setHeaders([]); setMapping({}); setPasted('')
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <>
      <PageHeader
        title="Import leads"
        subtitle="Bring in a list from Google Maps, Sales Navigator, or anywhere else."
        actions={<Link to="/leads"><Button variant="secondary">Back to leads</Button></Link>}
      />

      <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
        {result && (
          <Alert tone={result.failed ? 'warning' : 'success'}>
            <span className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              <span>
                <strong>{result.inserted}</strong> lead{result.inserted === 1 ? '' : 's'} imported
                {result.duplicates > 0 && <> · <strong>{result.duplicates}</strong> skipped as duplicates</>}
                {result.failed > 0 && <> · <strong>{result.failed}</strong> failed</>}.
                {result.messages.length > 0 && (
                  <ul className="mt-1 list-inside list-disc text-xs">
                    {result.messages.map((m, i) => <li key={i}>{m}</li>)}
                  </ul>
                )}
                <Link to="/leads" className="mt-1 block text-sm font-medium underline">View leads</Link>
              </span>
            </span>
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}

        <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
          {([['file', 'Upload a file'], ['paste', 'Paste a list']] as const).map(([m, label]) => (
            <button
              key={m}
              onClick={() => { setMode(m); setResult(null); setError(null) }}
              className={cx(
                'flex-1 rounded-md px-3 py-2 text-sm font-medium transition',
                mode === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {/* -------- defaults applied to every row -------- */}
        <Card className="p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Lead source" hint="Applied to every row in this import.">
              <Select value={source} onChange={(e) => setSource(e.target.value as LeadSource)}>
                {LEAD_SOURCES.map((s) => <option key={s} value={s}>{LEAD_SOURCE_LABEL[s]}</option>)}
              </Select>
            </Field>
            {isManager && (
              <Field label="Assign to">
                <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                  {reps.map((r) => <option key={r.id} value={r.id}>{r.full_name ?? r.email}</option>)}
                </Select>
              </Field>
            )}
          </div>
        </Card>

        {/* -------- file mode -------- */}
        {mode === 'file' && (
          <Card>
            <CardHeader title="CSV file" subtitle="Export from Sales Navigator or a Maps scrape, then upload it here." />
            <div className="p-4">
              <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-6 py-10 text-center transition hover:border-brand-400 hover:bg-brand-50/40">
                <FileSpreadsheet className="size-8 text-slate-400" />
                <span className="text-sm font-medium text-slate-700">
                  {rows.length ? `${rows.length} rows loaded — choose another file` : 'Choose a CSV file'}
                </span>
                <span className="text-xs text-slate-500">The first row must be column headings.</span>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f) }}
                />
              </label>

              {headers.length > 0 && (
                <div className="mt-5">
                  <p className="mb-2 text-xs font-medium text-slate-700">
                    Match your columns to lead fields — we guessed where we could.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {headers.map((h) => (
                      <div key={h} className="flex items-center gap-2">
                        <span className="w-1/2 truncate text-sm text-slate-600" title={h}>{h}</span>
                        <Select
                          className="w-1/2"
                          value={mapping[h] ?? ''}
                          onChange={(e) => setMapping({ ...mapping, [h]: e.target.value as ImportFieldKey | '' })}
                        >
                          <option value="">Ignore</option>
                          {IMPORT_FIELDS.map((f) => (
                            <option key={f.key} value={f.key}>{f.label}</option>
                          ))}
                        </Select>
                      </div>
                    ))}
                  </div>
                  {!companyMapped && (
                    <div className="mt-3">
                      <Alert tone="warning">Map one column to <strong>Company name</strong> before importing.</Alert>
                    </div>
                  )}
                </div>
              )}
            </div>
          </Card>
        )}

        {/* -------- paste mode -------- */}
        {mode === 'paste' && (
          <Card>
            <CardHeader
              title="Paste a list"
              subtitle="Copy straight out of Google Maps results, or paste tab/comma separated rows."
            />
            <div className="p-4">
              <Textarea
                className="min-h-48 font-mono text-xs"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                placeholder={
                  'Midlands Packaging Ltd\n' +
                  'Unit 4, Bilston Road, Wolverhampton WV2 2LP\n' +
                  '01902 123456\n' +
                  '\n' +
                  'Severn Steel Supplies\n' +
                  'Aston Fields, Bromsgrove B60 3EX\n' +
                  '01527 987654'
                }
              />
              <p className="mt-2 text-xs text-slate-500">
                <ClipboardPaste className="mr-1 inline size-3.5" />
                Separate each company with a blank line. Phone numbers, postcodes, emails and
                websites are picked out automatically.
              </p>
            </div>
          </Card>
        )}

        {/* -------- preview -------- */}
        {staged.length > 0 && companyMapped && (
          <Card>
            <CardHeader title="Preview" subtitle={`${staged.length} lead${staged.length === 1 ? '' : 's'} ready to import`} />
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Company</th>
                    <th className="px-3 py-2.5 text-left font-medium">Contact</th>
                    <th className="px-3 py-2.5 text-left font-medium">Phone</th>
                    <th className="px-4 py-2.5 text-left font-medium">Postcode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {staged.slice(0, 100).map((r, i) => (
                    <tr key={i}>
                      <td className="px-4 py-2 font-medium text-slate-800">{r.company_name}</td>
                      <td className="px-3 py-2 text-slate-600">{(r.contact_name as string) ?? '—'}</td>
                      <td className="px-3 py-2 text-slate-600">{(r.phone as string) ?? '—'}</td>
                      <td className="px-4 py-2 text-slate-600">{(r.postcode as string) ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {staged.length > 100 && (
                <p className="px-4 py-2 text-xs text-slate-500">…and {staged.length - 100} more.</p>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500">
                Leads matching an existing company name and postcode are skipped automatically.
              </p>
              <Button onClick={runImport} loading={busy}>
                <Upload className="size-4" /> Import {staged.length}
              </Button>
            </div>
          </Card>
        )}
      </div>
    </>
  )
}
