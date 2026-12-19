import { useState } from 'react'
import { ConfirmButton, Field, Header, Section } from '../components/ui'
import { ROLES, roleLabel, type Role } from '../data/roles'
import { useStore } from '../data/store'
import { DeleteAccount, NotificationSettings } from './Notifications'
import { signOut } from '../native/push'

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
  const { db, remote, role, can, setPreviewRole, resetSampleData, updateSettings: update } = useStore()
  const [taxRate, setTaxRate] = useState(String(db.settings.defaultTaxRate))
  const [terms, setTerms] = useState(db.settings.proposalTerms)
  const editable = can('settings')
  return (
    <>
      <Header title="Settings" onBack />
      <Section title="You">
        <ul className="list">
          <li className="member-row">
            <span><strong>{remote ? remote.org.email : 'Preview user'}</strong></span>
            <span><span className="role-pill">{roleLabel(role)}</span> at {db.settings.companyName}</span>
          </li>
        </ul>
        {setPreviewRole && (
          <div className="form pad">
            <Field label="Preview the app as">
              <select value={role} onChange={(e) => setPreviewRole(e.target.value as Role)}>
                {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}: {r.about}</option>)}
              </select>
            </Field>
            <p className="muted">Preview only. Online, each person's role is set by the owner or an admin.</p>
          </div>
        )}
      </Section>
      {(can('team') || can('bin')) && (
        <Section title="Company">
          <ul className="list">
            {can('team') && <li><a className="row" href="#/settings/team"><span className="row-main"><strong>Team</strong><small>Invite people and set their roles</small></span><span aria-hidden>›</span></a></li>}
            {can('settings') && <li><a className="row" href="#/settings/email"><span className="row-main"><strong>Email</strong><small>Send invites from your own email address</small></span><span aria-hidden>›</span></a></li>}
            {can('bin') && <li><a className="row" href="#/settings/bin"><span className="row-main"><strong>Recycle bin</strong><small>{db.bin.length} deleted {db.bin.length === 1 ? 'item' : 'items'}, kept 90 days</small></span><span aria-hidden>›</span></a></li>}
          </ul>
        </Section>
      )}
      {(editable || can('docs.read') || can('crm.read')) && (
        <Section title="Your business">
          <ul className="list">
            {editable && <li><a className="row" href="#/settings/company"><span className="row-main"><strong>Company details</strong><small>{db.settings.companyName}{db.settings.companyPhone ? ` · ${db.settings.companyPhone}` : ''}</small></span><span aria-hidden>›</span></a></li>}
            {editable && <li><a className="row" href="#/settings/brand"><span className="row-main"><strong>Logo and colors</strong><small>Make the app and your proposals look like your brand</small></span><span className="color-dots" aria-hidden><span style={{ background: db.settings.brandPrimary }} /><span style={{ background: db.settings.brandAccent }} /></span><span aria-hidden>›</span></a></li>}
            {can('docs.read') && <li><a className="row" href="#/settings/documents"><span className="row-main"><strong>Documents</strong><small>{db.documents.length} contracts, work orders, product sheets and color charts</small></span><span aria-hidden>›</span></a></li>}
            {can('crm.read') && <li><a className="row" href="#/settings/calendar"><span className="row-main"><strong>Calendars</strong><small>Google Calendar and your iPhone's Calendar app</small></span><span aria-hidden>›</span></a></li>}
            {editable && <li><a className="row" href="#/setup"><span className="row-main"><strong>Guided setup</strong><small>Walk through the setup steps again</small></span><span aria-hidden>›</span></a></li>}
          </ul>
        </Section>
      )}
      {editable && (
        <>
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
        </>
      )}
      {!editable && can('money.read') && (
        <Section title="Proposals">
          <ul className="list">
            <li><a className="row" href="#/settings/catalog"><span className="row-main"><strong>Price list</strong><small>View only</small></span><span aria-hidden>›</span></a></li>
          </ul>
        </Section>
      )}
      <NotificationSettings />
      {remote ? (
        <>
          <div className="pad spaced">
            <button className="btn wide" onClick={() => void signOut()}>Sign out</button>
          </div>
          <DeleteAccount />
        </>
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
