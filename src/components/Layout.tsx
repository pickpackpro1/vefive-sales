import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  BarChart3, Building2, CalendarRange, FileText, LogOut, Menu, Settings as SettingsIcon,
  Truck, Upload, Users, X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { cx } from './ui'
import { initials } from '../lib/format'

const NAV = [
  { to: '/',         label: 'Dashboard',  icon: BarChart3,     end: true },
  { to: '/leads',    label: 'Leads',      icon: Building2 },
  { to: '/import',   label: 'Import',     icon: Upload },
  { to: '/quotes',   label: 'Quotes',     icon: FileText },
  { to: '/jobs',     label: 'Jobs',       icon: Truck },
  { to: '/fleet',    label: 'Fleet week', icon: CalendarRange },
  { to: '/team',     label: 'Team',       icon: Users,          managerOnly: true },
  { to: '/settings', label: 'Settings',   icon: SettingsIcon,   managerOnly: true },
]

export default function Layout() {
  const { profile, settings, signOut, isManager } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()

  const items = NAV.filter((n) => !n.managerOnly || isManager)

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5 px-3">
      {items.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) => cx(
            'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
            isActive
              ? 'bg-brand-800 text-white'
              : 'text-brand-100 hover:bg-brand-800/60 hover:text-white',
          )}
        >
          <Icon className="size-4.5 shrink-0" />
          {label}
        </NavLink>
      ))}
    </nav>
  )

  const brand = (
    <div className="flex items-center gap-2.5 px-5 py-5">
      <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-500 text-lg font-bold text-white">
        V
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-white">
          {settings?.company_name ?? 'Vefive Transport'}
        </p>
        <p className="text-xs text-brand-200">Sales &amp; Leads</p>
      </div>
    </div>
  )

  const footer = (
    <div className="border-t border-brand-800 p-3">
      <div className="flex items-center gap-3 rounded-lg px-2 py-2">
        <div className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-600 text-xs font-semibold text-white">
          {initials(profile?.full_name)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white">{profile?.full_name ?? '—'}</p>
          <p className="text-xs capitalize text-brand-200">{profile?.role ?? ''}</p>
        </div>
        <button
          onClick={signOut}
          className="rounded-lg p-1.5 text-brand-200 transition hover:bg-brand-800 hover:text-white focus-brand"
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex h-full">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col bg-brand-700 lg:flex">
        {brand}
        {nav}
        {footer}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex h-full w-64 flex-col bg-brand-700">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-5 rounded-lg p-1 text-brand-200 hover:text-white"
              aria-label="Close menu"
            >
              <X className="size-5" />
            </button>
            {brand}
            {nav}
            {footer}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 focus-brand"
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
          <span className="text-sm font-semibold text-slate-800">
            {items.find((i) => i.to === location.pathname)?.label ?? 'Vefive Sales'}
          </span>
        </header>

        <main className="min-w-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
