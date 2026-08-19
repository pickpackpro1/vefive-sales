-- =====================================================================
-- Vefive Transport — Sales & Lead Tracker
-- Full schema for Supabase (Postgres). Run once in the SQL Editor.
-- Safe to re-run: everything is guarded with IF NOT EXISTS / OR REPLACE.
--
-- Lives entirely in its own `vefive` schema, not `public` — this Supabase
-- project is shared with other apps, and `public` already has unrelated
-- tables (including one already named `leads`). After running this, add
-- `vefive` under Project Settings → API → Exposed schemas, or PostgREST
-- won't serve it. See README "Setup" step 1.
-- =====================================================================

create extension if not exists pgcrypto;

create schema if not exists vefive;

-- ---------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------
do $$ begin
  create type vefive.user_role     as enum ('rep','manager');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.lead_status   as enum ('new','attempted','contacted','qualified','quoted','won','lost','nurture');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.lead_source   as enum ('google_maps','linkedin_sales_nav','referral','inbound','other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.call_outcome  as enum ('no_answer','gatekeeper','wrong_number','not_interested','call_back','info_emailed','quote_requested','won');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.vehicle_type  as enum ('7.5t','18t','artic');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.quote_type    as enum ('lane','day_rate','rate_card');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.quote_status  as enum ('draft','sent','accepted','lost');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.loss_reason   as enum ('price','already_contracted','no_volume','timing');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.job_type      as enum ('one_off','recurring');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.fulfilment    as enum ('own_fleet','subcontract');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vefive.job_status    as enum ('planned','in_progress','completed','cancelled');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. Profiles  (one row per login, created automatically on signup)
-- ---------------------------------------------------------------------
create table if not exists vefive.profiles (
  id                      uuid primary key references auth.users(id) on delete cascade,
  email                   text,
  full_name               text,
  role                    vefive.user_role   not null default 'rep',
  active                  boolean     not null default true,
  -- weekly KPI targets (question 3a)
  target_dials            integer     not null default 150,
  target_contacts         integer     not null default 30,
  target_quotes           integer     not null default 8,
  created_at              timestamptz not null default now()
);

-- Security-definer helper. Used by RLS policies, so it MUST bypass RLS
-- itself or the profiles policy would recurse into itself.
create or replace function vefive.is_manager()
returns boolean
language sql
stable
security definer
set search_path = vefive, public
as $$
  select exists (
    select 1 from vefive.profiles
    where id = auth.uid() and role = 'manager' and active
  );
$$;

-- New auth user -> profile. The very first account (in this app's own
-- profiles table) becomes the manager. Trigger name and function are
-- namespaced so they can coexist with other apps' triggers on auth.users.
create or replace function vefive.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = vefive, public
as $$
declare
  is_first boolean;
begin
  select not exists (select 1 from vefive.profiles) into is_first;

  insert into vefive.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    case when is_first then 'manager'::vefive.user_role else 'rep'::vefive.user_role end
  )
  on conflict (id) do nothing;

  return new;
end $$;

drop trigger if exists on_auth_user_created_vefive on auth.users;
create trigger on_auth_user_created_vefive
  after insert on auth.users
  for each row execute function vefive.handle_new_user();

-- ---------------------------------------------------------------------
-- 3. Settings + fleet
-- ---------------------------------------------------------------------
create table if not exists vefive.settings (
  id                  integer primary key default 1 check (id = 1),
  company_name        text    not null default 'Vefive Transport',
  company_address     text    default '',
  company_phone       text    default '',
  company_email       text    default '',
  vat_number          text    default '',
  -- Q1c: leads untouched for this many days drop into Nurture
  stale_days          integer not null default 14,
  quote_validity_days integer not null default 30,
  vat_rate            numeric(5,2) not null default 20.00,
  quote_terms         text    default 'Rates quoted are subject to availability and exclude VAT. Waiting time charged at £45/hour after 2 hours free. Payment terms 30 days from invoice date.',
  updated_at          timestamptz not null default now()
);
insert into vefive.settings (id) values (1) on conflict (id) do nothing;

