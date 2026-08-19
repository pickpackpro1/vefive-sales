import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * True when the build was given Supabase credentials. The app renders a setup
 * screen instead of a login form when this is false, so a misconfigured deploy
 * explains itself rather than throwing on first query.
 */
export const isConfigured = Boolean(url && anonKey)

export const supabase = createClient(
  url ?? 'https://placeholder.supabase.co',
  anonKey ?? 'placeholder',
  {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    // This Supabase project is shared with other apps, so this app's tables
    // live in their own `vefive` schema rather than `public`. Must also be
    // added under Project Settings → API → Exposed schemas.
    db: { schema: 'vefive' },
  },
)
