export type UserRole = 'rep' | 'manager'

export type LeadStatus =
  | 'new' | 'attempted' | 'contacted' | 'qualified' | 'quoted' | 'won' | 'lost' | 'nurture'

export type LeadSource =
  | 'google_maps' | 'linkedin_sales_nav' | 'referral' | 'inbound' | 'other'

export type CallOutcome =
  | 'no_answer' | 'gatekeeper' | 'wrong_number' | 'not_interested'
  | 'call_back' | 'info_emailed' | 'quote_requested' | 'won'

export type VehicleType = '7.5t' | '18t' | 'artic'
export type QuoteType = 'lane' | 'day_rate' | 'rate_card'
export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'lost'
export type LossReason = 'price' | 'already_contracted' | 'no_volume' | 'timing'
export type JobType = 'one_off' | 'recurring'
export type Fulfilment = 'own_fleet' | 'subcontract'
export type JobStatus = 'planned' | 'in_progress' | 'completed' | 'cancelled'

export interface Profile {
  id: string
  email: string | null
  full_name: string | null
  role: UserRole
  active: boolean
  target_dials: number
  target_contacts: number
  target_quotes: number
  created_at: string
}

export interface Settings {
  id: number
  company_name: string
  company_address: string | null
  company_phone: string | null
  company_email: string | null
  vat_number: string | null
  stale_days: number
  quote_validity_days: number
  vat_rate: number
  quote_terms: string | null
}

export interface Vehicle {
  id: string
  name: string
  registration: string | null
  type: VehicleType
  active: boolean
}

export interface Lead {
  id: string
  owner_id: string
  company_name: string
  contact_name: string | null
  contact_title: string | null
  phone: string | null
  mobile: string | null
  email: string | null
  website: string | null
  address: string | null
  city: string | null
  postcode: string | null
  collection_area: string | null
  goods_type: string | null
  loads_per_week: number | null
  delivery_lanes: string | null
  vehicle_needed: VehicleType[]
  tail_lift_required: boolean
  adr_required: boolean
  current_haulier: string | null
  contract_end_date: string | null
  source: LeadSource
  status: LeadStatus
  lost_reason: LossReason | null
  do_not_call: boolean
  next_action_date: string | null
  notes: string | null
  last_activity_at: string
  created_at: string
  updated_at: string
}

export interface Call {
  id: string
  lead_id: string
  user_id: string
  outcome: CallOutcome
  callback_date: string | null
  notes: string | null
  created_at: string
}

export interface Quote {
  id: string
  lead_id: string
  user_id: string
  quote_ref: string
  type: QuoteType
  status: QuoteStatus
  lost_reason: LossReason | null
  valid_until: string | null
  total_value: number
  notes: string | null
  sent_at: string | null
  decided_at: string | null
  created_at: string
}

export interface QuoteLine {
  id: string
  quote_id: string
  description: string | null
  lane_from: string | null
  lane_to: string | null
  vehicle: VehicleType | null
  rate: number
  quantity: number
  line_total: number
  position: number
}

export interface Job {
  id: string
  lead_id: string
  quote_id: string | null
  created_by: string
  job_ref: string
  type: JobType
  recurrence_group: string | null
  job_date: string
  collection_postcode: string | null
  delivery_postcode: string | null
  description: string | null
  vehicle: VehicleType | null
  fulfilment: Fulfilment
  vehicle_id: string | null
  carrier_name: string | null
  rate_charged: number
  rate_paid: number
  margin: number
  pod_received: boolean
  invoice_raised: boolean
  paid: boolean
  status: JobStatus
  created_at: string
}

/* ---------- RPC return shapes ---------- */

export interface KpiSummary {
  dials: number
  unique_companies: number
  dm_reached: number
  connect_rate: number
  callbacks_booked: number
  quotes_sent: number
  quoted_value: number
  wins: number
  win_rate: number
  revenue_won: number
  new_leads: number
  stale_leads: number
}

export interface LeaderboardRow {
  user_id: string
  full_name: string | null
  dials: number
  dm_reached: number
  connect_rate: number
  callbacks: number
  quotes_sent: number
  quoted_value: number
  wins: number
  revenue_won: number
  target_dials: number
  target_contacts: number
  target_quotes: number
}

export interface ActivityPoint {
  day: string
  dials: number
  dm_reached: number
  quotes_sent: number
  wins: number
}

export interface FleetDay {
  day: string
  own_fleet: number
  subcontracted: number
  revenue: number
  cost: number
  margin: number
}
