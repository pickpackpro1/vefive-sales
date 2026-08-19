import { useCallback, useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { LeaderboardRow, Profile, UserRole } from '../lib/types'
import {
  Alert, Button, Card, CardHeader, EmptyState, Input, LoadingBlock, PageHeader, Select, cx,
} from '../components/ui'
import { dateRange, money, num, pct } from '../lib/format'

export default function Team() {
  const { profile: me, refreshProfile } = useAuth()
  const [reps, setReps] = useState<Profile[]>([])
  const [board, setBoard] = useState<LeaderboardRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const week = dateRange('week')

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    const [repsRes, boardRes] = await Promise.all([
      supabase.from('profiles').select('*').order('role').order('full_name'),
      supabase.rpc('rpc_leaderboard', { p_from: week.from, p_to: week.to }),
    ])
    if (repsRes.error) setError(repsRes.error.message)
    setReps((repsRes.data as Profile[]) ?? [])
    setBoard((boardRes.data as LeaderboardRow[]) ?? [])
    setLoading(false)
  }, [week.from, week.to])

  useEffect(() => { void load() }, [load])

  async function patch(id: string, changes: Partial<Profile>) {
    setSavingId(id); setError(null); setNotice(null)
    setReps((prev) => prev.map((r) => (r.id === id ? { ...r, ...changes } : r)))

    const { error } = await supabase.from('profiles').update(changes).eq('id', id)
    setSavingId(null)

    if (error) { setError(error.message); void load(); return }
    setNotice('Saved.')
    if (id === me?.id) void refreshProfile()
  }

  const stats = (id: string) => board.find((b) => b.user_id === id)

  return (
    <>
      <PageHeader
        title="Team"
        subtitle="Roles and weekly targets. Targets drive the progress bars on the dashboard."
      />

      <div className="space-y-5 p-4 sm:p-6">
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}

        <Alert tone="info">
          New people join by creating an account on the sign-in screen. They start as a
          <strong> rep</strong> — promote them here if they need to see everyone&rsquo;s leads.
        </Alert>

        {loading ? (
          <LoadingBlock />
        ) : reps.length === 0 ? (
          <EmptyState icon={<Users className="size-10" />} title="No team members yet" />
        ) : (
          <div className="space-y-4">
            {reps.map((r) => {
              const s = stats(r.id)
              return (
                <Card key={r.id} className={cx(!r.active && 'opacity-60')}>
                  <CardHeader
                    title={
                      <span className="flex items-center gap-2">
                        {r.full_name ?? r.email}
                        {r.id === me?.id && <span className="text-xs font-normal text-brand-600">you</span>}
                      </span>
                    }
                    subtitle={r.email ?? undefined}
                    action={
                      <div className="flex items-center gap-2">
                        <Select
                          className="w-auto"
                          value={r.role}
                          disabled={r.id === me?.id}
                          onChange={(e) => patch(r.id, { role: e.target.value as UserRole })}
                          title={r.id === me?.id ? 'You cannot change your own role' : undefined}
                        >
                          <option value="rep">Rep</option>
                          <option value="manager">Manager</option>
                        </Select>
                        <Button
                          variant={r.active ? 'secondary' : 'primary'}
                          size="sm"
                          disabled={r.id === me?.id}
                          loading={savingId === r.id}
                          onClick={() => patch(r.id, { active: !r.active })}
                        >
                          {r.active ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      </div>
                    }
                  />

                  <div className="grid gap-4 p-4 lg:grid-cols-2">
                    <div>
                      <p className="mb-2 text-xs font-medium text-slate-700">Weekly targets</p>
                      <div className="grid grid-cols-3 gap-2">
                        <TargetInput
                          label="Dials"
                          value={r.target_dials}
                          onCommit={(v) => patch(r.id, { target_dials: v })}
                        />
                        <TargetInput
                          label="DMs reached"
                          value={r.target_contacts}
                          onCommit={(v) => patch(r.id, { target_contacts: v })}
                        />
                        <TargetInput
                          label="Quotes out"
                          value={r.target_quotes}
                          onCommit={(v) => patch(r.id, { target_quotes: v })}
                        />
                      </div>
                    </div>

                    <div>
                      <p className="mb-2 text-xs font-medium text-slate-700">This week so far</p>
                      <div className="grid grid-cols-4 gap-2 text-center">
                        <Mini label="Dials" value={num(s?.dials ?? 0)} sub={`/${num(r.target_dials)}`} />
                        <Mini label="Reached" value={num(s?.dm_reached ?? 0)} sub={pct(s?.connect_rate ?? 0)} />
                        <Mini label="Quotes" value={num(s?.quotes_sent ?? 0)} sub={`/${num(r.target_quotes)}`} />
                        <Mini label="Won" value={money(s?.revenue_won ?? 0)} />
                      </div>
                    </div>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}

/** Number input that only writes on blur / Enter, so we don't save per keystroke. */
function TargetInput({ label, value, onCommit }: {
  label: string; value: number; onCommit: (v: number) => void
}) {
  const [local, setLocal] = useState(String(value))
  useEffect(() => { setLocal(String(value)) }, [value])

  const commit = () => {
    const n = Math.max(0, Math.round(Number(local) || 0))
    if (n !== value) onCommit(n)
    else setLocal(String(value))
  }

  return (
    <label className="block">
      <span className="mb-1 block text-xs text-slate-500">{label}</span>
      <Input
        type="number"
        min={0}
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      />
    </label>
  )
}

function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2 py-2.5 ring-1 ring-slate-200">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-sm font-semibold tabular text-slate-900">{value}</p>
      {sub && <p className="text-xs text-slate-400 tabular">{sub}</p>}
    </div>
  )
}
