import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { ConfirmButton, Empty, Field, Header, Section } from '../components/ui'
import { brandVars, contrast, isHex, SWATCHES } from '../brand'
import { calendarFeedUrl, type GoogleCalendarLink } from '../data/remote'
import { formatBytes } from '../data/files'
import { useStore } from '../data/store'
import {
  APPOINTMENT_KINDS, categoryLabel, DOCUMENT_CATEGORIES, type AppointmentKind, type CompanyDocument, type DocumentCategory,
} from '../data/types'
import { isNative } from '../platform'
import { useOpenDocument } from '../data/docs'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/* ---------- Company details ---------- */

const US_ZONES: [string, string][] = [
  ['America/New_York', 'Eastern'], ['America/Chicago', 'Central'], ['America/Denver', 'Mountain'],
  ['America/Phoenix', 'Arizona'], ['America/Los_Angeles', 'Pacific'], ['America/Anchorage', 'Alaska'], ['Pacific/Honolulu', 'Hawaii'],
]
function zoneOptions(current: string): [string, string][] {
  let all: string[] = []
  try { all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [] } catch { /* old browser */ }
  const known = new Set(US_ZONES.map(([z]) => z))
  const rest = [...new Set([current, ...all])].filter((z) => z && !known.has(z)).map((z): [string, string] => [z, z.replace(/_/g, ' ')])
  return [...US_ZONES.map(([z, l]): [string, string] => [z, `${l} time (${z.split('/')[1].replace(/_/g, ' ')})`]), ...rest]
}

type ProfileKey = 'companyName' | 'companyPhone' | 'companyEmail' | 'website' | 'companyAddress' | 'licenseNumber'
const PROFILE_FIELDS: { key: ProfileKey; label: string; type?: string; mode?: 'tel' | 'email' | 'url'; placeholder?: string; multi?: boolean }[] = [
  { key: 'companyName', label: 'Company name' },
  { key: 'companyPhone', label: 'Phone', type: 'tel', mode: 'tel', placeholder: '(555) 555-0100' },
  { key: 'companyEmail', label: 'Email for customers', type: 'email', mode: 'email', placeholder: 'office@yourcompany.com' },
  { key: 'website', label: 'Website', type: 'url', mode: 'url', placeholder: 'https://yourcompany.com' },
  { key: 'companyAddress', label: 'Business address', multi: true, placeholder: 'Street, city, state, ZIP' },
  { key: 'licenseNumber', label: 'Contractor license number', placeholder: 'Shown on proposals' },
]

/** Company name and contact details. Each field saves when you leave it. */
export function CompanyProfileForm() {
  const { db, updateSettings, can } = useStore()
  const s = db.settings
  const [draft, setDraft] = useState<Record<ProfileKey, string>>(() => ({
    companyName: s.companyName, companyPhone: s.companyPhone ?? '', companyEmail: s.companyEmail ?? '',
    website: s.website ?? '', companyAddress: s.companyAddress ?? '', licenseNumber: s.licenseNumber ?? '',
  }))
  const editable = can('settings')
  const save = (key: ProfileKey) => {
    let v = draft[key].trim()
    if (key === 'companyName' && !v) return setDraft((d) => ({ ...d, companyName: s.companyName }))
    if (key === 'website' && v && !/^https?:\/\//i.test(v)) v = `https://${v}`
    if (v !== draft[key]) setDraft((d) => ({ ...d, [key]: v }))
    if (v !== (s[key] ?? '')) updateSettings({ [key]: key === 'companyName' ? v : v || undefined })
  }
  return (
    <div className="form pad">
      {PROFILE_FIELDS.map((f) => (
        <Field key={f.key} label={f.label}>
          {f.multi ? (
            <textarea rows={2} value={draft[f.key]} disabled={!editable} placeholder={f.placeholder}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} onBlur={() => save(f.key)} />
          ) : (
            <input type={f.type ?? 'text'} inputMode={f.mode} value={draft[f.key]} disabled={!editable} placeholder={f.placeholder}
              autoComplete={f.key === 'companyName' ? 'organization' : 'off'}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} onBlur={() => save(f.key)} />
          )}
        </Field>
      ))}
      <Field label="Time zone (for calendar events)">
        <select value={s.timeZone} disabled={!editable} onChange={(e) => updateSettings({ timeZone: e.target.value })}>
          {zoneOptions(s.timeZone).map(([z, l]) => <option key={z} value={z}>{l}</option>)}
        </select>
      </Field>
    </div>
  )
}

