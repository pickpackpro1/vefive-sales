import Papa from 'papaparse'
import type { LeadSource, VehicleType } from './types'

/** Lead fields a spreadsheet column can be mapped onto. */
export const IMPORT_FIELDS = [
  { key: 'company_name',    label: 'Company name', required: true },
  { key: 'contact_name',    label: 'Contact name' },
  { key: 'contact_title',   label: 'Contact title' },
  { key: 'phone',           label: 'Phone' },
  { key: 'mobile',          label: 'Mobile' },
  { key: 'email',           label: 'Email' },
  { key: 'website',         label: 'Website' },
  { key: 'address',         label: 'Address' },
  { key: 'city',            label: 'Town / city' },
  { key: 'postcode',        label: 'Postcode' },
  { key: 'collection_area', label: 'Collection area' },
  { key: 'goods_type',      label: 'Goods type' },
  { key: 'loads_per_week',  label: 'Loads per week' },
  { key: 'delivery_lanes',  label: 'Delivery lanes' },
  { key: 'vehicle_needed',  label: 'Vehicle needed' },
  { key: 'current_haulier', label: 'Current haulier' },
  { key: 'contract_end_date', label: 'Contract end date' },
  { key: 'notes',           label: 'Notes' },
] as const

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]['key']

/** Header aliases, lower-cased and stripped of punctuation before matching. */
const ALIASES: Record<ImportFieldKey, string[]> = {
  company_name:   ['company', 'companyname', 'business', 'businessname', 'name', 'organisation', 'organization', 'account'],
  contact_name:   ['contact', 'contactname', 'fullname', 'person', 'firstname', 'decisionmaker'],
  contact_title:  ['title', 'jobtitle', 'position', 'role'],
  phone:          ['phone', 'phonenumber', 'telephone', 'tel', 'landline', 'phone1', 'contactnumber'],
  mobile:         ['mobile', 'mobilenumber', 'cell', 'cellphone', 'mob'],
  email:          ['email', 'emailaddress', 'mail', 'workemail'],
  website:        ['website', 'web', 'url', 'site', 'domain', 'linkedin', 'linkedinurl'],
  address:        ['address', 'street', 'addressline1', 'address1', 'fulladdress'],
  city:           ['city', 'town', 'towncity', 'locality'],
  postcode:       ['postcode', 'postalcode', 'zip', 'zipcode', 'postcodes'],
  collection_area: ['collectionarea', 'collection', 'depot', 'area', 'region'],
  goods_type:     ['goods', 'goodstype', 'commodity', 'product', 'cargo', 'freight', 'industry', 'category'],
  loads_per_week: ['loads', 'loadsperweek', 'volume', 'pallets', 'palletsperweek', 'weeklyloads'],
  delivery_lanes: ['lanes', 'deliverylanes', 'routes', 'destinations', 'delivery'],
  vehicle_needed: ['vehicle', 'vehicleneeded', 'vehicletype', 'trucktype'],
  current_haulier: ['currenthaulier', 'haulier', 'carrier', 'incumbent', 'currentcarrier', 'currentprovider'],
  contract_end_date: ['contractend', 'contractenddate', 'renewal', 'renewaldate', 'expiry'],
  notes:          ['notes', 'note', 'comments', 'comment', 'description', 'remarks'],
}

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Best-guess column mapping so most imports need no manual fiddling. */
export function guessMapping(headers: string[]): Record<string, ImportFieldKey | ''> {
  const map: Record<string, ImportFieldKey | ''> = {}
  const taken = new Set<ImportFieldKey>()

  for (const header of headers) {
    const n = normalise(header)
    let hit: ImportFieldKey | '' = ''

    for (const field of IMPORT_FIELDS) {
      if (taken.has(field.key)) continue
      const candidates = [normalise(field.label), field.key.replace(/_/g, ''), ...ALIASES[field.key]]
      if (candidates.includes(n)) { hit = field.key; break }
    }
    // Fall back to a contains match for headers like "Business Phone Number"
    if (!hit) {
      for (const field of IMPORT_FIELDS) {
        if (taken.has(field.key)) continue
        if (ALIASES[field.key].some((a) => n.includes(a) && a.length > 3)) { hit = field.key; break }
      }
    }
    if (hit) taken.add(hit)
    map[header] = hit
  }
  return map
}

export interface ParsedSheet {
  headers: string[]
  rows: Record<string, string>[]
}

export function parseCsvFile(file: File): Promise<ParsedSheet> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (h) => h.trim(),
      complete: (res) => {
        const headers = (res.meta.fields ?? []).filter(Boolean)
        resolve({ headers, rows: res.data.filter((r) => Object.values(r).some((v) => v?.trim())) })
      },
      error: (err: Error) => reject(err),
    })
  })
}

/* -------------------------------------------------------------------- */
/* Paste-a-list parsing                                                  */
/* -------------------------------------------------------------------- */

const UK_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i
// UK landline/mobile, tolerant of spaces, dashes and +44
const UK_PHONE = /(?:(?:\+44\s?|0)(?:\d[\d\s-]{8,12}\d))/
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/
const URL_RE = /(?:https?:\/\/|www\.)[^\s,]+/i

export interface PastedLead {
  company_name: string
  phone?: string
  email?: string
  website?: string
  address?: string
  postcode?: string
  city?: string
}

/**
 * Turns pasted text into lead rows. Handles two shapes:
 *  - delimited rows (tab or comma separated, one lead per line)
 *  - Google Maps style blocks separated by blank lines
 * Anything it can't classify stays in `address` so nothing is silently lost.
 */
