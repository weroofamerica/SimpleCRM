import { useEffect, useState } from 'react'
import { Empty, Header, Section } from '../components/ui'
import type { Invite, Member, Message } from '../data/remote'
import { roleLabel } from '../data/roles'
import { useStore } from '../data/store'
import { timeAgo } from '../format'

const KIND: Record<Message['kind'], string> = { invite: 'Invite', test: 'Test', message: 'Message' }
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })

/** A teammate's (or invited person's) profile, with every message sent to them. */
export function PersonPage({ email }: { email: string }) {
  const { remote, can } = useStore()
  const [member, setMember] = useState<Member | null>()
  const [invite, setInvite] = useState<Invite>()
  const [messages, setMessages] = useState<Message[]>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!remote) return
    Promise.all([remote.members(), remote.openInvites(), remote.messagesTo(email)]).then(([m, i, msgs]) => {
      setMember(m.find((x) => x.email.toLowerCase() === email) ?? null)
      setInvite(i.find((x) => x.email === email))
      setMessages(msgs)
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [remote, email])

  if (!can('team')) return <><Header title="Profile" onBack /><Empty>Only owners and admins see team profiles.</Empty></>
  if (!remote) return <><Header title="Profile" onBack /><Empty>Profiles work once SimpleCRM is online.</Empty></>

  return (
    <>
      <Header title="Profile" onBack />
      {error && <p className="error" style={{ margin: '12px 16px' }}>{error}</p>}
      <div className="pad-x person-head">
        <h2>{email}</h2>
        {member ? <p><span className="role-pill">{roleLabel(member.role)}</span> Joined {timeAgo(member.joinedAt)}</p>
          : invite ? <p><span className="role-pill">{roleLabel(invite.role)}</span> Invited {timeAgo(invite.createdAt)}, hasn't joined yet</p>
          : member === null ? <p className="muted">Not on the team</p> : null}
      </div>
      <Section title={`Communication (${messages?.length ?? 0})`}>
        {!messages ? <p className="muted pad-x">Loading…</p> : messages.length === 0 ? <Empty>Nothing sent to {email} yet.</Empty> : (
          <ul className="list messages">
            {messages.map((m) => (
              <li key={m.id} className="message-row">
                <details>
                  <summary>
                    <span className="msg-top">
                      <span className="badge">{m.channel === 'sms' ? 'Text' : 'Email'} · {KIND[m.kind]}</span>
                      <span className={`badge ${m.status === 'sent' ? 'st-accepted' : 'st-declined'}`}>{m.status === 'sent' ? 'Sent' : 'Failed'}</span>
                    </span>
                    <strong>{m.subject ?? '(no subject)'}</strong>
                    <small>{when(m.at)} · from {m.from}{m.sentBy ? ` by ${m.sentBy}` : ''}</small>
                  </summary>
                  {m.error && <p className="error">{m.error}</p>}
                  <pre className="msg-body">{m.body}</pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}