/* ---------- Brand colors ---------- */

function ColorSlot({ label, value, active, onPick }: { label: string; value: string; active: boolean; onPick: () => void }) {
  return (
    <button type="button" className={`color-slot${active ? ' on' : ''}`} onClick={onPick} aria-pressed={active}>
      <span className="color-dot" style={{ background: value }} />
      <span className="row-main"><strong>{label}</strong><small>{value.toUpperCase()}</small></span>
    </button>
  )
}

/** A small copy of the app in the chosen colors. */
function BrandPreview({ primary, accent, name, logoUrl }: { primary: string; accent: string; name: string; logoUrl?: string }) {
  const vars = brandVars({ brandPrimary: primary, brandAccent: accent }) as CSSProperties
  return (
    <div className="brand-preview" style={vars} aria-label="Preview of your colors">
      <div className="bp-bar">
        {logoUrl ? <img src={logoUrl} alt="" /> : <span className="brand-mark">▲</span>}
        <strong>{name}</strong>
      </div>
      <div className="bp-body">
        <span className="bp-link">Johnson roof replacement</span>
        <span className="bp-row"><span className="btn primary">Send proposal</span><span className="bp-fab">+</span></span>
      </div>
    </div>
  )
}

/** Pick the main and accent colors from the color chart, the system color picker, or a hex code. */
export function BrandPicker() {
  const { db, updateSettings, can } = useStore()
  const s = db.settings
  const [colors, setColors] = useState({ primary: s.brandPrimary, accent: s.brandAccent })
  const [slot, setSlot] = useState<'primary' | 'accent'>('primary')
  const [hexDraft, setHexDraft] = useState(s.brandPrimary)
  const editable = can('settings')
  const current = colors[slot]

  // Save a moment after the last change, so dragging the color picker isn't dozens of saves.
  const saved = useRef(colors)
  useEffect(() => {
    if (colors.primary === saved.current.primary && colors.accent === saved.current.accent) return
    const t = setTimeout(() => {
      saved.current = colors
      updateSettings({ brandPrimary: colors.primary, brandAccent: colors.accent })
    }, 500)
    return () => clearTimeout(t)
  }, [colors, updateSettings])

  const set = (c: string) => {
    if (!editable || !isHex(c)) return
    const v = c.toLowerCase()
    setColors((x) => ({ ...x, [slot]: v }))
    setHexDraft(v)
  }
  const pickSlot = (k: 'primary' | 'accent') => { setSlot(k); setHexDraft(colors[k]) }
  const light = contrast(colors.primary, '#ffffff') < 3.5

  return (
    <div className="pad brand-picker">
      <div className="color-slots">
        <ColorSlot label="Main color" value={colors.primary} active={slot === 'primary'} onPick={() => pickSlot('primary')} />
        <ColorSlot label="Accent color" value={colors.accent} active={slot === 'accent'} onPick={() => pickSlot('accent')} />
      </div>
      <p className="muted">
        {slot === 'primary' ? 'The main color is the top bar and buttons.' : 'The accent color is the + button and highlights.'} Tap a color, or enter your own.
      </p>
      <div className="swatches" role="radiogroup" aria-label={slot === 'primary' ? 'Main color' : 'Accent color'}>
        {SWATCHES.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={current === c} aria-label={c} disabled={!editable}
            className={`swatch${current === c ? ' on' : ''}`} style={{ background: c }} onClick={() => set(c)} />
        ))}
      </div>
      <div className="hex-row">
        <label className="color-input" aria-label="Open the color picker">
          <input type="color" value={current} disabled={!editable} onChange={(e) => set(e.target.value)} />
          <span>Color picker</span>
        </label>
        <label className="hex-field">
          <span>Hex code</span>
          <input value={hexDraft} disabled={!editable} maxLength={7} spellCheck={false} autoCapitalize="off" placeholder="#10284A"
            onChange={(e) => {
              let v = e.target.value.trim()
              if (v && !v.startsWith('#')) v = `#${v}`
              setHexDraft(v)
              if (/^#[0-9a-f]{6}$/i.test(v)) set(v)
            }}
            onBlur={() => setHexDraft(current)} />
        </label>
      </div>
      {hexDraft !== current && !/^#[0-9a-f]{6}$/i.test(hexDraft) && hexDraft.length >= 7 && <p className="error">A hex code is # and 6 letters or numbers, like #10284A.</p>}
      <BrandPreview primary={colors.primary} accent={colors.accent} name={s.companyName} logoUrl={s.logoUrl} />
      {light && <p className="muted">Your main color is light, so text on it is dark to stay readable.</p>}
      {editable && (colors.primary !== '#10284a' || colors.accent !== '#e8622c') && (
        <button type="button" className="btn link-btn" onClick={() => { setColors({ primary: '#10284a', accent: '#e8622c' }); setHexDraft(slot === 'primary' ? '#10284a' : '#e8622c') }}>
          Go back to the standard colors
        </button>
      )}
    </div>
  )
}

