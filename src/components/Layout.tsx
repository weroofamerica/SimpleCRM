import type { ReactNode } from 'react'
import { isFieldRole, type Permission } from '../data/roles'
import { useStore } from '../data/store'

const TABS: { path: string; label: string; icon: string; perm?: Permission }[] = [
  { path: '', label: 'Home', icon: '⌂' },
  { path: 'deals', label: 'Deals', icon: '↗', perm: 'crm.read' },
  { path: 'proposals', label: 'Proposals', icon: '✎', perm: 'money.read' },
  { path: 'contacts', label: 'Contacts', icon: '☺', perm: 'crm.read' },
  { path: 'calendar', label: 'Calendar', icon: '▦', perm: 'crm.read' },
]

export function Layout({ section, children, fab }: {
  section: string; children: ReactNode; fab?: { label: string; href: string; perm: Permission }
}) {
  const { syncError, can, role } = useStore()
  const tabs = isFieldRole(role) ? [TABS[0], { path: 'settings', label: 'Settings', icon: '⚙' }] : TABS.filter((t) => !t.perm || can(t.perm))
  return (
    <div className="app">
      {syncError && <p className="sync-error" role="alert">{syncError}</p>}
      <main className="content">{children}</main>
      {fab && can(fab.perm) && (
        <a className="fab" href={fab.href} aria-label={fab.label}>
          <span aria-hidden>+</span>
        </a>
      )}
      <nav className="tabbar">
        {tabs.map((t) => (
          <a key={t.label} href={`#/${t.path}`} className={section === t.path ? 'active' : ''}>
            <span className="tab-icon" aria-hidden>{t.icon}</span>
            {t.label}
          </a>
        ))}
      </nav>
    </div>
  )
}
