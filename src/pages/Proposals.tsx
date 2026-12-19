import { useState, type FormEvent } from 'react'
import { ProposalDocument } from '../components/ProposalDocument'
import { companyOf, useOpenDocument } from '../data/docs'
import { Empty, Field, Header, Section, TrashButton } from '../components/ui'
import { newId, useStore } from '../data/store'
import {
  categoryLabel, DOCUMENT_CATEGORIES, PROPOSAL_STATUSES, proposalLabel, proposalStatusLabel, proposalTotals,
  type CatalogItem, type CompanyDocument, type Proposal, type ProposalLine, type ProposalStatus,
} from '../data/types'
import { customerLink, money, money2, secretToken, timeAgo } from '../format'
import { back, go } from '../router'

function StatusBadge({ status, voided }: { status: ProposalStatus; voided?: boolean }) {
  if (voided) return <span className="badge st-void">Void</span>
  return <span className={`badge st-${status}`}>{proposalStatusLabel(status)}</span>
}

/** Signed proposals are never deleted. An owner or admin can void one, with a reason that goes in the change log. */
function VoidProposal({ id }: { id: string }) {
  const { voidProposal } = useStore()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  if (!open) return <button className="btn danger wide" onClick={() => setOpen(true)}>Void this signed proposal</button>
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) voidProposal(id, reason.trim()) }}>
      <Field label="Why is it being voided? *"><input required autoFocus value={reason} placeholder="e.g. Customer cancelled the job" onChange={(e) => setReason(e.target.value)} /></Field>
      <p className="muted">The proposal and signature stay on file, marked Void. This can't be undone.</p>
      <div className="actions">
        <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn danger armed">Void proposal</button>
      </div>
    </form>
  )
}