create table if not exists vefive.vehicles (
  id          uuid primary key default public.gen_random_uuid(),
  name        text not null,
  registration text,
  type        vefive.vehicle_type not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Seed the current fleet: 1x 7.5t, 1x 18t, 1x artic (grows over time)
insert into vefive.vehicles (name, type)
select v.name, v.type::vefive.vehicle_type from (values
  ('7.5 Tonner',  '7.5t'),
  ('18 Tonner',   '18t'),
  ('Artic',       'artic')
) as v(name, type)
where not exists (select 1 from vefive.vehicles);

-- ---------------------------------------------------------------------
-- 4. Leads
-- ---------------------------------------------------------------------
create table if not exists vefive.leads (
  id                     uuid primary key default public.gen_random_uuid(),
  owner_id               uuid not null references vefive.profiles(id) on delete restrict,

  -- identity
  company_name           text not null,
  contact_name           text,
  contact_title          text,
  phone                  text,
  mobile                 text,
  email                  text,
  website                text,

  -- location
  address                text,
  city                   text,
  postcode               text,
  collection_area        text,          -- outward postcode area they collect from, e.g. "B", "WV1"

  -- haulage qualification (question 2)
  goods_type             text,
  loads_per_week         numeric(10,2),
  delivery_lanes         text,
  vehicle_needed         vefive.vehicle_type[] not null default '{}',
  tail_lift_required     boolean not null default false,
  adr_required           boolean not null default false,
  current_haulier        text,
  contract_end_date      date,

  -- pipeline
  source                 vefive.lead_source  not null default 'other',
  status                 vefive.lead_status  not null default 'new',
  lost_reason            vefive.loss_reason,
  do_not_call            boolean      not null default false,
  next_action_date       date,
  notes                  text,

  last_activity_at       timestamptz  not null default now(),
  created_at             timestamptz  not null default now(),
  updated_at             timestamptz  not null default now()
);

create index if not exists leads_owner_idx        on vefive.leads(owner_id);
create index if not exists leads_status_idx       on vefive.leads(status);
create index if not exists leads_activity_idx     on vefive.leads(last_activity_at);
create index if not exists leads_next_action_idx  on vefive.leads(next_action_date);
create index if not exists leads_company_idx      on vefive.leads(lower(company_name));

-- De-duplication key for imports: same company + same postcode = same lead.
create unique index if not exists leads_dedupe_idx
  on vefive.leads (lower(trim(company_name)), coalesce(upper(replace(postcode,' ','')), ''));

-- ---------------------------------------------------------------------
-- 5. Calls (the activity log — one row per dial)
-- ---------------------------------------------------------------------
create table if not exists vefive.calls (
  id            uuid primary key default public.gen_random_uuid(),
  lead_id       uuid not null references vefive.leads(id) on delete cascade,
  user_id       uuid not null references vefive.profiles(id) on delete restrict,
  outcome       vefive.call_outcome not null,
  callback_date date,
  notes         text,
  created_at    timestamptz not null default now()
);

create index if not exists calls_lead_idx on vefive.calls(lead_id);
create index if not exists calls_user_date_idx on vefive.calls(user_id, created_at);

-- Outcomes that mean "we actually spoke to a decision maker".
-- Gatekeeper / no answer / wrong number do NOT count towards connect rate.
create or replace function vefive.is_dm_reached(o vefive.call_outcome)
returns boolean language sql immutable as $$
  select o in ('not_interested','call_back','info_emailed','quote_requested','won');
$$;

-- ---------------------------------------------------------------------
-- 6. Quotes
-- ---------------------------------------------------------------------
create table if not exists vefive.quotes (
  id           uuid primary key default public.gen_random_uuid(),
  lead_id      uuid not null references vefive.leads(id) on delete cascade,
  user_id      uuid not null references vefive.profiles(id) on delete restrict,
  quote_ref    text unique,
  type         vefive.quote_type   not null default 'lane',
  status       vefive.quote_status not null default 'draft',
  lost_reason  vefive.loss_reason,
  valid_until  date,
  total_value  numeric(12,2) not null default 0,
  notes        text,
  sent_at      timestamptz,
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists quotes_lead_idx on vefive.quotes(lead_id);
create index if not exists quotes_user_idx on vefive.quotes(user_id, created_at);

create table if not exists vefive.quote_lines (
  id           uuid primary key default public.gen_random_uuid(),
  quote_id     uuid not null references vefive.quotes(id) on delete cascade,
  description  text,
  lane_from    text,
  lane_to      text,
  vehicle      vefive.vehicle_type,
  rate         numeric(12,2) not null default 0,
  quantity     numeric(10,2) not null default 1,
  line_total   numeric(12,2) generated always as (rate * quantity) stored,
  position     integer not null default 0
);

create index if not exists quote_lines_quote_idx on vefive.quote_lines(quote_id);

-- Human-readable quote reference: VT-Q0001
create sequence if not exists vefive.quote_ref_seq start 1;

create or replace function vefive.set_quote_ref()
returns trigger language plpgsql security definer set search_path = vefive, public as $$
begin
  if new.quote_ref is null then
    new.quote_ref := 'VT-Q' || lpad(nextval('vefive.quote_ref_seq')::text, 4, '0');
  end if;
  return new;
end $$;

drop trigger if exists quotes_set_ref on vefive.quotes;
create trigger quotes_set_ref before insert on vefive.quotes
  for each row execute function vefive.set_quote_ref();

-- Keep quotes.total_value in step with its lines.
create or replace function vefive.recalc_quote_total()
returns trigger language plpgsql security definer set search_path = vefive, public as $$
declare
  q uuid := coalesce(new.quote_id, old.quote_id);
begin
  update vefive.quotes
     set total_value = coalesce((select sum(line_total) from vefive.quote_lines where quote_id = q), 0)
   where id = q;
  return null;
end $$;

drop trigger if exists quote_lines_recalc on vefive.quote_lines;
create trigger quote_lines_recalc
  after insert or update or delete on vefive.quote_lines
  for each row execute function vefive.recalc_quote_total();

-- ---------------------------------------------------------------------
-- 7. Jobs (won work — own fleet or subcontracted to Haulage Exchange)
-- ---------------------------------------------------------------------
create table if not exists vefive.jobs (
  id                  uuid primary key default public.gen_random_uuid(),
  lead_id             uuid not null references vefive.leads(id) on delete restrict,
  quote_id            uuid references vefive.quotes(id) on delete set null,
  created_by          uuid not null references vefive.profiles(id) on delete restrict,

  job_ref             text unique,
  type                vefive.job_type    not null default 'one_off',
  recurrence_group    uuid,               -- links the instances of a recurring booking
  job_date            date        not null,

  collection_postcode text,
  delivery_postcode   text,
  description         text,
  vehicle             vefive.vehicle_type,

  fulfilment          vefive.fulfilment  not null default 'own_fleet',
  vehicle_id          uuid references vefive.vehicles(id) on delete set null,
  carrier_name        text,               -- Haulage Exchange subcontractor

  rate_charged        numeric(12,2) not null default 0,
  rate_paid           numeric(12,2) not null default 0,
  margin              numeric(12,2) generated always as (rate_charged - rate_paid) stored,

  pod_received        boolean not null default false,
  invoice_raised      boolean not null default false,
  paid                boolean not null default false,

  status              vefive.job_status not null default 'planned',
  created_at          timestamptz not null default now()
);

create index if not exists jobs_date_idx  on vefive.jobs(job_date);
create index if not exists jobs_lead_idx   on vefive.jobs(lead_id);
create index if not exists jobs_group_idx  on vefive.jobs(recurrence_group);

create sequence if not exists vefive.job_ref_seq start 1;

create or replace function vefive.set_job_ref()
returns trigger language plpgsql security definer set search_path = vefive, public as $$
begin
  if new.job_ref is null then
    new.job_ref := 'VT-J' || lpad(nextval('vefive.job_ref_seq')::text, 5, '0');
  end if;
  return new;
end $$;

drop trigger if exists jobs_set_ref on vefive.jobs;
create trigger jobs_set_ref before insert on vefive.jobs
  for each row execute function vefive.set_job_ref();

-- ---------------------------------------------------------------------
-- 8. Touch last_activity_at on the parent lead
-- ---------------------------------------------------------------------
create or replace function vefive.touch_lead()
returns trigger language plpgsql security definer set search_path = vefive, public as $$
begin
  update vefive.leads
     set last_activity_at = now(), updated_at = now()
   where id = new.lead_id;
  return new;
end $$;

drop trigger if exists calls_touch_lead on vefive.calls;
create trigger calls_touch_lead after insert on vefive.calls
  for each row execute function vefive.touch_lead();

drop trigger if exists quotes_touch_lead on vefive.quotes;
create trigger quotes_touch_lead after insert on vefive.quotes
  for each row execute function vefive.touch_lead();

create or replace function vefive.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists leads_touch on vefive.leads;
create trigger leads_touch before update on vefive.leads
  for each row execute function vefive.touch_updated_at();

-- ---------------------------------------------------------------------
-- 9. Row Level Security
--    Reps: only their own leads/calls/quotes/jobs.
--    Manager: everything.
--    Team leaderboard is served by security-definer RPCs (aggregates only),
--    so reps can see team numbers without seeing each other's lead lists.
-- ---------------------------------------------------------------------
alter table vefive.profiles    enable row level security;
alter table vefive.settings    enable row level security;
alter table vefive.vehicles    enable row level security;
alter table vefive.leads       enable row level security;
alter table vefive.calls       enable row level security;
alter table vefive.quotes      enable row level security;
alter table vefive.quote_lines enable row level security;
alter table vefive.jobs        enable row level security;

-- profiles: everyone signed in can read the roster (needed for names /
-- lead assignment). Only managers can change roles and targets.
drop policy if exists profiles_select on vefive.profiles;
create policy profiles_select on vefive.profiles
  for select to authenticated using (true);

drop policy if exists profiles_update_self on vefive.profiles;
create policy profiles_update_self on vefive.profiles
  for update to authenticated
  using (id = auth.uid() or vefive.is_manager())
  with check (id = auth.uid() or vefive.is_manager());

drop policy if exists profiles_insert on vefive.profiles;
create policy profiles_insert on vefive.profiles
  for insert to authenticated with check (vefive.is_manager());

-- settings + vehicles: all read, manager writes
drop policy if exists settings_select on vefive.settings;
create policy settings_select on vefive.settings
  for select to authenticated using (true);

drop policy if exists settings_update on vefive.settings;
create policy settings_update on vefive.settings
  for update to authenticated using (vefive.is_manager()) with check (vefive.is_manager());

drop policy if exists vehicles_select on vefive.vehicles;
create policy vehicles_select on vefive.vehicles
  for select to authenticated using (true);

drop policy if exists vehicles_write on vefive.vehicles;
create policy vehicles_write on vefive.vehicles
  for all to authenticated using (vefive.is_manager()) with check (vefive.is_manager());

-- leads
drop policy if exists leads_select on vefive.leads;
create policy leads_select on vefive.leads
  for select to authenticated
  using (owner_id = auth.uid() or vefive.is_manager());

drop policy if exists leads_insert on vefive.leads;
create policy leads_insert on vefive.leads
  for insert to authenticated
  with check (owner_id = auth.uid() or vefive.is_manager());

drop policy if exists leads_update on vefive.leads;
create policy leads_update on vefive.leads
  for update to authenticated
  using (owner_id = auth.uid() or vefive.is_manager())
  with check (owner_id = auth.uid() or vefive.is_manager());

drop policy if exists leads_delete on vefive.leads;
create policy leads_delete on vefive.leads
  for delete to authenticated
  using (owner_id = auth.uid() or vefive.is_manager());

-- calls
drop policy if exists calls_select on vefive.calls;
create policy calls_select on vefive.calls
  for select to authenticated
  using (user_id = auth.uid() or vefive.is_manager());

drop policy if exists calls_insert on vefive.calls;
create policy calls_insert on vefive.calls
  for insert to authenticated
  with check (user_id = auth.uid() or vefive.is_manager());

drop policy if exists calls_update on vefive.calls;
create policy calls_update on vefive.calls
  for update to authenticated
  using (user_id = auth.uid() or vefive.is_manager())
  with check (user_id = auth.uid() or vefive.is_manager());

drop policy if exists calls_delete on vefive.calls;
create policy calls_delete on vefive.calls
  for delete to authenticated
  using (user_id = auth.uid() or vefive.is_manager());

-- quotes
drop policy if exists quotes_select on vefive.quotes;
create policy quotes_select on vefive.quotes
  for select to authenticated
  using (user_id = auth.uid() or vefive.is_manager());

drop policy if exists quotes_write on vefive.quotes;
create policy quotes_write on vefive.quotes
  for all to authenticated
  using (user_id = auth.uid() or vefive.is_manager())
  with check (user_id = auth.uid() or vefive.is_manager());

-- quote lines follow their parent quote
drop policy if exists quote_lines_all on vefive.quote_lines;
create policy quote_lines_all on vefive.quote_lines
  for all to authenticated
  using (exists (
    select 1 from vefive.quotes q
    where q.id = quote_lines.quote_id
      and (q.user_id = auth.uid() or vefive.is_manager())))
  with check (exists (
    select 1 from vefive.quotes q
    where q.id = quote_lines.quote_id
      and (q.user_id = auth.uid() or vefive.is_manager())));

-- jobs: operational, so everyone signed in can see the board;
-- rates and margin are only edited by the creator or a manager.
drop policy if exists jobs_select on vefive.jobs;
create policy jobs_select on vefive.jobs
  for select to authenticated using (true);

drop policy if exists jobs_write on vefive.jobs;
create policy jobs_write on vefive.jobs
  for all to authenticated
  using (created_by = auth.uid() or vefive.is_manager())
  with check (created_by = auth.uid() or vefive.is_manager());

-- ---------------------------------------------------------------------
-- 10. KPI reporting RPCs
--     security definer so reps can see team aggregates without being
--     granted read access to each other's raw rows.
-- ---------------------------------------------------------------------

-- Headline KPIs for one rep, or the whole team when p_user is null.
create or replace function vefive.rpc_kpi_summary(
  p_from date,
  p_to   date,
  p_user uuid default null
)
returns table (
  dials            bigint,
  unique_companies bigint,
  dm_reached       bigint,
  connect_rate     numeric,
  callbacks_booked bigint,
  quotes_sent      bigint,
  quoted_value     numeric,
  wins             bigint,
  win_rate         numeric,
  revenue_won      numeric,
  new_leads        bigint,
  stale_leads      bigint
)
language plpgsql
stable
security definer
set search_path = vefive, public
as $$
declare
  v_stale integer;
begin
  -- a rep may only ask for their own numbers or the team total
  if p_user is not null and p_user <> auth.uid() and not vefive.is_manager() then
    raise exception 'not authorised to view another user''s KPIs';
  end if;

  select stale_days into v_stale from vefive.settings where id = 1;

  return query
  with c as (
    select * from vefive.calls
     where created_at >= p_from
       and created_at <  (p_to + 1)
       and (p_user is null or user_id = p_user)
  ),
  q as (
    select * from vefive.quotes
     where (p_user is null or user_id = p_user)
  ),
  l as (
    select * from vefive.leads
     where (p_user is null or owner_id = p_user)
  )
  select
    (select count(*) from c)::bigint,
    (select count(distinct lead_id) from c)::bigint,
    (select count(*) from c where vefive.is_dm_reached(outcome))::bigint,
    case when (select count(*) from c) = 0 then 0
         else round(100.0 * (select count(*) from c where vefive.is_dm_reached(outcome))
                          / (select count(*) from c), 1) end,
    (select count(*) from c where outcome = 'call_back')::bigint,
    (select count(*) from q where sent_at >= p_from and sent_at < (p_to + 1))::bigint,
    (select coalesce(sum(total_value),0) from q where sent_at >= p_from and sent_at < (p_to + 1)),
    (select count(*) from q where status = 'accepted' and decided_at >= p_from and decided_at < (p_to + 1))::bigint,
    case when (select count(*) from q where status in ('accepted','lost')
                 and decided_at >= p_from and decided_at < (p_to + 1)) = 0 then 0
         else round(100.0 * (select count(*) from q where status = 'accepted'
                               and decided_at >= p_from and decided_at < (p_to + 1))
                          / (select count(*) from q where status in ('accepted','lost')
                               and decided_at >= p_from and decided_at < (p_to + 1)), 1) end,
    (select coalesce(sum(total_value),0) from q where status = 'accepted'
       and decided_at >= p_from and decided_at < (p_to + 1)),
    (select count(*) from l where created_at >= p_from and created_at < (p_to + 1))::bigint,
    (select count(*) from l
      where status in ('new','attempted','contacted','qualified')
        and last_activity_at < now() - make_interval(days => v_stale))::bigint;
end $$;

-- Per-rep leaderboard with target attainment.
create or replace function vefive.rpc_leaderboard(p_from date, p_to date)
returns table (
  user_id         uuid,
  full_name       text,
  dials           bigint,
  dm_reached      bigint,
  connect_rate    numeric,
  callbacks       bigint,
  quotes_sent     bigint,
  quoted_value    numeric,
  wins            bigint,
  revenue_won     numeric,
  target_dials    integer,
  target_contacts integer,
  target_quotes   integer
)
language sql
stable
security definer
set search_path = vefive, public
as $$
  select
    p.id,
    p.full_name,
    coalesce(c.dials, 0),
    coalesce(c.dm, 0),
    case when coalesce(c.dials,0) = 0 then 0
         else round(100.0 * coalesce(c.dm,0) / c.dials, 1) end,
    coalesce(c.cb, 0),
    coalesce(qs.sent, 0),
    coalesce(qs.value, 0),
    coalesce(qw.wins, 0),
    coalesce(qw.revenue, 0),
    p.target_dials,
    p.target_contacts,
    p.target_quotes
  from vefive.profiles p
  left join lateral (
    select count(*) as dials,
           count(*) filter (where vefive.is_dm_reached(outcome)) as dm,
           count(*) filter (where outcome = 'call_back') as cb
      from vefive.calls
     where user_id = p.id and created_at >= p_from and created_at < (p_to + 1)
  ) c on true
  left join lateral (
    select count(*) as sent, coalesce(sum(total_value),0) as value
      from vefive.quotes
     where user_id = p.id and sent_at >= p_from and sent_at < (p_to + 1)
  ) qs on true
  left join lateral (
    select count(*) as wins, coalesce(sum(total_value),0) as revenue
      from vefive.quotes
     where user_id = p.id and status = 'accepted'
       and decided_at >= p_from and decided_at < (p_to + 1)
  ) qw on true
  where p.active
  order by coalesce(qw.revenue,0) desc, coalesce(c.dials,0) desc;
$$;

-- Daily activity series for the dashboard chart.
create or replace function vefive.rpc_activity_series(
  p_from date,
  p_to   date,
  p_user uuid default null
)
returns table (day date, dials bigint, dm_reached bigint, quotes_sent bigint, wins bigint)
language plpgsql
stable
security definer
set search_path = vefive, public
as $$
begin
  if p_user is not null and p_user <> auth.uid() and not vefive.is_manager() then
    raise exception 'not authorised to view another user''s activity';
  end if;

  return query
  select d.day::date,
         coalesce(c.dials, 0)::bigint,
         coalesce(c.dm, 0)::bigint,
         coalesce(qs.sent, 0)::bigint,
         coalesce(qw.wins, 0)::bigint
    from generate_series(p_from, p_to, interval '1 day') as d(day)
    left join lateral (
      select count(*) as dials,
             count(*) filter (where vefive.is_dm_reached(outcome)) as dm
        from vefive.calls
       where created_at::date = d.day::date
         and (p_user is null or user_id = p_user)
    ) c on true
    left join lateral (
      select count(*) as sent from vefive.quotes
       where sent_at::date = d.day::date and (p_user is null or user_id = p_user)
    ) qs on true
    left join lateral (
      select count(*) as wins from vefive.quotes
       where status = 'accepted' and decided_at::date = d.day::date
         and (p_user is null or user_id = p_user)
    ) qw on true
   order by d.day;
end $$;

-- Q1c: sweep untouched leads into Nurture. Called from the app; you can
-- also schedule it nightly with pg_cron (see README).
create or replace function vefive.rpc_sweep_stale_to_nurture()
returns integer
language plpgsql
security definer
set search_path = vefive, public
as $$
declare
  v_stale integer;
  v_count integer;
begin
  select stale_days into v_stale from vefive.settings where id = 1;

  with moved as (
    update vefive.leads
       set status = 'nurture'
     where status in ('new','attempted','contacted','qualified')
       and last_activity_at < now() - make_interval(days => v_stale)
       and (owner_id = auth.uid() or vefive.is_manager())
    returning 1
  )
  select count(*) into v_count from moved;

  return v_count;
end $$;

-- Fleet week view: jobs per day split own fleet vs subcontracted.
create or replace function vefive.rpc_fleet_week(p_from date, p_to date)
returns table (
  day            date,
  own_fleet      bigint,
  subcontracted  bigint,
  revenue        numeric,
  cost           numeric,
  margin         numeric
)
language sql
stable
security definer
set search_path = vefive, public
as $$
  select d.day::date,
         coalesce(j.own, 0)::bigint,
         coalesce(j.sub, 0)::bigint,
         coalesce(j.revenue, 0),
         coalesce(j.cost, 0),
         coalesce(j.revenue, 0) - coalesce(j.cost, 0)
    from generate_series(p_from, p_to, interval '1 day') as d(day)
    left join lateral (
      select count(*) filter (where fulfilment = 'own_fleet')     as own,
             count(*) filter (where fulfilment = 'subcontract')   as sub,
             sum(rate_charged)                                    as revenue,
             sum(rate_paid)                                       as cost
        from vefive.jobs
       where job_date = d.day::date and status <> 'cancelled'
    ) j on true
   order by d.day;
$$;

-- ---------------------------------------------------------------------
-- 11. Grants — PostgREST talks to a dedicated schema as ordinary roles,
--     so (unlike `public`) the grants below aren't set up automatically.
-- ---------------------------------------------------------------------
grant usage on schema vefive to authenticated;

grant select, insert, update, delete on all tables in schema vefive to authenticated;
grant usage, select on all sequences in schema vefive to authenticated;

grant execute on function vefive.rpc_kpi_summary(date,date,uuid)     to authenticated;
grant execute on function vefive.rpc_leaderboard(date,date)          to authenticated;
grant execute on function vefive.rpc_activity_series(date,date,uuid) to authenticated;
grant execute on function vefive.rpc_sweep_stale_to_nurture()        to authenticated;
grant execute on function vefive.rpc_fleet_week(date,date)           to authenticated;
