import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Field } from '../components/ui'
import { Remote, type Org } from '../data/remote'
import { defaultCatalog } from '../data/seed'
import { StoreProvider } from '../data/store'
import { supabase } from '../data/supabase'

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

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
  const [mode, setMode] = useState<'in' | 'up' | 'forgot'>('in')
  const [email, setEmail] = useState('')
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
      } else if (mode === 'up') {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } })
        if (error) throw error
        if (!data.session) setNotice('Check your email to confirm your account, then sign in.')
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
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
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const run = async (e: FormEvent, f: () => Promise<void>) => {
    e.preventDefault()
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
  return (
    <Shell title="Set up your company">
      <form className="form" onSubmit={(e) => run(e, () => Remote.createOrg(sb, name, defaultCatalog()))}>
        <Field label="Company name"><input required value={name} placeholder="e.g. Roofing America" onChange={(e) => setName(e.target.value)} /></Field>
        <button className="btn primary wide" disabled={busy}>Create company</button>
      </form>
      <p className="auth-or">or join your team</p>
      <form className="form" onSubmit={(e) => run(e, () => Remote.joinOrg(sb, code))}>
        <Field label="Join code from your boss"><input required value={code} autoCapitalize="characters" onChange={(e) => setCode(e.target.value)} /></Field>
        <button className="btn wide" disabled={busy}>Join company</button>
      </form>
      {error && <p className="error">{error}</p>}
      <div className="auth-links"><button onClick={() => void sb.auth.signOut()}>Sign out</button></div>
    </Shell>
  )
}

function SignedIn({ sb, session, children }: { sb: SupabaseClient; session: Session; children: ReactNode }) {
  const [orgs, setOrgs] = useState<Org[] | null>(null)
  const [error, setError] = useState<string>()
  const load = useCallback(async () => {
    try {
      setOrgs(await Remote.myOrgs(sb))
    } catch (e) {
      setError(msg(e))
    }
  }, [sb])
  useEffect(() => {
    void load()
  }, [load, session.user.id])
  const org = orgs?.[0]
  const remote = useMemo(() => (org ? new Remote(sb, org) : undefined), [sb, org])

  if (error) return <div className="splash"><p>{error}</p><button className="btn" onClick={() => void load()}>Try again</button></div>
  if (!orgs) return <div className="splash"><p>Loading…</p></div>
  if (!remote) return <Onboarding sb={sb} onDone={() => void load()} />
  return <StoreProvider key={remote.org.id} remote={remote}>{children}</StoreProvider>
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
