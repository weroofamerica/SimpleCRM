import { useState, type FormEvent } from 'react'
import { Activity } from '../components/Activity'
import { ChipPicker, Empty, Field, Header, Section, TrashButton } from '../components/ui'
import { newId, useStore } from '../data/store'
import { stageLabel, type Contact, type ContactKind } from '../data/types'
import { mapHref, money, telHref, timeAgo } from '../format'
import { back, go } from '../router'

export function ContactList() {
  const { db } = useStore()
  const [q, setQ] = useState('')
  const [tag, setTag] = useState<string[]>([])
  const needle = q.trim().toLowerCase()
  const rows = db.contacts
    .filter((c) => !tag.length || c.tags.includes(tag[0]))
    .filter((c) => !needle || [c.name, c.company, c.phone, c.email, c.address].some((v) => v?.toLowerCase().includes(needle)))
    .sort((a, b) => a.name.localeCompare(b.name))

  return (
    <>
      <Header title="Contacts" />
      <div className="pad">
        <input className="search" type="search" placeholder="Search name, phone, address…" value={q} onChange={(e) => setQ(e.target.value)} />
        <ChipPicker options={db.settings.contactTags} value={tag} onChange={setTag} />
      </div>
      {rows.length === 0 ? (
        <Empty>No contacts match.</Empty>
      ) : (
        <ul className="list">
          {rows.map((c) => (
            <li key={c.id}>
              <a className="row" href={`#/contacts/${c.id}`}>
                <span className="avatar" aria-hidden>{c.kind === 'business' ? '▣' : c.name.replace(/^Sample: /, '')[0]}</span>
                <span className="row-main">
                  <strong>{c.name}</strong>
                  <small>{[c.tags.join(', '), c.phone].filter(Boolean).join(' · ')}</small>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

export function ContactDetail({ id }: { id: string }) {
  const { db, can } = useStore()
  const c = db.contacts.find((x) => x.id === id)
  if (!c) return <><Header title="Contact" onBack /><Empty>This contact isn't here. It may have been deleted.</Empty></>
  const deals = db.deals.filter((d) => d.contactId === c.id)
  const appts = db.appointments.filter((a) => a.contactId === c.id).sort((a, b) => b.start.localeCompare(a.start))

  return (
    <>
      <Header title={c.name} onBack action={can('crm.write') ? <a href={`#/contacts/${c.id}/edit`}>Edit</a> : undefined} />
      <div className="pad">
        <div className="actions">
          {c.phone && <a className="btn call" href={telHref(c.phone)}>Call</a>}
          {c.phone && <a className="btn" href={`sms:${c.phone.replace(/[^\d+]/g, '')}`}>Text</a>}
          {c.address && <a className="btn map" href={mapHref(c.address)} target="_blank" rel="noreferrer">Map</a>}
          {c.email && <a className="btn" href={`mailto:${c.email}`}>Email</a>}
        </div>
        <dl className="facts">
          {c.company && <><dt>Company</dt><dd>{c.company}</dd></>}
          {c.phone && <><dt>Phone</dt><dd>{c.phone}</dd></>}
          {c.email && <><dt>Email</dt><dd>{c.email}</dd></>}
          {c.address && <><dt>Address</dt><dd>{c.address}</dd></>}
          {c.tags.length > 0 && <><dt>Tags</dt><dd>{c.tags.join(', ')}</dd></>}
          {c.leadSource && <><dt>Lead source</dt><dd>{c.leadSource}</dd></>}
          <dt>Added</dt><dd>{timeAgo(c.createdAt)}</dd>
        </dl>
        {c.notes && <p className="notes">{c.notes}</p>}
      </div>

      <Section title="Deals" action={can('crm.write') ? <a href={`#/deals/new/${c.id}`}>+ New deal</a> : undefined}>
        {deals.length === 0 ? <Empty>No deals yet.</Empty> : (
          <ul className="list">
            {deals.map((d) => (
              <li key={d.id}>
                <a className="row" href={`#/deals/${d.id}`}>
                  <span className="row-main"><strong>{d.title}</strong><small>{stageLabel(d.stage)}</small></span>
                  {can('money.read') && <span className="row-value">{money(d.value)}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Appointments" action={can('schedule.write') ? <a href={`#/calendar/new/contact/${c.id}`}>+ Schedule</a> : undefined}>
        {appts.length === 0 ? <Empty>None scheduled.</Empty> : (
          <ul className="list">
            {appts.map((a) => (
              <li key={a.id}>
                <a className="row" href={`#/calendar/${a.id}`}>
                  <span className="row-main">
                    <strong>{a.title}</strong>
                    <small>{new Date(a.start).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Activity contactId={c.id} />
      <div className="pad">
        <TrashButton kind="contact" id={c.id} label="Delete customer" onDone={() => go('/contacts')}
          extra={deals.length ? `Tap again to move them and ${deals.length} deal(s) to the recycle bin` : undefined} />
      </div>
    </>
  )
}

export function ContactForm({ id }: { id?: string }) {
  const { db, upsertContact } = useStore()
  const existing = id ? db.contacts.find((x) => x.id === id) : undefined
  const [c, setC] = useState<Contact>(
    existing ?? { id: newId(), kind: 'person', name: '', tags: ['Homeowner'], createdAt: new Date().toISOString() },
  )
  const set = <K extends keyof Contact>(k: K, v: Contact[K]) => setC((x) => ({ ...x, [k]: v }))

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!c.name.trim()) return
    upsertContact({ ...c, name: c.name.trim() })
    if (existing) back()
    else go(`/contacts/${c.id}`)
  }

  return (
    <>
      <Header title={existing ? 'Edit contact' : 'New contact'} onBack />
      <form className="form pad" onSubmit={save}>
        <div className="segmented">
          {(['person', 'business'] as ContactKind[]).map((k) => (
            <button type="button" key={k} className={c.kind === k ? 'on' : ''} onClick={() => set('kind', k)}>
              {k === 'person' ? 'Person' : 'Business'}
            </button>
          ))}
        </div>
        <Field label="Name *"><input required autoFocus value={c.name} onChange={(e) => set('name', e.target.value)} /></Field>
        {c.kind === 'person' && (
          <Field label="Company"><input value={c.company ?? ''} onChange={(e) => set('company', e.target.value)} /></Field>
        )}
        <Field label="Phone"><input type="tel" inputMode="tel" value={c.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Email"><input type="email" value={c.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Address"><input value={c.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="Tags"><ChipPicker multi options={db.settings.contactTags} value={c.tags} onChange={(v) => set('tags', v)} /></Field>
        <Field label="Lead source">
          <ChipPicker options={db.settings.leadSources} value={c.leadSource ? [c.leadSource] : []} onChange={(v) => set('leadSource', v[0])} />
        </Field>
        <Field label="Notes"><textarea rows={3} value={c.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
        <button className="btn primary wide" type="submit">Save</button>
      </form>
    </>
  )
}
