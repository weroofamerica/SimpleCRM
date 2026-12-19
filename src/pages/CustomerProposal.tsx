import { useCallback, useEffect, useState } from 'react'
import { ProposalDocument, type DocAttachment } from '../components/ProposalDocument'
import { companyOf, useOpenDocument } from '../data/docs'
import { applyBrand } from '../brand'
import { SignaturePad } from '../components/SignaturePad'
import { Field } from '../components/ui'
import { getPublicProposal, publicAttachmentUrl, respondToProposal, type PublicProposal } from '../data/remote'
import { StoreProvider, useStore } from '../data/store'
import { supabase } from '../data/supabase'

type Respond = (res: { accept: true; signerName: string; signature: string } | { accept: false }) => Promise<void>

function View({ p, respond, demo, attachmentHref, onOpenAttachment }: {
  p: PublicProposal; respond: Respond; demo?: boolean; attachmentHref?: (id: string) => string; onOpenAttachment?: (a: DocAttachment) => void
}) {
  // The customer sees the company's own colors.
  const primary = p.company?.brandPrimary
  const accent = p.company?.brandAccent
  useEffect(() => { if (primary && accent) applyBrand({ brandPrimary: primary, brandAccent: accent }) }, [primary, accent])
  const [name, setName] = useState('')
  const [signature, setSignature] = useState<string>()
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [declining, setDeclining] = useState(false)
  const open = !p.voided && (p.status === 'sent' || p.status === 'viewed')

  const run = async (res: Parameters<Respond>[0]) => {
    setBusy(true)
    setError(undefined)
    try {
      await respond(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="customer">
      {demo && <p className="demo-banner">Preview of what your customer sees. <a href="#/proposals">Back to SimpleCRM</a></p>}
      <ProposalDocument
        companyName={p.companyName} customerName={p.customerName} jobAddress={p.jobAddress ?? undefined}
        number={p.number} title={p.title} date={p.sentAt ?? undefined} lines={p.lines} taxRate={p.taxRate}
        discount={p.discount} terms={p.terms} company={p.company} attachments={p.attachments}
        attachmentHref={attachmentHref} onOpenAttachment={onOpenAttachment}
      />
      {p.voided && (
        <div className="answer"><h2>This proposal is no longer active</h2><p>Contact {p.companyName} with any questions.</p></div>
      )}
      {p.status === 'accepted' && !p.voided && (
        <div className="answer ok">
          <h2>Accepted. Thank you!</h2>
          <p>Signed by {p.signerName}{p.acceptedAt && ` on ${new Date(p.acceptedAt).toLocaleDateString('en-US', { dateStyle: 'long' })}`}. {p.companyName} will be in touch to schedule the work.</p>
          {p.signature && <img className="signature" src={p.signature} alt={`Signature of ${p.signerName}`} />}
        </div>
      )}
      {p.status === 'declined' && (
        <div className="answer"><h2>You declined this proposal</h2><p>If you change your mind, contact {p.companyName}.</p></div>
      )}
      {open && !declining && (
        <form className="form accept" onSubmit={(e) => { e.preventDefault(); if (signature) void run({ accept: true, signerName: name.trim(), signature }) }}>
          <h2>Accept and sign</h2>
          <Field label="Your full name"><input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <SignaturePad onChange={setSignature} />
          <label className="check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>I accept this proposal and its terms, and agree that this is my electronic signature.</span>
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn primary wide" disabled={busy || !agree || !signature || !name.trim()}>
            {busy ? 'Saving…' : 'Accept proposal'}
          </button>
          <button type="button" className="link-btn decline" onClick={() => setDeclining(true)}>Decline</button>
        </form>
      )}
      {open && declining && (
        <div className="form accept">
          <h2>Decline this proposal?</h2>
          <p>{p.companyName} will see that you declined.</p>
          {error && <p className="error">{error}</p>}
          <button className="btn danger wide" disabled={busy} onClick={() => void run({ accept: false })}>Yes, decline</button>
          <button type="button" className="link-btn" onClick={() => setDeclining(false)}>Go back</button>
        </div>
      )}
      <p className="powered">Sent with SimpleCRM</p>
    </div>
  )
}

/** On-device demo: reads the proposal from this device's data. */
function LocalCustomer({ token }: { token: string }) {
  const { db, respondToProposalLocally } = useStore()
  const openDoc = useOpenDocument()
  const p = db.proposals.find((x) => x.publicToken === token && x.status !== 'draft')
  if (!p) return <div className="splash"><p>This proposal link isn't valid.</p></div>
  const deal = db.deals.find((d) => d.id === p.dealId)
  const contact = db.contacts.find((c) => c.id === deal?.contactId)
  const pub: PublicProposal = {
    number: p.number ?? null, title: p.title, status: p.status === 'sent' ? 'viewed' : p.status, lines: p.lines, taxRate: p.taxRate,
    discount: p.discount, terms: p.terms ?? null, sentAt: p.sentAt ?? null, acceptedAt: p.acceptedAt ?? null,
    declinedAt: p.declinedAt ?? null, signerName: p.signerName ?? null, signature: p.signature ?? null,
    companyName: db.settings.companyName, customerName: contact?.name ?? '', jobAddress: deal?.address || contact?.address || null,
    voided: !!p.voidedAt,
    company: { ...companyOf(db.settings), brandPrimary: db.settings.brandPrimary, brandAccent: db.settings.brandAccent },
    attachments: p.attachments.map((i) => db.documents.find((d) => d.id === i)).filter((d) => !!d)
      .map((d) => ({ id: d.id, name: d.name, mimeType: d.mimeType, sizeBytes: d.sizeBytes })),
  }
  const open = (a: DocAttachment) => {
    const d = db.documents.find((x) => x.id === a.id)
    if (d) void openDoc(d)
  }
  return <View p={pub} demo respond={async (res) => respondToProposalLocally?.(token, res)} onOpenAttachment={open} />
}

function RemoteCustomer({ token }: { token: string }) {
  const sb = supabase!
  const [p, setP] = useState<PublicProposal | null | undefined>()
  const [error, setError] = useState<string>()
  const load = useCallback(async () => {
    try {
      setP(await getPublicProposal(sb, token))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [sb, token])
  useEffect(() => {
    void load()
  }, [load])
  if (error) return <div className="splash"><p>Couldn't load this proposal. {error}</p></div>
  if (p === undefined) return <div className="splash"><p>Loading…</p></div>
  if (p === null) return <div className="splash"><p>This proposal link isn't valid.</p></div>
  return <View p={p} attachmentHref={(id) => publicAttachmentUrl(token, id)} respond={async (res) => { await respondToProposal(sb, token, res); await load() }} />
}

/** Public page a customer opens from their link. No sign-in. */
export function CustomerProposalPage({ token }: { token: string }) {
  if (supabase) return <RemoteCustomer token={token} />
  return <StoreProvider><LocalCustomer token={token} /></StoreProvider>
}
