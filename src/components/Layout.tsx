import type { ReactNode } from 'react'
import { useStore } from '../data/store'

const TABS = [
  { path: '', label: 'Home', icon: '⌂' },
  { path: 'deals', label: 'Deals', icon: '↗' },
  { path: 'proposals', label: 'Proposals', icon: '✎' },
  { path: 'contacts', label: 'Contacts', icon: '☺' },
  { path: 'calendar', label: 'Calendar', icon: '▦' },
]

export function Layout({ section, children, fab }: { section: string; children: ReactNode; fab?: { label: string; href: string } }) {
  const { syncError } = useStore()
  return (
    <div className="app">
      {syncError && <p className="sync-error" role="alert">{syncError}</p>}
      <main className="content">{children}</main>
      {fab && (
        <a className="fab" href={fab.href} aria-label={fab.label}>
          <span aria-hidden>+</span>
        </a>
      )}
      <nav className="tabbar">
        {TABS.map((t) => (
          <a key={t.label} href={`#/${t.path}`} className={section === t.path ? 'active' : ''}>
            <span className="tab-icon" aria-hidden>{t.icon}</span>
            {t.label}
          </a>
        ))}
      </nav>
    </div>
  )
}
