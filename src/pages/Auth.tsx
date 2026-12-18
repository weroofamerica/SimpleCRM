import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Field } from '../components/ui'
import { Remote, type InviteInfo, type Org } from '../data/remote'
import { roleLabel } from '../data/roles'
import { defaultCatalog } from '../data/seed'
import { StoreProvider } from '../data/store'
import { supabase } from '../data/supabase'
import { webAppUrl } from '../platform'

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/* An invite link (#/invite/<token>) is remembered on this device until it's used,
   so it survives signing up and confirming an email address. */
const INVITE_KEY = 'simplecrm.inviteToken'
export function rememberInvite(token: string) {
  try { localStorage.setItem(INVITE_KEY, token) } catch { /* ignore */ }
}
const pendingInvite = () => { try { return localStorage.getItem(INVITE_KEY) ?? undefined } catch { return undefined } }
const forgetInvite = () => { try { localStorage.removeItem(INVITE_KEY) } catch { /* ignore */ } }

function useInvite(sb: SupabaseClient) {
  const token = pendingInvite()
  const [info, setInfo] = useState<InviteInfo | null>()
  useEffect(() => {
    if (!token) return
    Remote.getInvite(sb, token).then(setInfo, () => setInfo(null))
  }, [sb, token])
  return { token, info }
}

function InviteNote({ info }: { info: InviteInfo | null | undefined }) {
  if (info === undefined) return null
  if (!info) return <p className="error">This invite link isn't valid. Ask for a new one.</p>
  if (info.status !== 'open') {
    return <p className="error">This invite {info.status === 'used' ? 'was already used' : info.status === 'expired' ? 'has expired' : 'was cancelled'}. Ask for a new one.</p>
  }
  return <p className="notice">You're invited to join <strong>{info.companyName}</strong> as <strong>{roleLabel(info.role)}</strong>. Use {info.email}.</p>
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-brand"><span className="brand-mark" aria-hidden>▲</span> SimpleCRM</div>
      <h1>{title}</h1>
      {children}
    </div>
  )
}

function SignIn({ sb }: { sb: SupabaseClient }) {
  const invite = useInvite(sb)
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>(invite.token ? 'up' : 'in')
  const [email, setEmail] = useState('')
  useEffect(() => {
    if (invite.info?.status === 'open') setEmail(invite.info.email)
  }, [invite.info])
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(undefined)
    setNotice(undefined)
    try {
      if (mode === 'in') {
        const { error } = await sb.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'up' && invite.token && invite.info?.status === 'open' && email.trim().toLowerCase() === invite.info.email) {
        // Invited: the invite link already proves they own this address, so no confirmation email is needed.
        const { error } = await sb.auth.signUp({ email, password })
        if (error && !/already registered|already exists|rate limit/i.test(error.message)) throw error
        const done = await sb.rpc('finish_invited_signup', { invite_token: invite.token, new_password: password })
        if (done.error) throw new Error(done.error.message)
        const result = done.data as string
        const { error: signInError } = await sb.auth.signInWithPassword({ email, password })
        if (signInError) {
          throw new Error(result === 'already_confirmed'
            ? 'You already have an account with this email. Tap "I have an account" and sign in with that password.'
            : signInError.message)
        }
      } else if (mode === 'up') {
        // The invite rides in the query string: Supabase adds the sign-in to the #, so the # must stay free.
        const back = invite.token ? `${webAppUrl()}?invite=${encodeURIComponent(invite.token)}` : webAppUrl()
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: back } })
        if (error) throw error
        if (!data.session) setNotice('Check your email to confirm your account, then sign in.')
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: webAppUrl() })
        if (error) throw error
        setNotice('If that email has an account, a reset link is on its way.')
      }
    } catch (err) {
      setError(msg(err))
    } finally {
      setBusy(false)
    }
  }

  const titles = { in: 'Sign in', up: 'Create your account', forgot: 'Reset your password' }
  return (
    <Shell title={titles[mode]}>
      {invite.token && <InviteNote info={invite.info} />}
      <form className="form" onSubmit={submit}>
        <Field label="Email"><input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {mode !== 'forgot' && (
          <Field label="Password">
            <input type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        )}
        {error && <p className="error">{error}</p>}
        {notice && <p className="notice">{notice}</p>}
        <button className="btn primary wide" disabled={busy}>{busy ? 'Please wait…' : titles[mode]}</button>
      </form>
      <div className="auth-links">
        {mode !== 'in' && <button onClick={() => setMode('in')}>I have an account</button>}
        {mode !== 'up' && <button onClick={() => setMode('up')}>Create an account</button>}
        {mode !== 'forgot' && <button onClick={() => setMode('forgot')}>Forgot password?</button>}
      </div>
    </Shell>
  )
}

