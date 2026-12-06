import { useState, type FormEvent } from 'react'
import { Activity } from '../components/Activity'
import { ChipPicker, Empty, Field, Header, Section, TrashButton } from '../components/ui'
import { newId, useStore } from '../data/store'
import { STAGES, kindLabel, proposalLabel, proposalStatusLabel, proposalTotals, stageLabel, type Contact, type Deal, type DealStage } from '../data/types'
import { mapHref, money, plural, telHref, timeAgo } from '../format'
import { back, go } from '../router'

export function DealPipeline({ stage }: { stage?: DealStage }) {
  const { db, can } = useStore()
  const current: DealStage = stage ?? 'new'
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const contact = (id: string) => db.contacts.find((c) => c.id === id)
  const deals = db.deals
    .filter((d) => d.stage === current)
    .filter((d) => !needle || [d.title, contact(d.contactId)?.name, d.address].some((v) => v?.toLowerCase().includes(needle)))
    .sort((a, b) => b.stageChangedAt.localeCompare(a.stageChangedAt))
  const total = deals.reduce((n, d) => n + d.value, 0)

  return (
    <>
      <Header title="Deals" />
      <div className="pad">
        <input className="search" type="search" placeholder="Search deals…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="stage-tabs" role="tablist">
        {STAGES.map((s) => (
          <a key={s.id} role="tab" ref={s.id === current ? (el) => el?.scrollIntoView({ inline: 'center', block: 'nearest' }) : undefined} aria-selected={s.id === current} href={`#/deals/stage/${s.id}`} className={`stage-tab s-${s.id} ${s.id === current ? 'on' : ''}`}>
            {s.label} <span className="count">{db.deals.filter((d) => d.stage === s.id).length}</span>
          </a>
        ))}
      </div>
      <p className="subtotal">{plural(deals.length, 'deal')}{can('money.read') && <> · {money(total)}</>}</p>
      {deals.length === 0 ? <Empty>No deals in {stageLabel(current)}.</Empty> : (
        <div className="cards">
          {deals.map((d) => {
            const c = contact(d.contactId)
            const address = d.address || c?.address
            return (
              <article key={d.id} className="card">
                <a className="card-head" href={`#/deals/${d.id}`}>
                  <strong>{c?.name ?? 'Unknown contact'}</strong>
                  {can('money.read') && <span className="card-value">{money(d.value)}</span>}
                </a>
                <a className="card-title" href={`#/deals/${d.id}`}>{d.title}</a>
                <div className="actions">
                  {c?.phone && <a className="btn call" href={telHref(c.phone)}>Call</a>}
                  {address && <a className="btn map" href={mapHref(address)} target="_blank" rel="noreferrer">Map</a>}
                </div>
                <div className="card-foot">
                  {d.leadSource && <span className="tag">{d.leadSource}</span>}
                  <span className="muted">{timeAgo(d.stageChangedAt)} in stage</span>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </>
  )
}

export function DealDetail({ id }: { id: string }) {
  const { db, moveDeal, can } = useStore()
  const d = db.deals.find((x) => x.id === id)
  if (!d) return <><Header title="Deal" onBack /><Empty>This deal isn't here. It may have been deleted.</Empty></>
  const c = db.contacts.find((x) => x.id === d.contactId)
  const address = d.address || c?.address
  const appts = db.appointments.filter((a) => a.dealId === d.id).sort((a, b) => a.start.localeCompare(b.start))
  const proposals = db.proposals.filter((p) => p.dealId === d.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <>
      <Header title={d.title} onBack action={can('crm.write') ? <a href={`#/deals/${d.id}/edit`}>Edit</a> : undefined} />
      <div className="pad">
        {can('money.read') && <p className="big-value">{money(d.value)}</p>}
        {c && <p><a href={`#/contacts/${c.id}`}>{c.name}</a></p>}
        <div className="actions">
          {c?.phone && <a className="btn call" href={telHref(c.phone)}>Call</a>}
          {c?.phone && <a className="btn" href={`sms:${c.phone.replace(/[^\d+]/g, '')}`}>Text</a>}
          {address && <a className="btn map" href={mapHref(address)} target="_blank" rel="noreferrer">Map</a>}
        </div>
      </div>
      <Section title="Stage">
        <div className="stage-picker">
          {STAGES.map((s) => (
            <button key={s.id} className={`stage-tab s-${s.id} ${d.stage === s.id ? 'on' : ''}`} disabled={!can('crm.write')} onClick={() => moveDeal(d.id, s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <p className="muted pad-x">Moved to {stageLabel(d.stage)} {timeAgo(d.stageChangedAt)}.</p>
      </Section>
      <div className="pad">
        <dl className="facts">
          {address && <><dt>Job address</dt><dd>{address}</dd></>}
          {d.leadSource && <><dt>Lead source</dt><dd>{d.leadSource}</dd></>}
          <dt>Created</dt><dd>{timeAgo(d.createdAt)}</dd>
        </dl>
        {d.notes && <p className="notes">{d.notes}</p>}
      </div>
      {can('money.read') && <Section title="Proposals" action={can('proposal.write') ? <a href={`#/proposals/new/${d.id}`}>+ New proposal</a> : undefined}>
        {proposals.length === 0 ? <Empty>No proposal yet.</Empty> : (
          <ul className="list">
            {proposals.map((p) => (
              <li key={p.id}>
                <a className="row" href={`#/proposals/${p.id}`}>
                  <span className="row-main"><strong>{proposalLabel(p)}</strong><small>{p.voidedAt ? 'Void' : proposalStatusLabel(p.status)}</small></span>
                  <span className="row-value">{money(proposalTotals(p).total)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>}
      <Section title="Appointments" action={can('schedule.write') ? <a href={`#/calendar/new/deal/${d.id}`}>+ Schedule</a> : undefined}>
        {appts.length === 0 ? <Empty>None scheduled.</Empty> : (
          <ul className="list">
            {appts.map((a) => (
              <li key={a.id}>
                <a className="row" href={`#/calendar/${a.id}`}>
                  <span className="row-main">
                    <strong>{a.title}</strong>
                    <small>{kindLabel(a.kind)} · {new Date(a.start).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Activity dealId={d.id} />
      <div className="pad"><TrashButton kind="deal" id={d.id} label="Delete deal" onDone={() => go('/deals')} /></div>
    </>
  )
}

/** New or edit deal. A new deal can create its contact in the same form, so a lead takes one screen. */
export function DealForm({ id, contactId }: { id?: string; contactId?: string }) {
  const { db, upsertDeal, upsertContact } = useStore()
  const existing = id ? db.deals.find((x) => x.id === id) : undefined
  const now = new Date().toISOString()
  const [d, setD] = useState<Deal>(
    existing ?? { id: newId(), contactId: contactId ?? '', title: '', value: 0, stage: 'new', createdAt: now, stageChangedAt: now },
  )
  const [newContact, setNewContact] = useState(!existing && !contactId)
  const [nc, setNc] = useState({ name: '', phone: '', address: '' })
  const set = <K extends keyof Deal>(k: K, v: Deal[K]) => setD((x) => ({ ...x, [k]: v }))

  const save = (e: FormEvent) => {
    e.preventDefault()
    let deal = { ...d, title: d.title.trim() || 'Roofing job' }
    if (newContact) {
      if (!nc.name.trim()) return
      const c: Contact = {
        id: newId(), kind: 'person', name: nc.name.trim(), phone: nc.phone || undefined, address: nc.address || undefined,
        tags: ['Homeowner'], leadSource: d.leadSource, createdAt: now,
      }
      upsertContact(c)
      deal = { ...deal, contactId: c.id, address: deal.address || c.address }
    } else if (!deal.contactId) return
    if (existing && existing.stage !== deal.stage) deal.stageChangedAt = new Date().toISOString()
    upsertDeal(deal)
    if (existing) back()
    else go(`/deals/${deal.id}`)
  }

  const contacts = [...db.contacts].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      <Header title={existing ? 'Edit deal' : 'New lead'} onBack />
      <form className="form pad" onSubmit={save}>
        {!existing && (
          <div className="segmented">
            <button type="button" className={newContact ? 'on' : ''} onClick={() => setNewContact(true)}>New customer</button>
            <button type="button" className={!newContact ? 'on' : ''} onClick={() => setNewContact(false)}>Existing contact</button>
          </div>
        )}
        {newContact ? (
          <>
            <Field label="Customer name *"><input required autoFocus value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /></Field>
            <Field label="Phone"><input type="tel" inputMode="tel" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} /></Field>
            <Field label="Address"><input value={nc.address} onChange={(e) => setNc({ ...nc, address: e.target.value })} /></Field>
          </>
        ) : (
          <Field label="Contact *">
            <select required value={d.contactId} onChange={(e) => set('contactId', e.target.value)}>
              <option value="">Choose a contact…</option>
              {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="What's the job?"><input placeholder="e.g. Full tear-off and re-roof" value={d.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="Estimated value ($)">
          <input type="number" inputMode="decimal" min={0} step="any" value={d.value || ''} onChange={(e) => set('value', Number(e.target.value) || 0)} />
        </Field>
        {!newContact && <Field label="Job address (if different)"><input value={d.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Field>}
        <Field label="Stage">
          <select value={d.stage} onChange={(e) => set('stage', e.target.value as DealStage)}>
            {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Lead source">
          <ChipPicker options={db.settings.leadSources} value={d.leadSource ? [d.leadSource] : []} onChange={(v) => set('leadSource', v[0])} />
        </Field>
        <Field label="Notes"><textarea rows={3} value={d.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
        <button className="btn primary wide" type="submit">Save</button>
      </form>
    </>
  )
}
