import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Alert, Button, Card, Field, Input } from '../components/ui'

type Mode = 'signin' | 'signup'

export default function Login() {
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null); setNotice(null)

    if (mode === 'signin') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setError(error.message)
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName || email.split('@')[0] } },
      })
      if (error) setError(error.message)
      else if (!data.session) {
        setNotice('Account created. Check your email to confirm it, then sign in.')
        setMode('signin')
      }
    }
    setBusy(false)
  }

  return (
    <div className="grid min-h-full place-items-center bg-gradient-to-br from-brand-800 via-brand-700 to-brand-900 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <div className="grid size-14 place-items-center rounded-2xl bg-accent-500 text-2xl font-bold text-white shadow-lg">
            V
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">Vefive Transport</h1>
            <p className="text-sm text-brand-200">Sales &amp; lead tracker</p>
          </div>
        </div>

        <Card className="p-6">
          <form onSubmit={onSubmit} className="space-y-4">
            {mode === 'signup' && (
              <Field label="Full name" required>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jane Smith"
                  autoComplete="name"
                  required
                />
              </Field>
            )}

            <Field label="Email" required>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@vefivetransport.co.uk"
                autoComplete="email"
                required
              />
            </Field>

            <Field label="Password" required hint={mode === 'signup' ? 'At least 6 characters.' : undefined}>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                minLength={6}
                required
              />
            </Field>

            {error && <Alert tone="error">{error}</Alert>}
            {notice && <Alert tone="success">{notice}</Alert>}

            <Button type="submit" loading={busy} className="w-full" size="lg">
              {mode === 'signin' ? 'Sign in' : 'Create account'}
            </Button>
          </form>

          <p className="mt-4 text-center text-xs text-slate-500">
            {mode === 'signin' ? 'Need an account?' : 'Already have an account?'}{' '}
            <button
              type="button"
              onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null) }}
              className="font-medium text-brand-700 hover:underline"
            >
              {mode === 'signin' ? 'Create one' : 'Sign in'}
            </button>
          </p>
        </Card>

        <p className="mt-4 text-center text-xs text-brand-200">
          The first account created becomes the manager.
        </p>
      </div>
    </div>
  )
}
