import { useState } from 'react'
import { Field, Header, Section } from '../components/ui'
import { useStore } from '../data/store'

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
  const { db, resetSampleData, updateSettings: update } = useStore()
  return (
    <>
      <Header title="Settings" onBack />
      <div className="form pad">
        <Field label="Company name"><input value={db.settings.companyName} onChange={(e) => update({ companyName: e.target.value })} /></Field>
      </div>
      <Section title="Contact tags"><ListEditor items={db.settings.contactTags} onChange={(v) => update({ contactTags: v })} /></Section>
      <Section title="Lead sources"><ListEditor items={db.settings.leadSources} onChange={(v) => update({ leadSources: v })} /></Section>
      <Section title="Data">
        <p className="muted pad-x">This preview keeps your data on this device only. Syncing across phones comes with the server in a later step.</p>
        <div className="pad">
          <button className="btn danger wide" onClick={() => confirm('Replace everything with the sample data?') && resetSampleData()}>
            Reset to sample data
          </button>
        </div>
      </Section>
    </>
  )
}
