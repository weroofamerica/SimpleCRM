import { proposalTotals, type ProposalLine } from '../data/types'
import { money2 } from '../format'
import { formatBytes } from '../data/files'

export interface DocCompany {
  phone?: string | null; email?: string | null; website?: string | null; address?: string | null; licenseNumber?: string | null; logoUrl?: string | null
}
export interface DocAttachment { id: string; name: string; mimeType: string; sizeBytes: number }

/** The proposal as the customer reads it: used in the staff preview and on the customer's page. */
export function ProposalDocument(p: {
  companyName: string; customerName?: string; jobAddress?: string; number?: number | null; title: string
  date?: string; lines: ProposalLine[]; taxRate: number; discount: number; terms?: string | null
  company?: DocCompany
  attachments?: DocAttachment[]
  /** Where an attached document opens: a link, or a handler (preview mode). */
  attachmentHref?: (id: string) => string
  onOpenAttachment?: (a: DocAttachment) => void
}) {
  const t = proposalTotals(p)
  const c = p.company ?? {}
  const contact = [c.phone, c.email, c.website?.replace(/^https?:\/\//, '')].filter(Boolean)
  return (
    <article className="doc">
      <header className="doc-head">
        {c.logoUrl && <img className="doc-logo" src={c.logoUrl} alt={`${p.companyName} logo`} />}
        <div>
          <div className="doc-company">{p.companyName}</div>
          <div className="muted">Proposal{p.number ? ` #${p.number}` : ''}{p.date ? ` · ${new Date(p.date).toLocaleDateString('en-US', { dateStyle: 'medium' })}` : ''}</div>
          {(contact.length > 0 || c.address || c.licenseNumber) && (
            <div className="doc-contact">
              {c.address && <div>{c.address}</div>}
              {contact.length > 0 && <div>{contact.join(' · ')}</div>}
              {c.licenseNumber && <div>License #{c.licenseNumber}</div>}
            </div>
          )}
        </div>
      </header>
      {(p.customerName || p.jobAddress) && (
        <p className="doc-for">
          Prepared for <strong>{p.customerName}</strong>
          {p.jobAddress && <><br />{p.jobAddress}</>}
        </p>
      )}
      <h2 className="doc-title">{p.title}</h2>
      <table className="doc-lines">
        <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {p.lines.map((l) => (
            <tr key={l.id}>
              <td>{l.description}<div className="muted">{money2(l.unitPrice)} / {l.unit}</div></td>
              <td className="num">{l.qty} {l.unit}</td>
              <td className="num">{money2(l.qty * l.unitPrice)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="doc-totals">
        <dt>Subtotal</dt><dd>{money2(t.subtotal)}</dd>
        {t.discount > 0 && <><dt>Discount</dt><dd>−{money2(t.discount)}</dd></>}
        {p.taxRate > 0 && <><dt>Tax ({p.taxRate}%)</dt><dd>{money2(t.tax)}</dd></>}
        <dt className="grand">Total</dt><dd className="grand">{money2(t.total)}</dd>
      </dl>
      {p.attachments && p.attachments.length > 0 && (
        <section className="doc-attachments">
          <h3>Included documents</h3>
          <ul>
            {p.attachments.map((a) => (
              <li key={a.id}>
                {p.attachmentHref ? (
                  <a href={p.attachmentHref(a.id)} target="_blank" rel="noreferrer">{a.mimeType.startsWith('image/') ? '🖼' : '📄'} {a.name}</a>
                ) : (
                  <button type="button" className="link-btn" onClick={() => p.onOpenAttachment?.(a)}>{a.mimeType.startsWith('image/') ? '🖼' : '📄'} {a.name}</button>
                )}
                <small className="muted"> {formatBytes(a.sizeBytes)}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {p.terms && <section className="doc-terms"><h3>Terms</h3><p>{p.terms}</p></section>}
    </article>
  )
}
