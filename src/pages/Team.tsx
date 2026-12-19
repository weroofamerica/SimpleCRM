import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ConfirmButton, Empty, Field, Header, Section } from '../components/ui'
import type { EmailAccount, Invite, Member } from '../data/remote'
import { ROLES, mayAssign, roleLabel, type Role } from '../data/roles'
import { useStore } from '../data/store'
import { timeAgo } from '../format'
import { webAppUrl } from '../platform'

const inviteLink = (token: string) => `${webAppUrl()}#/invite/${token}`
/** Text links only work where there's a Messages app (phones and tablets). */
const canText = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
export const profileHref = (email: string) => `#/settings/team/${encodeURIComponent(email.toLowerCase())}`

function ShareInvite({ invite, company, onEmail, busy }: {
  invite: Pick<Invite, 'email' | 'role' | 'token'>; company: string; onEmail?: () => void; busy: boolean
}) {
  const [copied, setCopied] = useState(false)
  const link = inviteLink(invite.token)
  const text = `You're invited to join ${company} on SimpleCRM as ${roleLabel(invite.role)}. Sign up with ${invite.email} here: ${link}`
  return (
    <div>
      <p className="link-box">{link}</p>
      <div className="actions">
        {onEmail && <button className="btn primary" disabled={busy} onClick={onEmail}>Email it again</button>}
        <button className="btn" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch { setCopied(false) }
        }}>{copied ? 'Copied' : 'Copy link'}</button>
        {canText() && <a className="btn" href={`sms:?&body=${encodeURIComponent(text)}`}>Text</a>}
      </div>
    </div>
  )
}

export function TeamPage() {
  const { remote, role, can, db } = useStore()
  const [members, setMembers] = useState<Member[]>()
  const [invites, setInvites] = useState<Invite[]>([])
  const [error, setError] = useState<string>()
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<Role>('salesperson')
  const [created, setCreated] = useState<Pick<Invite, 'email' | 'role' | 'token'>>()
  const [busy, setBusy] = useState(false)
  const [sender, setSender] = useState<EmailAccount | null>()
  const [sentNote, setSentNote] = useState<string>()

  const load = useCallback(async () => {
    if (!remote) return
    try {
      const [m, i, a] = await Promise.all([remote.members(), remote.openInvites(), remote.emailAccount()])
      setMembers(m)
      setInvites(i)
      setSender(a)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [remote])
  useEffect(() => { void load() }, [load])

  const act = async (f: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    setSentNote(undefined)
    try {
      await f()
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!can('team')) return <><Header title="Team" onBack /><Empty>Only owners and admins manage the team.</Empty></>
  if (!remote) {
    return (
      <>
        <Header title="Team" onBack />
        <Empty>Invites work once SimpleCRM is online. In this preview, use Settings to see the app as any role.</Empty>
      </>
    )
  }

  const emailInvite = async (inviteId: string, to: string) => {
    await remote.sendEmail({ kind: 'invite', inviteId })
    setSentNote(`Invite emailed to ${to} from ${sender?.fromEmail}. It's saved on their profile.`)
  }
  const invite = (e: FormEvent) => {
    e.preventDefault()
    const to = email.trim().toLowerCase()
    void act(async () => {
      const token = await remote.createInvite(to, newRole)
      setCreated({ email: to, role: newRole, token })
      setEmail('')
      if (sender) {
        const id = await remote.inviteIdForToken(token)
        if (id) await emailInvite(id, to)
      }
    })
  }
  const assignable = ROLES.filter((r) => mayAssign(role, r.id))

  return (
    <>
      <Header title="Team" onBack />
      {error && <p className="error" style={{ margin: '12px 16px' }}>{error}</p>}
      <Section title="Invite someone">
        <form className="form pad" onSubmit={invite}>
          <Field label="Their email"><input type="email" required value={email} autoComplete="off" onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Role">
            <select value={newRole} onChange={(e) => setNewRole(e.target.value as Role)}>
              {assignable.map((r) => <option key={r.id} value={r.id}>{r.label}: {r.about}</option>)}
            </select>
          </Field>
          <button className="btn primary wide" disabled={busy || sender === undefined}>{busy ? 'Sending…' : sender ? 'Send invite' : 'Create invite link'}</button>
          {sender === null && <p className="muted">To email invites automatically, connect your email in <a className="person-link" href="#/settings/email">Settings › Email</a>.</p>}
        </form>
        {sentNote && <p className="notice" style={{ margin: '0 16px 12px' }}>{sentNote}</p>}
        {created && !sender && (
          <div className="pad-x">
            <p className="notice">Invite ready for {created.email}. Send them this link. It works once and expires in 7 days.</p>
            <ShareInvite invite={created} company={db.settings.companyName} busy={busy} />
          </div>
        )}
      </Section>

      <Section title={`People (${members?.length ?? 0})`}>
        {!members ? <p className="muted pad-x">Loading…</p> : (
          <ul className="list">
            {members.map((m) => {
              const me = m.userId === remote.org.userId
              const manageable = !me && mayAssign(role, m.role)
              return (
                <li key={m.userId} className="member-row">
                  <span><a className="person-link" href={profileHref(m.email)}><strong>{m.email}</strong></a>{me && ' (you)'}</span>
                  {manageable ? (
                    <select aria-label={`Role for ${m.email}`} value={m.role} disabled={busy}
                      onChange={(e) => void act(() => remote.setRole(m.userId, e.target.value as Role))}>
                      {ROLES.filter((r) => mayAssign(role, r.id)).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                    </select>
                  ) : <span><span className="role-pill">{roleLabel(m.role)}</span></span>}
                  <small className="muted">Joined {timeAgo(m.joinedAt)}</small>
                  {manageable && <ConfirmButton label="Remove from team" confirmLabel={`Tap again to remove ${m.email}`} onConfirm={() => void act(() => remote.removeMember(m.userId))} />}
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <Section title="Waiting to join">
        {invites.length === 0 ? <Empty>No open invites.</Empty> : (
          <ul className="list">
            {invites.map((i) => (
              <li key={i.id} className="member-row">
                <span><a className="person-link" href={profileHref(i.email)}><strong>{i.email}</strong></a> <span className="role-pill">{roleLabel(i.role)}</span></span>
                <small className="muted">Invited {timeAgo(i.createdAt)} · expires {new Date(i.expiresAt).toLocaleDateString('en-US', { dateStyle: 'medium' })}</small>
                {new Date(i.expiresAt) > new Date() && <ShareInvite invite={i} company={db.settings.companyName} busy={busy}
                  onEmail={sender ? () => void act(() => emailInvite(i.id, i.email)) : undefined} />}
                {mayAssign(role, i.role) && <ConfirmButton label="Cancel invite" confirmLabel="Tap again to cancel it" onConfirm={() => void act(() => remote.revokeInvite(i.id))} />}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}
