import type {
  CallOutcome, Fulfilment, JobStatus, LeadSource, LeadStatus,
  LossReason, QuoteStatus, QuoteType, VehicleType,
} from './types'

/** Pipeline order — also drives the board columns on the Leads page. */
export const LEAD_STATUSES: LeadStatus[] = [
  'new', 'attempted', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'nurture',
]

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: 'New',
  attempted: 'Attempted',
  contacted: 'Contacted',
  qualified: 'Qualified',
  quoted: 'Quoted',
  won: 'Won',
  lost: 'Lost',
  nurture: 'Nurture',
}

/** Tailwind classes per status, used for the pill badges. */
export const LEAD_STATUS_STYLE: Record<LeadStatus, string> = {
  new:       'bg-slate-100 text-slate-700 ring-slate-200',
  attempted: 'bg-amber-50 text-amber-800 ring-amber-200',
  contacted: 'bg-sky-50 text-sky-800 ring-sky-200',
  qualified: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  quoted:    'bg-orange-50 text-orange-800 ring-orange-200',
  won:       'bg-emerald-50 text-emerald-800 ring-emerald-200',
  lost:      'bg-rose-50 text-rose-800 ring-rose-200',
  nurture:   'bg-violet-50 text-violet-800 ring-violet-200',
}

export const CALL_OUTCOMES: CallOutcome[] = [
  'no_answer', 'gatekeeper', 'wrong_number', 'not_interested',
  'call_back', 'info_emailed', 'quote_requested', 'won',
]

export const CALL_OUTCOME_LABEL: Record<CallOutcome, string> = {
  no_answer: 'No answer',
  gatekeeper: 'Gatekeeper block',
  wrong_number: 'Wrong number',
  not_interested: 'Not interested',
  call_back: 'Call back',
  info_emailed: 'Info emailed',
  quote_requested: 'Quote requested',
  won: 'Won',
}

/**
 * Outcomes that count as "spoke to a decision maker" for connect rate.
 * Must stay in step with public.is_dm_reached() in supabase/schema.sql.
 */
export const DM_REACHED_OUTCOMES: CallOutcome[] = [
  'not_interested', 'call_back', 'info_emailed', 'quote_requested', 'won',
]

/** Outcome -> the pipeline status the lead should land on after the call. */
export const OUTCOME_TO_STATUS: Record<CallOutcome, LeadStatus | null> = {
  no_answer: 'attempted',
  gatekeeper: 'attempted',
  wrong_number: null,
  not_interested: 'lost',
  call_back: 'contacted',
  info_emailed: 'contacted',
  quote_requested: 'qualified',
  won: 'won',
}

export const LEAD_SOURCES: LeadSource[] = [
  'google_maps', 'linkedin_sales_nav', 'referral', 'inbound', 'other',
]

export const LEAD_SOURCE_LABEL: Record<LeadSource, string> = {
  google_maps: 'Google Maps',
  linkedin_sales_nav: 'LinkedIn Sales Navigator',
  referral: 'Referral',
  inbound: 'Inbound',
  other: 'Other',
}

export const VEHICLE_TYPES: VehicleType[] = ['7.5t', '18t', 'artic']

export const VEHICLE_LABEL: Record<VehicleType, string> = {
  '7.5t': '7.5 Tonne',
  '18t': '18 Tonne',
  artic: 'Artic',
}

export const QUOTE_TYPES: QuoteType[] = ['lane', 'day_rate', 'rate_card']

export const QUOTE_TYPE_LABEL: Record<QuoteType, string> = {
  lane: 'Single lane rate',
  day_rate: 'Day rate',
  rate_card: 'Rate card (multiple lanes)',
}

export const QUOTE_STATUSES: QuoteStatus[] = ['draft', 'sent', 'accepted', 'lost']

export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  accepted: 'Accepted',
  lost: 'Lost',
}

export const QUOTE_STATUS_STYLE: Record<QuoteStatus, string> = {
  draft:    'bg-slate-100 text-slate-700 ring-slate-200',
  sent:     'bg-sky-50 text-sky-800 ring-sky-200',
  accepted: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  lost:     'bg-rose-50 text-rose-800 ring-rose-200',
}

export const LOSS_REASONS: LossReason[] = [
  'price', 'already_contracted', 'no_volume', 'timing',
]

export const LOSS_REASON_LABEL: Record<LossReason, string> = {
  price: 'Price',
  already_contracted: 'Already contracted',
  no_volume: 'No volume',
  timing: 'Timing',
}

export const FULFILMENTS: Fulfilment[] = ['own_fleet', 'subcontract']

export const FULFILMENT_LABEL: Record<Fulfilment, string> = {
  own_fleet: 'Own fleet',
  subcontract: 'Haulage Exchange',
}

export const JOB_STATUSES: JobStatus[] = ['planned', 'in_progress', 'completed', 'cancelled']

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  planned: 'Planned',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

export const JOB_STATUS_STYLE: Record<JobStatus, string> = {
  planned:     'bg-sky-50 text-sky-800 ring-sky-200',
  in_progress: 'bg-amber-50 text-amber-800 ring-amber-200',
  completed:   'bg-emerald-50 text-emerald-800 ring-emerald-200',
  cancelled:   'bg-slate-100 text-slate-600 ring-slate-200',
}