/* ---------- Logo ---------- */

export function LogoPicker() {
  const { db, uploadLogo, updateSettings, can } = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const editable = can('settings')
  const pick = async (file?: File) => {
    if (!file) return
    setBusy(true)
    setError(undefined)
    try { await uploadLogo(file) } catch (e) { setError(errorText(e)) } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  const logo = db.settings.logoUrl
  return (
    <div className="pad logo-picker">
      <div className="logo-box">{logo ? <img src={logo} alt="Your logo" /> : <span className="muted">No logo yet</span>}</div>
      {editable && (
        <div className="row-buttons">
          <label className={`btn primary${busy ? ' disabled' : ''}`}>
            {busy ? 'Uploading…' : logo ? 'Change logo' : 'Upload logo'}
            <input ref={input} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
          </label>
          {logo && <button type="button" className="btn" onClick={() => updateSettings({ logoUrl: undefined })}>Remove</button>}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <p className="muted">A PNG with a clear background looks best. It shows in the app's top bar and on proposals your customers see.</p>
    </div>
  )
}

/* ---------- Document library ---------- */

const stripExt = (n: string) => n.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_]+/g, ' ').trim() || n
const fileIcon = (d: CompanyDocument) => (d.mimeType.startsWith('image/') ? '🖼' : d.mimeType === 'application/pdf' ? '📄' : '📎')

function DocumentRow({ d }: { d: CompanyDocument }) {
  const { updateDocument, deleteDocument, can } = useStore()
  const open = useOpenDocument()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(d.name)
  const [error, setError] = useState<string>()
  const editable = can('docs.write')
  return (
    <li>
      <div className="row doc-row">
        <span className="doc-icon" aria-hidden>{fileIcon(d)}</span>
        <button type="button" className="row-main as-link" onClick={() => void open(d)}>
          <strong>{d.name}</strong>
          <small>{categoryLabel(d.category)} · {formatBytes(d.sizeBytes)}</small>
        </button>
        {editable && <button type="button" className="btn small" onClick={() => setEditing((x) => !x)}>{editing ? 'Done' : 'Edit'}</button>}
      </div>
      {editing && (
        <div className="form pad doc-edit">
          <Field label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== d.name && updateDocument(d.id, { name: name.trim() })} />
          </Field>
          <Field label="Kind of document">
            <select value={d.category} onChange={(e) => updateDocument(d.id, { category: e.target.value as DocumentCategory })}>
              {DOCUMENT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
          <ConfirmButton label="Delete document" confirmLabel="Tap again to delete for good" onConfirm={() => void deleteDocument(d.id).then(setError)} />
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </li>
  )
}

/** Upload and manage the company's contracts, work orders, product sheets, color charts and photos. */
export function DocumentLibrary({ only, defaultCategory = 'contract', title = 'Your documents' }: {
  only?: DocumentCategory[]; defaultCategory?: DocumentCategory; title?: string
}) {
  const { db, addDocument, can } = useStore()
  const [category, setCategory] = useState<DocumentCategory>(defaultCategory)
  const [uploads, setUploads] = useState<{ name: string; error?: string }[]>([])
  const input = useRef<HTMLInputElement>(null)
  const choices = only ? DOCUMENT_CATEGORIES.filter((c) => only.includes(c.id)) : DOCUMENT_CATEGORIES
  const docs = db.documents.filter((d) => !only || only.includes(d.category))
  const busy = uploads.some((u) => !u.error)

  const upload = async (files: FileList | null) => {
    const list = [...(files ?? [])]
    if (!list.length) return
    setUploads(list.map((f) => ({ name: f.name })))
    for (const f of list) {
      try {
        await addDocument(f, stripExt(f.name), category)
        setUploads((u) => u.filter((x) => x.name !== f.name))
      } catch (e) {
        setUploads((u) => u.map((x) => (x.name === f.name ? { ...x, error: errorText(e) } : x)))
      }
    }
    if (input.current) input.current.value = ''
  }

  if (!can('docs.read')) return <Empty>Your role doesn't have access to company documents.</Empty>
  return (
    <>
      {can('docs.write') && (
        <div className="form pad">
          {choices.length > 1 && (
            <Field label="What are you uploading?">
              <select value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory)}>
                {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Field>
          )}
          <label className={`btn primary wide${busy ? ' disabled' : ''}`}>
            {busy ? 'Uploading…' : `Upload ${categoryLabel(category).toLowerCase()}`}
            <input ref={input} type="file" multiple hidden disabled={busy}
              accept={category === 'photo' ? 'image/*' : 'application/pdf,image/*,.doc,.docx,.xls,.xlsx,.txt'}
              onChange={(e) => void upload(e.target.files)} />
          </label>
          <p className="muted">PDFs, pictures and Word files, up to 25 MB each. You can pick several at once.</p>
          {uploads.map((u) => (
            <p key={u.name} className={u.error ? 'error' : 'muted'}>{u.error ? `${u.name}: ${u.error}` : `Uploading ${u.name}…`}</p>
          ))}
        </div>
      )}
      <Section title={title}>
        {docs.length ? (
          <ul className="list">{docs.map((d) => <DocumentRow key={d.id} d={d} />)}</ul>
        ) : (
          <Empty>Nothing uploaded yet.</Empty>
        )}
      </Section>
    </>
  )
}

/* ---------- Calendars ---------- */

function GoogleCalendarCard({ flash }: { flash?: { ok: boolean; text: string } }) {
  const { remote, can } = useStore()
  const [link, setLink] = useState<GoogleCalendarLink | null>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [note, setNote] = useState<string>()
  const editable = can('settings')

  const load = useCallback(async () => {
    if (!remote) return
    try { setLink(await remote.googleCalendar()) } catch (e) { setError(errorText(e)) }
  }, [remote])
  useEffect(() => {
    void load()
    // After connecting in Safari (iPhone app), coming back to the app refreshes this.
    const on = () => document.visibilityState === 'visible' && void load()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [load])

  if (!remote) {
    return <p className="muted pad-x">Google Calendar connects once you're signed in to the full version. In this preview, use "Add to my calendar" on an appointment.</p>
  }
  const act = async (what: 'google/start' | 'google/disconnect' | 'google/resync') => {
    setBusy(true)
    setError(undefined)
    setNote(undefined)
    try {
      if (what === 'google/start') {
        const { url } = await remote.calendarAction<{ url: string }>('google/start')
        // Google doesn't allow its sign-in inside an app's web view, so the iPhone app opens Safari for it.
        if (isNative) {
          window.open(url, '_blank')
          setNote('Finish signing in to Google in Safari, then come back to this app.')
        } else {
          window.location.href = url
        }
        return
      }
      const r = await remote.calendarAction<{ done?: number; failed?: number }>(what)
      if (what === 'google/resync') {
        setNote(r.failed ? `Copied ${r.done ?? 0}; ${r.failed} will be tried again in a few minutes.` : 'Everything is copied to Google Calendar.')
      }
      await load()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const toggleKind = async (k: AppointmentKind) => {
    if (!link) return
    const kinds = link.kinds.includes(k) ? link.kinds.filter((x) => x !== k) : [...link.kinds, k]
    if (!kinds.length) return setError('Keep at least one kind of appointment, or disconnect instead.')
    setLink({ ...link, kinds })
    try { await remote.setCalendarKinds(kinds) } catch (e) { setError(errorText(e)); void load() }
  }

  return (
    <div className="pad">
      {flash && <p className={flash.ok ? 'notice' : 'error'} role="status">{flash.text}</p>}
      {link === undefined ? <p className="muted">Checking…</p> : link ? (
        <>
          <dl className="facts">
            <dt>Google account</dt><dd>{link.email}</dd>
            <dt>Calendar</dt><dd>{link.calendarName}</dd>
            <dt>Last update</dt><dd>{link.lastSyncedAt ? new Date(link.lastSyncedAt).toLocaleString() : 'Not yet'}</dd>
          </dl>
          {link.lastError && <p className="error">Last problem: {link.lastError}</p>}
          <p className="muted">New and changed appointments appear in Google Calendar within a minute. Deleted ones are removed.</p>
          {editable && (
            <>
              <Field label="Which appointments go to Google">
                <div className="chips">
                  {APPOINTMENT_KINDS.map((k) => (
                    <button key={k.id} type="button" className={`chip${link.kinds.includes(k.id) ? ' on' : ''}`} aria-pressed={link.kinds.includes(k.id)} onClick={() => void toggleKind(k.id)}>{k.label}</button>
                  ))}
                </div>
              </Field>
              <div className="row-buttons">
                <button type="button" className="btn" disabled={busy} onClick={() => void act('google/resync')}>Copy everything again</button>
                <ConfirmButton label="Disconnect" confirmLabel="Tap again to disconnect" onConfirm={() => void act('google/disconnect')} />
              </div>
            </>
          )}
        </>
      ) : editable ? (
        <>
          <p>Every appointment (inspections, estimates, jobs) is added to a Google calendar called "{'<'}your company{'>'} (SimpleCRM)" and kept up to date.</p>
          <button type="button" className="btn primary wide" disabled={busy} onClick={() => void act('google/start')}>{busy ? 'Opening Google…' : 'Connect Google Calendar'}</button>
          <p className="muted">You'll sign in to Google and allow SimpleCRM to manage only the calendar it creates. It can't see your other calendars.</p>
        </>
      ) : (
        <p className="muted">Not connected. An owner or admin can connect the company's Google Calendar.</p>
      )}
      {note && <p className="notice" role="status">{note}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

function AppleCalendarCard() {
  const { remote, can } = useStore()
  const [token, setToken] = useState<string>()
  const [error, setError] = useState<string>()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!remote || !can('crm.read')) return
    remote.calendarFeedToken().then(setToken, (e) => setError(errorText(e)))
  }, [remote, can])
  if (!remote) return <p className="muted pad-x">The subscribe link works once you're signed in to the full version.</p>
  if (!can('crm.read')) return <p className="muted pad-x">Your role doesn't include the schedule.</p>
  const https = token ? calendarFeedUrl(token) : ''
  const webcal = https.replace(/^https:/, 'webcal:')
  const copy = async () => {
    try { await navigator.clipboard.writeText(https); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* show the link instead */ }
  }
  return (
    <div className="pad">
      <p>See every appointment in the iPhone's Calendar app (or Outlook, or any calendar app). It updates by itself.</p>
      {token ? (
        <>
          <a className="btn primary wide" href={webcal} onClick={(e) => { if (isNative) { e.preventDefault(); window.open(webcal, '_blank') } }}>Subscribe on this iPhone</a>
          <div className="row-buttons spaced">
            <button type="button" className="btn" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy link'}</button>
            <ConfirmButton label="Make a new link" confirmLabel="Tap again: the old link stops working"
              onConfirm={() => void remote.calendarFeedToken(true).then(setToken, (e) => setError(errorText(e)))} />
          </div>
          <p className="muted">This link is private to you: anyone with it can see the schedule. If it gets shared by mistake, make a new link.</p>
        </>
      ) : !error && <p className="muted">Loading your link…</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

export function CalendarConnections({ flash }: { flash?: { ok: boolean; text: string } }) {
  return (
    <>
      <Section title="Google Calendar (whole company)"><GoogleCalendarCard flash={flash} /></Section>
      <Section title="Apple Calendar (your iPhone)"><AppleCalendarCard /></Section>
      <p className="muted pad">{isNative
        ? 'Tip: on an appointment, tap "Add to my calendar" to put just that one on this phone.'
        : 'Tip: on an appointment, tap "Add to my calendar" to add just that one.'}</p>
    </>
  )
}

/* ---------- Settings pages ---------- */

export const CompanyProfilePage = () => <><Header title="Company details" onBack /><CompanyProfileForm /></>
export const BrandPage = () => (
  <><Header title="Logo and colors" onBack /><Section title="Logo"><LogoPicker /></Section><Section title="Colors"><BrandPicker /></Section></>
)
export const DocumentsPage = () => <><Header title="Documents" onBack /><DocumentLibrary /></>

export function CalendarSettingsPage({ status, detail }: { status?: string; detail?: string }) {
  const flash = status === 'connected'
    ? { ok: true, text: 'Google Calendar is connected. Your appointments are being added now.' }
    : status === 'error' ? { ok: false, text: `Google Calendar didn't connect: ${detail ? decodeURIComponent(detail) : 'unknown problem'}` } : undefined
  return <><Header title="Calendars" onBack /><CalendarConnections flash={flash} /></>
}
