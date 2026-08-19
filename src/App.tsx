import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import { isConfigured } from './lib/supabase'
import Layout from './components/Layout'
import { Alert, Card, LoadingBlock } from './components/ui'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Leads from './pages/Leads'
import LeadDetail from './pages/LeadDetail'
import Import from './pages/Import'
import Quotes from './pages/Quotes'
import Jobs from './pages/Jobs'
import FleetWeek from './pages/FleetWeek'
import Team from './pages/Team'
import SettingsPage from './pages/Settings'

function SetupNotice() {
  return (
    <div className="grid min-h-full place-items-center p-6">
      <Card className="max-w-lg p-6">
        <h1 className="text-lg font-semibold text-slate-900">Supabase isn’t connected yet</h1>
        <p className="mt-2 text-sm text-slate-600">
          This build has no Supabase credentials. Add them and redeploy:
        </p>
        <ul className="mt-3 space-y-2 text-sm text-slate-600">
          <li>
            <strong>Local:</strong> copy <code className="rounded bg-slate-100 px-1">.env.example</code> to{' '}
            <code className="rounded bg-slate-100 px-1">.env</code> and fill in both values.
          </li>
          <li>
            <strong>GitHub Pages:</strong> add <code className="rounded bg-slate-100 px-1">VITE_SUPABASE_URL</code> and{' '}
            <code className="rounded bg-slate-100 px-1">VITE_SUPABASE_ANON_KEY</code> as repository
            secrets, then re-run the deploy workflow.
          </li>
        </ul>
        <p className="mt-4 text-xs text-slate-500">
          Full walkthrough is in the project README.
        </p>
      </Card>
    </div>
  )
}

export default function App() {
  const { session, profile, loading } = useAuth()

  if (!isConfigured) return <SetupNotice />
  if (loading) return <LoadingBlock label="Signing you in…" />
  if (!session) return <Login />

  // The signup trigger creates the profile; if it is missing something went
  // wrong with the schema install and every query would fail confusingly.
  if (!profile) {
    return (
      <div className="grid min-h-full place-items-center p-6">
        <Card className="max-w-lg p-6">
          <Alert tone="error">
            Signed in, but no profile row exists for this account. Run
            <code className="mx-1 rounded bg-white/60 px-1">supabase/schema.sql</code>
            in the Supabase SQL editor, then sign out and back in.
          </Alert>
        </Card>
      </div>
    )
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="leads" element={<Leads />} />
        <Route path="leads/:id" element={<LeadDetail />} />
        <Route path="import" element={<Import />} />
        <Route path="quotes" element={<Quotes />} />
        <Route path="jobs" element={<Jobs />} />
        <Route path="fleet" element={<FleetWeek />} />
        <Route path="team" element={profile.role === 'manager' ? <Team /> : <Navigate to="/" replace />} />
        <Route path="settings" element={profile.role === 'manager' ? <SettingsPage /> : <Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
