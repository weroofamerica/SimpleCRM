import { proposalTotals, type ProposalLine } from '../data/types'
import { money2 } from '../format'

/** The proposal as the customer reads it: used in the staff preview and on the customer's page. */
export function ProposalDocument(p: {
  companyName: string; customerName?: string; jobAddress?: string; number?: number | null; title: string
  date?: string; lines: ProposalLine[]; taxRate: number; discount: number; terms?: string | null
}) {
  const t = proposalTotals(p)
  return (
    <article className="doc">
      <header className="doc-head">
        <div>
          <div className="doc-company">{p.companyName}</div>
          <div className="muted">Proposal{p.number ? ` #${p.number}` : ''}{p.date ? ` · ${new Date(p.date).toLocaleDateString('en-US', { dateStyle: 'medium' })}` : ''}</div>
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
      {p.terms && <section className="doc-terms"><h3>Terms</h3><p>{p.terms}</p></section>}
    </article>
  )
}
