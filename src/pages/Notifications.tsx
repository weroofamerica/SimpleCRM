import { useEffect, useState } from 'react'
import { ConfirmButton, Section } from '../components/ui'
import { useStore } from '../data/store'
import { supabase } from '../data/supabase'
import { isFieldRole } from '../data/roles'
import {
  askPushLater, forgetPushOnSignOut, onPushChange, pushAskedLater, pushStatus, refreshPushOnSignIn,
  turnOffPush, turnOnPush, type PushStatus,
} from '../native/push'

const ABOUT = 'New leads, jobs sold and jobs put on the calendar'

function usePushStatus(): [PushStatus | undefined, () => void] {
  const [status, setStatus] = useState<PushStatus>()
  const [n, setN] = useState(0)
  useEffect(() => onPushChange(() => setN((x) => x + 1)), [])
  useEffect(() => { void pushStatus().then(setStatus) }, [n])
  return [status, () => setN((x) => x + 1)]
}

/** Keeps this phone's notifications pointed at whoever is signed in. Renders nothing. */
export function PushBridge() {
  const { remote } = useStore()
  useEffect(() => { if (remote) void refreshPushOnSignIn() }, [remote])
  return null
}

/** Home screen card, once, in the iPhone app: asks before iOS shows its permission prompt. */
export function PushInvite() {
  const { remote, role } = useStore()
  const [status] = usePushStatus()
  if (!remote || status !== 'ask' || pushAskedLater() || isFieldRole(role)) return null
  return (
    <div className="card push-invite">
      <strong>Get notified about new jobs</strong>
      <p className="muted">{ABOUT}, on this phone.</p>
      <div className="push-invite-buttons">
        <button className="btn primary" onClick={() => void turnOnPush()}>Turn on</button>
        <button className="btn" onClick={askPushLater}>Not now</button>
      </div>
    </div>
  )
}

/** Settings > Notifications (iPhone app only). */
export function NotificationSettings() {
  const { remote } = useStore()
  const [status, refresh] = usePushStatus()
  const [busy, setBusy] = useState(false)
  if (!remote || !status || status === 'unsupported') return null
  const flip = async () => {
    setBusy(true)
    try { if (status === 'on') await turnOffPush(); else await turnOnPush() } finally { setBusy(false); refresh() }
  }
  return (
    <Section title="Notifications">
      <ul className="list">
        <li className="row">
          <span className="row-main">
            <strong>Job notifications</strong>
            <small className="wrap">{status === 'blocked' ? 'Turned off for SimpleCRM in iPhone Settings > Notifications' : ABOUT}</small>
          </span>
          {status !== 'blocked' && (
            <button className={`switch ${status === 'on' ? 'on' : ''}`} role="switch" aria-checked={status === 'on'}
              aria-label="Job notifications" disabled={busy} onClick={() => void flip()}>
              <span />
            </button>
          )}
        </li>
      </ul>
    </Section>
  )
}

/** Settings > Delete my account. Apple requires apps with sign-up to offer this. */
export function DeleteAccount() {
  const { remote, db } = useStore()
  const [error, setError] = useState<string>()
  if (!remote || !supabase) return null
  const sb = supabase
  const run = async () => {
    setError(undefined)
    await forgetPushOnSignOut().catch(() => undefined)
    const { error } = await sb.rpc('delete_my_account')
    if (error) return setError(error.message)
    await sb.auth.signOut()
  }
  return (
    <Section title="Delete my account">
      <p className="muted pad-x">
        Deletes your login for good. Customers, deals and proposals you added stay with {db.settings.companyName}.
        If you're the only person on the team, the company and all its records are deleted too.
      </p>
      <div className="pad">
        <ConfirmButton label="Delete my account" confirmLabel="Tap again to delete your account" onConfirm={() => void run()} />
        {error && <p className="error spaced" role="alert">{error}</p>}
      </div>
    </Section>
  )
}
