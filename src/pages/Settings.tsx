import { useState } from 'react'
import { ConfirmButton, Field, Header, Section } from '../components/ui'
import { useStore } from '../data/store'
import { supabase } from '../data/supabase'

function ListEditor({ items, onChange }: { items: string[]; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (v && !items.includes(v)) onChange([...items, v])
    setDraft('')
  }
  return (
    <div className="pad-x">
      <div className="chips">
        {items.map((t) => (
          <span key={t} className="chip on">
            {t} <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(items.filter((x) => x !== t))}>×</button>
          </span>
        ))}
      </div>
      <div className="inline-add">
        <input value={draft} placeholder="Add…" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
        <button type="button" className="btn" onClick={add}>Add</button>
      </div>
    </div>
  )
}

export function SettingsPage() {
  const { db, remote, resetSampleData, updateSettings: update } = useStore()
  // Typing the company name saves on blur, so each keystroke doesn't become a server write.
  const [name, setName] = useState(db.settings.companyName)
  const [taxRate, setTaxRate] = useState(String(db.settings.defaultTaxRate))
  const [terms, setTerms] = useState(db.settings.proposalTerms)
  return (
    <>
      <Header title="Settings" onBack />
      <div className="form pad">
        <Field label="Company name">
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== db.settings.companyName && update({ companyName: name.trim() })} />
        </Field>
      </div>
      <Section title="Proposals">
        <ul className="list">
          <li><a className="row" href="#/settings/catalog"><span className="row-main"><strong>Price list</strong><small>{db.catalog.length} items you can add to proposals</small></span><span aria-hidden>›</span></a></li>
        </ul>
        <div className="form pad">
          <Field label="Default tax rate (%)">
            <input type="number" inputMode="decimal" min={0} step="any" value={taxRate} onChange={(e) => setTaxRate(e.target.value)}
              onBlur={() => Number(taxRate) !== db.settings.defaultTaxRate && update({ defaultTaxRate: Math.max(0, Number(taxRate) || 0) })} />
          </Field>
          <Field label="Default terms">
            <textarea rows={4} value={terms} onChange={(e) => setTerms(e.target.value)} onBlur={() => terms !== db.settings.proposalTerms && update({ proposalTerms: terms })} />
          </Field>
        </div>
      </Section>
      <Section title="Contact tags"><ListEditor items={db.settings.contactTags} onChange={(v) => update({ contactTags: v })} /></Section>
      <Section title="Lead sources"><ListEditor items={db.settings.leadSources} onChange={(v) => update({ leadSources: v })} /></Section>
      {remote ? (
        <Section title="Team">
          <p className="pad-x">
            To add someone, have them open SimpleCRM, create an account, and enter this join code:
          </p>
          <p className="join-code">{remote.org.joinCode}</p>
          <div className="pad">
            <button className="btn wide" onClick={() => void supabase?.auth.signOut()}>Sign out</button>
          </div>
        </Section>
      ) : (
        <Section title="Data">
          <p className="muted pad-x">This preview keeps data on this device only. The full version signs in and syncs across phones.</p>
          {resetSampleData && (
            <div className="pad">
              <ConfirmButton label="Reset to sample data" confirmLabel="Tap again to replace everything" onConfirm={resetSampleData} />
            </div>
          )}
        </Section>
      )}
    </>
  )
}
