import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, isConfigured } from '../lib/supabase'
import type { Profile, Settings } from '../lib/types'

interface AuthValue {
  session: Session | null
  profile: Profile | null
  settings: Settings | null
  loading: boolean
  isManager: boolean
  refreshProfile: () => Promise<void>
  refreshSettings: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!isConfigured) { setLoading(false); return }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (!data.session) setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      if (!s) { setProfile(null); setLoading(false) }
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  // Load the profile + org settings once we know who is signed in.
  useEffect(() => {
    if (!session?.user) return
    let cancelled = false

    ;(async () => {
      setLoading(true)
      const [p, s] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle(),
        supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
      ])
      if (cancelled) return
      setProfile((p.data as Profile) ?? null)
      setSettings((s.data as Settings) ?? null)
      setLoading(false)
    })()

    return () => { cancelled = true }
  }, [session?.user?.id])

  const refreshProfile = async () => {
    if (!session?.user) return
    const { data } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
    setProfile((data as Profile) ?? null)
  }

  const refreshSettings = async () => {
    const { data } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle()
    setSettings((data as Settings) ?? null)
  }

  const signOut = async () => {
    await supabase.auth.signOut()
    setProfile(null)
    setSession(null)
  }

  const value = useMemo<AuthValue>(() => ({
    session,
    profile,
    settings,
    loading,
    isManager: profile?.role === 'manager',
    refreshProfile,
    refreshSettings,
    signOut,
  }), [session, profile, settings, loading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
