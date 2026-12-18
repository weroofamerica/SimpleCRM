import { useEffect, useState } from 'react'
import { useStore } from '../data/store'
import { go } from '../router'
import { BrandPicker, CalendarConnections, CompanyProfileForm, DocumentLibrary, LogoPicker } from './Company'

const STEP_KEY = 'simplecrm.setupStep'

const STEPS = [
  { id: 'company', title: 'Your company', intro: 'This shows on your proposals, so customers know who they\'re dealing with. You can change any of it later in Settings.' },
  { id: 'colors', title: 'Your colors', intro: 'Pick your brand colors and the whole app changes to match, for your team and on the proposals your customers see.' },
  { id: 'logo', title: 'Logo and photos', intro: 'Add your logo, and any photos you like to show customers (finished jobs, your crew, your trucks).' },
  { id: 'documents', title: 'Your documents', intro: 'Upload your contracts, work order forms, product sheets, warranties and color charts. You can attach them to any proposal.' },
  { id: 'calendars', title: 'Calendars', intro: 'Put your appointments where you already look: Google Calendar for the whole company, and the Calendar app on your iPhone.' },
  { id: 'done', title: 'You\'re set up', intro: '' },
] as const
type StepId = (typeof STEPS)[number]['id']

function savedStep(): number {
  try {
    const n = Number(sessionStorage.getItem(STEP_KEY))
    return Number.isInteger(n) && n >= 0 && n < STEPS.length ? n : 0
  } catch { return 0 }
}

/** The guided setup a new company sees first. Every step can be skipped; nothing here is required. */
export function SetupWizard({ startAt, flash }: { startAt?: StepId; flash?: { ok: boolean; text: string } }) {
  const { db, finishSetup } = useStore()
  const [step, setStep] = useState(() => (startAt ? STEPS.findIndex((s) => s.id === startAt) : savedStep()))
  const [finishing, setFinishing] = useState(false)
  const [error, setError] = useState<string>()
  const s = STEPS[step]

  useEffect(() => {
    try { sessionStorage.setItem(STEP_KEY, String(step)) } catch { /* ignore */ }
    window.scrollTo(0, 0)
  }, [step])

  const finish = async () => {
    setFinishing(true)
    setError(undefined)
    try {
      await finishSetup()
      try { sessionStorage.removeItem(STEP_KEY) } catch { /* ignore */ }
      go('/')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setFinishing(false)
    }
  }
  // Make sure a field being typed in saves (on blur) before the step changes.
  const move = (to: number) => {
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    setTimeout(() => setStep(Math.max(0, Math.min(STEPS.length - 1, to))), 0)
  }

  return (
    <div className="setup">
      <header className="topbar">
        {db.settings.logoUrl ? <img className="topbar-logo" src={db.settings.logoUrl} alt="" /> : <span className="brand-mark" aria-hidden>▲</span>}
        <h1>Set up {db.settings.companyName}</h1>
        <div className="topbar-action">
          {s.id !== 'done' && <button type="button" className="link-btn on-bar" disabled={finishing} onClick={() => void finish()}>Later</button>}
        </div>
      </header>
      <div className="setup-progress" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((x, i) => <span key={x.id} className={i <= step ? 'on' : ''} />)}
      </div>
      <div className="setup-head pad">
        <small className="muted">Step {step + 1} of {STEPS.length}</small>
        <h2>{s.title}</h2>
        {s.intro && <p>{s.intro}</p>}
      </div>

      {s.id === 'company' && <CompanyProfileForm />}
      {s.id === 'colors' && <BrandPicker />}
      {s.id === 'logo' && (
        <>
          <LogoPicker />
          <DocumentLibrary only={['photo']} defaultCategory="photo" title="Photos and other media" />
        </>
      )}
      {s.id === 'documents' && <DocumentLibrary only={['contract', 'work_order', 'product_info', 'color_chart', 'warranty', 'other']} />}
      {s.id === 'calendars' && <CalendarConnections flash={flash} />}
      {s.id === 'done' && (
        <div className="pad setup-done">
          <ul className="checklist">
            <li className={db.settings.companyPhone || db.settings.companyAddress ? 'on' : ''}>Company details</li>
            <li className={db.settings.brandPrimary !== '#10284a' || db.settings.brandAccent !== '#e8622c' ? 'on' : ''}>Brand colors</li>
            <li className={db.settings.logoUrl ? 'on' : ''}>Logo</li>
            <li className={db.documents.length ? 'on' : ''}>{db.documents.length} document{db.documents.length === 1 ? '' : 's'}</li>
          </ul>
          <p>Anything you skipped is in Settings whenever you're ready. Next: add your price list, invite your team, and create your first lead.</p>
        </div>
      )}

      {error && <p className="error pad" role="alert">{error}</p>}
      <div className="setup-nav pad">
        {step > 0 && s.id !== 'done' && <button type="button" className="btn" onClick={() => move(step - 1)}>Back</button>}
        {s.id === 'done' ? (
          <button type="button" className="btn primary wide" disabled={finishing} onClick={() => void finish()}>{finishing ? 'Saving…' : 'Start using SimpleCRM'}</button>
        ) : (
          <>
            {s.id !== 'company' && <button type="button" className="btn" onClick={() => move(step + 1)}>Skip</button>}
            <button type="button" className="btn primary" onClick={() => move(step + 1)}>Next</button>
          </>
        )}
      </div>
    </div>
  )
}