function NewPassword({ sb, done }: { sb: SupabaseClient; done: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const { error } = await sb.auth.updateUser({ password })
    if (error) setError(error.message)
    else done()
  }
  return (
    <Shell title="Choose a new password">
      <form className="form" onSubmit={submit}>
        <Field label="New password"><input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide">Save password</button>
      </form>
    </Shell>
  )
}

function Onboarding({ sb, onDone }: { sb: SupabaseClient; onDone: () => void }) {
  const invite = useInvite(sb)
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [ownCompany, setOwnCompany] = useState(false)
  const run = async (e: FormEvent | undefined, f: () => Promise<void>) => {
    e?.preventDefault()
    setBusy(true)
    setError(undefined)
    try {
      await f()
      onDone()
    } catch (err) {
      setError(msg(err))
    } finally {
      setBusy(false)
    }
  }

  if (invite.token && !ownCompany) {
    const open = invite.info?.status === 'open'
    return (
      <Shell title="Join your team">
        <InviteNote info={invite.info} />
        {open && (
          <button className="btn primary wide" disabled={busy} onClick={() => run(undefined, async () => {
            await Remote.acceptInvite(sb, invite.token!)
            forgetInvite()
          })}>Join {invite.info!.companyName}</button>
        )}
        {error && <p className="error">{error}</p>}
        <div className="auth-links">
          <button onClick={() => { forgetInvite(); setOwnCompany(true) }}>Set up my own company instead</button>
          <button onClick={() => void sb.auth.signOut()}>Sign out</button>
        </div>
      </Shell>
    )
  }

  return (
    <Shell title="Set up your company">
      <form className="form" onSubmit={(e) => run(e, () => Remote.createOrg(sb, name, defaultCatalog()))}>
        <Field label="Company name"><input required value={name} placeholder="e.g. Roofing America" onChange={(e) => setName(e.target.value)} /></Field>
        <button className="btn primary wide" disabled={busy}>Create company</button>
      </form>
      <p className="muted spaced">Joining a team instead? Ask your boss to invite you, then open the link they send you on this phone.</p>
      {error && <p className="error">{error}</p>}
      <div className="auth-links"><button onClick={() => void sb.auth.signOut()}>Sign out</button></div>
    </Shell>
  )
}

function SignedIn({ sb, session, children }: { sb: SupabaseClient; session: Session; children: ReactNode }) {
  const [org, setOrg] = useState<Org | null>()
  const [error, setError] = useState<string>()
  const load = useCallback(async () => {
    try {
      const found = await Remote.myOrg(sb, session.user.id, session.user.email ?? '')
      if (found) forgetInvite()
      setOrg(found ?? null)
    } catch (e) {
      setError(msg(e))
    }
  }, [sb, session.user.id, session.user.email])
  useEffect(() => {
    void load()
  }, [load])
  const remote = useMemo(() => (org ? new Remote(sb, org) : undefined), [sb, org])

  if (error) return <div className="splash"><p>{error}</p><button className="btn" onClick={() => void load()}>Try again</button></div>
  if (org === undefined) return <div className="splash"><p>Loading…</p></div>
  if (!remote) return <Onboarding sb={sb} onDone={() => void load()} />
  return <StoreProvider key={`${remote.org.id}-${remote.org.role}`} remote={remote}>{children}</StoreProvider>
}

/** Signs the user in when the app has a server; otherwise runs on this device with sample data. */
export function AuthGate({ children }: { children: ReactNode }) {
  const sb = supabase
  const [session, setSession] = useState<Session | null | undefined>(sb ? undefined : null)
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    if (!sb) return
    void sb.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      setSession(s)
    })
    return () => data.subscription.unsubscribe()
  }, [sb])

  if (!sb) return <StoreProvider>{children}</StoreProvider>
  if (session === undefined) return <div className="splash"><p>Loading…</p></div>
  if (recovering && session) return <NewPassword sb={sb} done={() => setRecovering(false)} />
  if (!session) return <SignIn sb={sb} />
  return <SignedIn sb={sb} session={session}>{children}</SignedIn>
}