export function ProposalList({ status }: { status?: ProposalStatus }) {
  const { db } = useStore()
  const deal = (id: string) => db.deals.find((d) => d.id === id)
  const contactName = (dealId: string) => db.contacts.find((c) => c.id === deal(dealId)?.contactId)?.name
  const list = db.proposals
    .filter((p) => !status || p.status === status)
    .sort((a, b) => (b.sentAt ?? b.createdAt).localeCompare(a.sentAt ?? a.createdAt))
  const total = list.reduce((n, p) => n + proposalTotals(p).total, 0)

  return (
    <>
      <Header title="Proposals" />
      <div className="stage-tabs">
        <a href="#/proposals" className={`stage-tab ${!status ? 'on' : ''}`}>All <span className="count">{db.proposals.length}</span></a>
        {PROPOSAL_STATUSES.map((s) => (
          <a key={s.id} href={`#/proposals/status/${s.id}`} className={`stage-tab ${status === s.id ? 'on' : ''}`}>
            {s.label} <span className="count">{db.proposals.filter((p) => p.status === s.id).length}</span>
          </a>
        ))}
      </div>
      <p className="subtotal">{list.length} {list.length === 1 ? 'proposal' : 'proposals'} · {money(total)}</p>
      {list.length === 0 ? (
        <Empty>No proposals here. Open a deal and tap “New proposal”.</Empty>
      ) : (
        <ul className="list">
          {list.map((p) => (
            <li key={p.id}>
              <a className="row" href={`#/proposals/${p.id}`}>
                <span className="row-main">
                  <strong>{contactName(p.dealId) ?? 'Unknown customer'}</strong>
                  <small>{proposalLabel(p)} · {timeAgo(p.sentAt ?? p.createdAt)}</small>
                </span>
                <span className="row-end">
                  <span className="row-value">{money(proposalTotals(p).total)}</span>
                  <StatusBadge status={p.status} voided={!!p.voidedAt} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

const attachmentsOf = (docs: CompanyDocument[], ids: string[]) =>
  ids.map((i) => docs.find((d) => d.id === i)).filter((d): d is CompanyDocument => !!d)

/** Pick documents from the company library to send with this proposal (style sheets, color charts, warranty...). */
function AttachmentPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { db, can } = useStore()
  const openDoc = useOpenDocument()
  if (!can('docs.read')) return null
  const order = DOCUMENT_CATEGORIES.map((c) => c.id)
  const docs = [...db.documents].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name))
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  return (
    <>
      <div className="section-head flush"><h2>Documents for the customer</h2>{value.length > 0 && <small className="muted">{value.length} attached</small>}</div>
      {docs.length === 0 ? (
        <p className="muted">
          Attach product sheets, color charts or warranty papers from your company documents.{' '}
          {can('docs.write') ? <a href="#/settings/documents">Upload documents</a> : 'An office manager or owner can upload them.'}
        </p>
      ) : (
        <ul className="pick-docs">
          {docs.map((d) => (
            <li key={d.id}>
              <label className="check">
                <input type="checkbox" checked={value.includes(d.id)} onChange={() => toggle(d.id)} />
                <span><strong>{d.name}</strong><small className="muted"> {categoryLabel(d.category)}</small></span>
              </label>
              <button type="button" className="link-btn" onClick={() => void openDoc(d)}>View</button>
            </li>
          ))}
        </ul>
      )}
      {value.length > 20 && <p className="error">A proposal can include up to 20 documents.</p>}
    </>
  )
}

export function ProposalDetail({ id }: { id: string }) {
  const { db, upsertProposal, can } = useStore()
  const openDoc = useOpenDocument()
  const [copied, setCopied] = useState(false)
  const p = db.proposals.find((x) => x.id === id)
  if (!p) return <><Header title="Proposal" onBack /><Empty>This proposal isn't here. It may have been deleted.</Empty></>
  const deal = db.deals.find((d) => d.id === p.dealId)
  const contact = db.contacts.find((c) => c.id === deal?.contactId)
  const link = customerLink(p.publicToken)
  const answered = p.status === 'accepted' || p.status === 'declined'
  const firstName = contact?.name.replace(/^Sample: /, '').split(' ')[0] ?? ''
  const message = `Hi ${firstName}, here is your proposal from ${db.settings.companyName}: ${link}`

  const markSent = () => {
    if (p.status === 'draft') upsertProposal({ ...p, status: 'sent', sentAt: new Date().toISOString() })
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
    markSent()
  }

  return (
    <>
      <Header title={proposalLabel(p)} onBack action={!answered && can('proposal.write') ? <a href={`#/proposals/${p.id}/edit`}>Edit</a> : undefined} />
      <div className="pad">
        {p.voidedAt && <p className="void-note">Voided {timeAgo(p.voidedAt)}: {p.voidReason}</p>}
        <div className="status-line">
          <StatusBadge status={p.status} voided={!!p.voidedAt} />
          <span className="muted">
            {p.status === 'draft' && 'Not sent yet'}
            {p.status === 'sent' && p.sentAt && `Sent ${timeAgo(p.sentAt)}, not opened yet`}
            {p.status === 'viewed' && p.viewedAt && `Customer opened it ${timeAgo(p.viewedAt)}`}
            {p.status === 'accepted' && p.acceptedAt && `Signed by ${p.signerName} ${timeAgo(p.acceptedAt)}`}
            {p.status === 'declined' && p.declinedAt && `Declined ${timeAgo(p.declinedAt)}`}
          </span>
        </div>
        {contact && <p>For <a href={`#/contacts/${contact.id}`}>{contact.name}</a>{deal && <> · <a href={`#/deals/${deal.id}`}>{deal.title}</a></>}</p>}
      </div>

      {!answered && can('proposal.write') && (
        <Section title={p.status === 'draft' ? 'Send to customer' : 'Customer link'}>
          <div className="pad-x">
            <p className="link-box">{link}</p>
            <div className="actions">
              <button className="btn primary" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
              {contact?.phone && (
                <a className="btn" href={`sms:${contact.phone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(message)}`} onClick={markSent}>Text</a>
              )}
              {contact?.email && (
                <a className="btn" href={`mailto:${contact.email}?subject=${encodeURIComponent(`Your proposal from ${db.settings.companyName}`)}&body=${encodeURIComponent(message)}`} onClick={markSent}>Email</a>
              )}
            </div>
            {p.status === 'draft' && (
              <button className="btn wide" onClick={markSent}>Mark as sent without a message</button>
            )}
            <p className="muted">Anyone with this link can view and sign the proposal.</p>
          </div>
        </Section>
      )}

      <Section title="Preview" action={p.status !== 'draft' ? <a href={`#/p/${p.publicToken}`}>Customer view</a> : undefined}>
        <ProposalDocument
          companyName={db.settings.companyName} customerName={contact?.name} jobAddress={deal?.address || contact?.address}
          number={p.number} title={p.title} date={p.sentAt ?? p.createdAt} lines={p.lines} taxRate={p.taxRate}
          discount={p.discount} terms={p.terms} company={companyOf(db.settings)}
          attachments={attachmentsOf(db.documents, p.attachments)}
          onOpenAttachment={(a) => { const d = db.documents.find((x) => x.id === a.id); if (d) void openDoc(d) }}
        />
        {p.attachments.length > attachmentsOf(db.documents, p.attachments).length && can('docs.read') && (
          <p className="muted pad-x">Some attached documents were deleted from your library.</p>
        )}
        {p.signature && (
          <div className="pad">
            <p className="muted">Signed by {p.signerName} on {p.acceptedAt && new Date(p.acceptedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</p>
            <img className="signature" src={p.signature} alt={`Signature of ${p.signerName}`} />
          </div>
        )}
      </Section>
      <div className="pad">
        {p.status === 'accepted'
          ? !p.voidedAt && can('proposal.void') && <VoidProposal id={p.id} />
          : <TrashButton kind="proposal" id={p.id} label="Delete proposal" onDone={() => go(deal ? `/deals/${deal.id}` : '/proposals')} />}
      </div>
    </>
  )
}

function CatalogPicker({ items, onPick, onClose }: { items: CatalogItem[]; onPick: (c: CatalogItem) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const shown = items.filter((c) => !needle || `${c.name} ${c.category}`.toLowerCase().includes(needle))
  const categories = [...new Set(shown.map((c) => c.category))].sort()
  return (
    <div className="sheet" role="dialog" aria-label="Add from price list">
      <div className="sheet-head">
        <strong>Add from price list</strong>
        <button type="button" className="link-btn" onClick={onClose}>Done</button>
      </div>
      <input className="search" type="search" placeholder="Search items…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="sheet-body">
        {categories.map((cat) => (
          <div key={cat}>
            <h3 className="sheet-cat">{cat}</h3>
            {shown.filter((c) => c.category === cat).map((c) => (
              <button type="button" key={c.id} className="pick-row" onClick={() => onPick(c)}>
                <span>{c.name}</span>
                <span className="muted">{money2(c.unitPrice)} / {c.unit}</span>
              </button>
            ))}
          </div>
        ))}
        {shown.length === 0 && <Empty>No items match. Add them in Settings, then Price list.</Empty>}
      </div>
    </div>
  )
}

export function ProposalEditor({ id, dealId }: { id?: string; dealId?: string }) {
  const { db, upsertProposal, can } = useStore()
  const existing = id ? db.proposals.find((x) => x.id === id) : undefined
  const deal = db.deals.find((d) => d.id === (existing?.dealId ?? dealId))
  const [p, setP] = useState<Proposal>(
    existing ?? {
      id: newId(), dealId: deal?.id ?? '', title: deal?.title ?? 'Roofing proposal', status: 'draft', lines: [],
      taxRate: db.settings.defaultTaxRate, discount: 0, terms: db.settings.proposalTerms, publicToken: secretToken(),
      createdAt: new Date().toISOString(), attachments: [],
    },
  )
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState<string>()

  if (!can('proposal.write')) return <><Header title="Proposal" onBack /><Empty>Your role can't create or edit proposals.</Empty></>
  if (!deal) return <><Header title="Proposal" onBack /><Empty>Open a deal first, then create its proposal.</Empty></>
  if (existing && (existing.status === 'accepted' || existing.status === 'declined')) {
    return <><Header title="Proposal" onBack /><Empty>The customer already answered this proposal, so it can't be changed.</Empty></>
  }

  const set = <K extends keyof Proposal>(k: K, v: Proposal[K]) => setP((x) => ({ ...x, [k]: v }))
  const setLine = (lid: string, patch: Partial<ProposalLine>) =>
    setP((x) => ({ ...x, lines: x.lines.map((l) => (l.id === lid ? { ...l, ...patch } : l)) }))
  const addLine = (l?: Partial<ProposalLine>) =>
    setP((x) => ({ ...x, lines: [...x.lines, { id: newId(), description: '', qty: 1, unit: 'each', unitPrice: 0, ...l }] }))
  const removeLine = (lid: string) => setP((x) => ({ ...x, lines: x.lines.filter((l) => l.id !== lid) }))
  const moveLine = (lid: string, dir: -1 | 1) =>
    setP((x) => {
      const i = x.lines.findIndex((l) => l.id === lid)
      const j = i + dir
      if (i < 0 || j < 0 || j >= x.lines.length) return x
      const lines = [...x.lines]
      ;[lines[i], lines[j]] = [lines[j], lines[i]]
      return { ...x, lines }
    })

  const totals = proposalTotals(p)
  const save = (e: FormEvent) => {
    e.preventDefault()
    const lines = p.lines.filter((l) => l.description.trim())
    if (lines.length === 0) return setError('Add at least one line item.')
    if (p.attachments.length > 20) return setError('A proposal can include up to 20 documents.')
    upsertProposal({ ...p, title: p.title.trim() || 'Roofing proposal', lines })
    if (existing) back()
    else go(`/proposals/${p.id}`)
  }

  return (
    <>
      <Header title={existing ? 'Edit proposal' : 'New proposal'} onBack />
      <form className="form pad" onSubmit={save}>
        <Field label="Title"><input value={p.title} onChange={(e) => set('title', e.target.value)} /></Field>

        <div className="section-head flush"><h2>Line items</h2></div>
        {p.lines.length === 0 && <p className="muted">Add items from your price list, or type your own.</p>}
        <ol className="lines">
          {p.lines.map((l, i) => (
            <li key={l.id} className="line">
              <textarea rows={2} placeholder="Description" value={l.description} aria-label={`Line ${i + 1} description`} onChange={(e) => setLine(l.id, { description: e.target.value })} />
              <div className="line-nums">
                <label>Qty<input type="number" inputMode="decimal" step="any" min={0} value={l.qty} onChange={(e) => setLine(l.id, { qty: Number(e.target.value) || 0 })} /></label>
                <label>Unit<input value={l.unit} onChange={(e) => setLine(l.id, { unit: e.target.value })} /></label>
                <label>Price<input type="number" inputMode="decimal" step="any" min={0} value={l.unitPrice} onChange={(e) => setLine(l.id, { unitPrice: Number(e.target.value) || 0 })} /></label>
              </div>
              <div className="line-foot">
                <strong>{money2(l.qty * l.unitPrice)}</strong>
                <span>
                  <button type="button" className="link-btn" aria-label="Move up" disabled={i === 0} onClick={() => moveLine(l.id, -1)}>↑</button>
                  <button type="button" className="link-btn" aria-label="Move down" disabled={i === p.lines.length - 1} onClick={() => moveLine(l.id, 1)}>↓</button>
                  <button type="button" className="link-btn danger-text" onClick={() => removeLine(l.id)}>Remove</button>
                </span>
              </div>
            </li>
          ))}
        </ol>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setPicking(true)}>+ From price list</button>
          <button type="button" className="btn" onClick={() => addLine()}>+ Custom line</button>
        </div>

        <div className="two-col">
          <Field label="Discount ($)"><input type="number" inputMode="decimal" min={0} step="any" value={p.discount || ''} onChange={(e) => set('discount', Number(e.target.value) || 0)} /></Field>
          <Field label="Tax rate (%)"><input type="number" inputMode="decimal" min={0} step="any" value={p.taxRate || ''} onChange={(e) => set('taxRate', Number(e.target.value) || 0)} /></Field>
        </div>
        <dl className="doc-totals">
          <dt>Subtotal</dt><dd>{money2(totals.subtotal)}</dd>
          {totals.discount > 0 && <><dt>Discount</dt><dd>−{money2(totals.discount)}</dd></>}
          {totals.tax > 0 && <><dt>Tax</dt><dd>{money2(totals.tax)}</dd></>}
          <dt className="grand">Total</dt><dd className="grand">{money2(totals.total)}</dd>
        </dl>
        <Field label="Terms"><textarea rows={4} value={p.terms ?? ''} onChange={(e) => set('terms', e.target.value)} /></Field>
        <AttachmentPicker value={p.attachments.filter((i) => db.documents.some((d) => d.id === i))} onChange={(ids) => set('attachments', ids)} />
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide" type="submit">Save proposal</button>
      </form>
      {picking && (
        <CatalogPicker
          items={db.catalog}
          onClose={() => setPicking(false)}
          onPick={(c) => addLine({ description: c.name, unit: c.unit, unitPrice: c.unitPrice, qty: 1 })}
        />
      )}
    </>
  )
}