export function parsePastedList(text: string): PastedLead[] {
  const trimmed = text.trim()
  if (!trimmed) return []

  const lines = trimmed.split(/\r?\n/)
  const hasBlankLines = /\n\s*\n/.test(trimmed)
  const tabbed = lines.filter((l) => l.includes('\t')).length > lines.length / 2

  if (tabbed) return lines.map((l) => parseDelimited(l)).filter(Boolean) as PastedLead[]

  // One lead per line, comma separated, and clearly more than one field
  if (!hasBlankLines && lines.length > 1 && lines.every((l) => (l.match(/,/g) ?? []).length >= 1)) {
    const commaParsed = lines.map((l) => parseDelimited(l, ',')).filter(Boolean) as PastedLead[]
    if (commaParsed.length) return commaParsed
  }

  const blocks = hasBlankLines
    ? trimmed.split(/\n\s*\n/)
    : lines.map((l) => l) // single line per lead, unstructured

  return blocks.map(parseBlock).filter((l): l is PastedLead => Boolean(l?.company_name))
}

function parseDelimited(line: string, delim = '\t'): PastedLead | null {
  const parts = line.split(delim).map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return null
  const lead: PastedLead = { company_name: parts[0]! }
  const rest = parts.slice(1)

  for (const part of rest) {
    if (!lead.email && EMAIL.test(part)) { lead.email = part.match(EMAIL)![0]; continue }
    if (!lead.phone && UK_PHONE.test(part)) { lead.phone = tidyPhone(part.match(UK_PHONE)![0]); continue }
    if (!lead.website && URL_RE.test(part)) { lead.website = part.match(URL_RE)![0]; continue }
    if (!lead.postcode && UK_POSTCODE.test(part)) {
      const m = part.match(UK_POSTCODE)!
      lead.postcode = `${m[1]!.toUpperCase()} ${m[2]!.toUpperCase()}`
    }
    lead.address = lead.address ? `${lead.address}, ${part}` : part
  }
  return lead
}

function parseBlock(block: string): PastedLead | null {
  const rows = block.split(/\r?\n/).map((r) => r.trim()).filter(Boolean)
  if (!rows.length) return null

  const lead: PastedLead = { company_name: rows[0]! }
  const leftovers: string[] = []

  for (const row of rows.slice(1)) {
    // Google Maps pastes ratings like "4.5(23)" and hours like "Open ⋅ Closes 5 pm"
    if (/^[\d.]+\s*\(\d+\)/.test(row)) continue
    if (/^(open|closed|closes|opens)\b/i.test(row)) continue

    if (!lead.email && EMAIL.test(row)) { lead.email = row.match(EMAIL)![0]; continue }
    if (!lead.website && URL_RE.test(row)) { lead.website = row.match(URL_RE)![0]; continue }
    if (!lead.phone && UK_PHONE.test(row) && !UK_POSTCODE.test(row)) {
      lead.phone = tidyPhone(row.match(UK_PHONE)![0]); continue
    }
    if (UK_POSTCODE.test(row)) {
      const m = row.match(UK_POSTCODE)!
      lead.postcode = `${m[1]!.toUpperCase()} ${m[2]!.toUpperCase()}`
      const addr = row.replace(UK_POSTCODE, '').replace(/[,\s]+$/, '').trim()
      if (addr) leftovers.push(addr)
      continue
    }
    leftovers.push(row)
  }

  if (leftovers.length) {
    lead.address = leftovers.join(', ')
    // last address fragment before the postcode is usually the town
    const parts = leftovers[leftovers.length - 1]!.split(',').map((p) => p.trim()).filter(Boolean)
    if (parts.length) lead.city = parts[parts.length - 1]
  }
  return lead
}

const tidyPhone = (p: string) => p.replace(/[\s-]+/g, ' ').trim()

/* -------------------------------------------------------------------- */
/* Value coercion for import                                             */
/* -------------------------------------------------------------------- */

export function coerceVehicles(raw: string | undefined): VehicleType[] {
  if (!raw) return []
  const out = new Set<VehicleType>()
  const s = raw.toLowerCase()
  if (/7\.?5/.test(s)) out.add('7.5t')
  if (/\b18\b/.test(s)) out.add('18t')
  if (/artic|hgv|class ?1|44t|trailer/.test(s)) out.add('artic')
  return [...out]
}

export function coerceNumber(raw: string | undefined): number | null {
  if (!raw) return null
  const n = Number(String(raw).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Accepts ISO, UK d/m/y and US m/d/y-ish input; returns ISO or null. */
export function coerceDate(raw: string | undefined): string | null {
  if (!raw) return null
  const s = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const uk = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/)
  if (uk) {
    const [, d, m, y] = uk
    const year = y!.length === 2 ? `20${y}` : y!
    return `${year}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`
  }
  const parsed = new Date(s)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10)
}

export function coerceSource(raw: string | undefined): LeadSource | null {
  if (!raw) return null
  const s = normalise(raw)
  if (s.includes('map') || s.includes('google')) return 'google_maps'
  if (s.includes('linkedin') || s.includes('salesnav')) return 'linkedin_sales_nav'
  if (s.includes('referr')) return 'referral'
  if (s.includes('inbound') || s.includes('website')) return 'inbound'
  return 'other'
}

/** Same key the database unique index uses, so client-side dedupe agrees with it. */
export const dedupeKey = (company: string, postcode?: string | null) =>
  `${company.trim().toLowerCase()}|${(postcode ?? '').toUpperCase().replace(/\s/g, '')}`
