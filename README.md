# Vefive Transport — Sales & Lead Tracker

A lead-to-cash tracker for the road haulage sales desk: prospecting lists, call
activity, KPIs against weekly targets, quotes with PDF output, and won work run
either on your own fleet or subcontracted to Haulage Exchange.

Static React app hosted on **GitHub Pages**, with **Supabase** (Postgres + Auth)
as the backend. There is no server to run or pay for.

---

## What it does

| Area | What you get |
|---|---|
| **Leads** | Full haulage qualification record — goods type, loads/week, collection area, lanes, vehicle needed, tail lift, ADR, current haulier and contract end date. Search, filter by status/owner, sort by longest untouched. |
| **Import** | CSV upload with automatic column mapping, plus paste-a-list that pulls phone numbers, postcodes, emails and websites out of Google Maps results. Duplicates (same company + postcode) are skipped. |
| **Calling** | One-tap outcome logging. The lead's pipeline stage advances automatically, callbacks set the next-action date, and wrong numbers auto-flag do-not-call. |
| **KPIs** | Dials, unique companies, decision-makers reached, connect rate, callbacks, quotes sent and quoted value, wins, win rate, revenue won, stale leads — per rep or whole team, today/week/month/30 days, with weekly target progress and a leaderboard. |
| **Quotes** | Single lane rate, day rate, or multi-lane rate card. Branded PDF with VAT and terms. Sent/accepted/lost tracking with the four loss reasons, and a "why we lose" breakdown. |
| **Jobs** | One-off or recurring bookings. Own fleet or Haulage Exchange with rate charged, rate paid, and margin in £ and %. POD / invoiced / paid ticked off inline. |
| **Fleet week** | Day-by-day view of the week: own fleet vs subbed out, with a capacity bar that warns when own-fleet work has hit the number of vehicles you have. |

Roles: **reps** see and work only their own leads; the **manager** sees
everything, sets weekly targets, and manages the fleet and quote settings.
The leaderboard shows team totals to everyone without exposing anyone else's
lead list — it runs through aggregate-only database functions.

---

## Setup

### 1. Create the Supabase project

1. Go to <https://supabase.com> → **New project**. Pick the London (eu-west-2)
   region so the data stays in the UK.
2. Save the database password somewhere safe.
3. Open **SQL Editor** → **New query**, paste the entire contents of
   [`supabase/schema.sql`](supabase/schema.sql), and run it. It creates every
   table, the row-level security policies, the KPI functions, and seeds the
   fleet with your 7.5t, 18t and artic.

   > **If this Supabase project is shared with other apps**, note that
   > everything here lives in its own `vefive` Postgres schema, not `public`
   > — so it can't collide with another app's tables of the same name. After
   > running the SQL, go to **Project Settings → API → Exposed schemas** and
   > add `vefive` to the list (`public` stays there too if other apps need
   > it). Skip this only if `vefive` is genuinely the sole app in the project.
4. Go to **Authentication → Providers → Email** and turn **Confirm email**
   off if you'd rather people sign in immediately without a confirmation link.

### 2. Get your keys

**Project Settings → API**. You need two values:

- `Project URL` → `VITE_SUPABASE_URL`
- `anon` / `public` key → `VITE_SUPABASE_ANON_KEY`

Both are safe in a browser bundle — the anon key can only do what row-level
security allows. **Never** put the `service_role` key in this project.

### 3. Run it locally

```bash
cp .env.example .env
```

Fill in the two values, then:

```bash
npm install && npm run dev
```

### 4. Deploy to GitHub Pages

Push the repo to GitHub, then:

1. **Settings → Secrets and variables → Actions → New repository secret.**
   Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. Push to `main`, or run the **Deploy to GitHub Pages** workflow manually.

The app lands at `https://<your-username>.github.io/<repo-name>/`. The workflow
sets the asset base path from the repo name automatically, so renaming the repo
just works.

### 5. First sign-in

The **first account created becomes the manager**. Create yours first, then have
each rep create their own — they'll come through as reps, and you can promote or
set their targets on the **Team** page.

---

## Day-to-day

**Building a call list.** Prospect in Google Maps or Sales Navigator, then either
export a CSV and upload it, or copy the results and paste them in. Set the source
and the owner once and it applies to the whole batch.

**Working the phone.** Open a lead, type a note if there's anything worth
recording, then tap the outcome. That's the whole interaction — the stage,
the next-action date and the activity log all update from that one tap.

**Quoting.** From the lead page, **New quote** → pick the basis → add lines →
download the PDF and send it from your own email. Mark it **sent** so it counts
towards the quotes KPI, then **won** or **lost** with a reason when they come
back. Winning a quote moves the lead to Won.

**Booking the work.** **New job** on a won lead. Recurring bookings generate one
row per date, so the fleet week view and the margin figures are always real jobs
rather than a rule to interpret.

---

## Notes on the design

**Connect rate** counts a dial as "reached a decision maker" for the outcomes
*Not interested, Call back, Info emailed, Quote requested* and *Won*. Gatekeeper
blocks, no answers and wrong numbers do not count. This definition lives in one
place — `public.is_dm_reached()` in the schema, mirrored by
`DM_REACHED_OUTCOMES` in `src/lib/constants.ts`. Change both together.

**Revenue won** on the sales dashboard is the value of *accepted quotes* in the
period. The margin figures on **Jobs** and **Fleet week** come from actual job
rates. They answer different questions and won't tie out to each other — that's
deliberate.

**Margin** is rate charged minus rate paid to the subcontractor. For own-fleet
jobs there's no subcontractor cost, so the figure shown is revenue, not true
margin — fuel, driver and vehicle costs aren't tracked here.

**Stale leads** drop into Nurture once they pass the day count set in Settings
(14 by default). The sweep runs when you click the banner on the dashboard. To
run it nightly instead, enable `pg_cron` in Supabase and schedule:

```sql
select cron.schedule(
  'nurture-sweep', '0 2 * * *',
  $$ update public.leads
        set status = 'nurture'
      where status in ('new','attempted','contacted','qualified')
        and last_activity_at < now() - make_interval(
              days => (select stale_days from public.settings where id = 1)) $$
);
```

**Duplicate protection** is a database-level unique index on lower-cased company
name plus postcode. It holds across every rep, so two people can't both import
the same company even though they can't see each other's leads.

---

## Not in this version

- **No email sending.** Quotes download as a PDF and you send them yourself.
- **No click-to-call.** Reps log the outcome with one tap after dialling.
- **No commission calculation.**
- **No CTPS screening.** Per your instruction. If that ever changes, each lead
  already carries a `do_not_call` flag the calling lists respect.

---

## Project layout

```
supabase/schema.sql        Complete database: tables, RLS, KPI functions, seed
src/lib/                   Supabase client, types, constants, formatting,
                           CSV/paste parsing, quote PDF generation
src/context/               Auth + profile + settings provider
src/components/            UI kit, layout, lead / quote / job forms
src/pages/                 Dashboard, Leads, LeadDetail, Import, Quotes,
                           Jobs, FleetWeek, Team, Settings
.github/workflows/         GitHub Pages build and deploy
```

```bash
npm run dev        # local dev server
npm run build      # typecheck + production build
npm run typecheck  # types only
```
