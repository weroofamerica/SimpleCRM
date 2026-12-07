import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ConfirmButton, Empty, Field, Header, Section } from '../components/ui'
import type { EmailAccount } from '../data/remote'
import { useStore } from '../data/store'
import { timeAgo } from '../format'

/** Settings > Email: connect the company's own address so invites (and later customer emails) send automatically. */
export function EmailSettings() {
  const { remote, can, db } = useStore()
  const [account, setAccount] = useState<EmailAccount | null>()
  const [address, setAddress] = useState('')
  const [name, setName] = useState(db.settings.companyName)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!remote) return
    try { setAccount(await remote.emailAccount()) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [remote])
  useEffect(() => { void load() }, [load])

  if (!can('settings')) return <><Header title="Email" onBack /><Empty>Only owners and admins connect the company email.</Empty></>
  if (!remote) return <><Header title="Email" onBack /><Empty>Email sending works once SimpleCRM is online.</Empty></>

  const act = async (f: () => Promise<unknown>, done?: string) => {
    setBusy(true); setError(undefined); setNotice(undefined)
    try { await f(); if (done) setNotice(done) } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false); void load() }
  }
  const connect = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      await remote.connectEmail(address, name, password)
      setPassword('')
      await remote.sendEmail({ kind: 'test' })
    }, `Connected. A test email was sent to ${address.trim().toLowerCase()}. Check that inbox.`)
  }

  return (
    <>
      <Header title="Email" onBack />
      {error && <p className="error" style={{ margin: '12px 16px' }}>{error}</p>}
      {notice && <p className="notice" style={{ margin: '12px 16px' }}>{notice}</p>}
      {account === undefined ? <p className="muted pad-x">Loading…</p> : account ? (
        <Section title="Sending from">
          <div className="pad-x">
            <p><strong>{account.fromName}</strong><br />{account.fromEmail}</p>
            <p className="muted">Connected {timeAgo(account.connectedAt)}. Invites send automatically from this address and show in its Sent folder.</p>
            {account.lastError && <p className="error">Last send failed {account.lastErrorAt ? timeAgo(account.lastErrorAt) : ''}: {account.lastError}</p>}
            <div className="actions">
              <button className="btn primary" disabled={busy} onClick={() => void act(() => remote.sendEmail({ kind: 'test' }), `Test email sent to ${account.fromEmail}.`)}>Send test email</button>
              <button className="btn" disabled={busy} onClick={() => { setAddress(account.fromEmail); setName(account.fromName); setAccount(null) }}>Change</button>
            </div>
            <ConfirmButton label="Disconnect email" confirmLabel="Tap again to stop sending from this address" onConfirm={() => void act(() => remote.disconnectEmail(), 'Disconnected.')} />
          </div>
        </Section>
      ) : (
        <Section title="Connect your Gmail">
          <div className="pad-x">
            <p>Emails will come from your address and show in your Gmail Sent folder. You need a Google <strong>app password</strong> (not your normal password):</p>
            <ol className="steps">
              <li>Open <a href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noreferrer">2-Step Verification</a> and make sure it's on.</li>
              <li>Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">App passwords</a>, type <strong>SimpleCRM</strong> as the name, and tap Create.</li>
              <li>Copy the 16-letter password Google shows and paste it below. Google shows it only once.</li>
            </ol>
          </div>
          <form className="form pad" onSubmit={connect}>
            <Field label="Your Gmail address"><input type="email" required value={address} autoComplete="off" onChange={(e) => setAddress(e.target.value)} /></Field>
            <Field label="Name people see"><input required value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="App password"><input required value={password} autoComplete="off" spellCheck={false} onChange={(e) => setPassword(e.target.value)} placeholder="abcd efgh ijkl mnop" /></Field>
            <p className="muted">The app password is stored on the server where no one, including you, can read it back. Disconnect any time here or in your Google account.</p>
            <button className="btn primary wide" disabled={busy}>{busy ? 'Connecting…' : 'Connect and send a test email'}</button>
          </form>
        </Section>
      )}
    </>
  )
}
