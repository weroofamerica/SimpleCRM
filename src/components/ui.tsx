import { useEffect, useState, type ReactNode } from 'react'
import { useOptionalStore, useStore } from '../data/store'
import type { BinKind } from '../data/types'
import { back } from '../router'

export function Header({ title, onBack, action }: { title: string; onBack?: boolean; action?: ReactNode }) {
  const logo = useOptionalStore()?.db.settings.logoUrl
  return (
    <header className="topbar">
      {onBack ? (
        <button className="icon-btn" aria-label="Back" onClick={back}>‹</button>
      ) : (
        logo ? <img className="topbar-logo" src={logo} alt="" /> : <span className="brand-mark" aria-hidden>▲</span>
      )}
      <h1>{title}</h1>
      <div className="topbar-action">{action}</div>
    </header>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function ChipPicker({
  options, value, onChange, multi = false,
}: { options: string[]; value: string[]; onChange: (v: string[]) => void; multi?: boolean }) {
  const toggle = (o: string) => {
    if (multi) onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o])
    else onChange(value[0] === o ? [] : [o])
  }
  return (
    <div className="chips">
      {options.map((o) => (
        <button type="button" key={o} className={`chip ${value.includes(o) ? 'on' : ''}`} onClick={() => toggle(o)}>
          {o}
        </button>
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Destructive button that asks for a second tap instead of a browser dialog (dialogs are blocked in some viewers). */
export function ConfirmButton({ label, confirmLabel, onConfirm }: { label: string; confirmLabel: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button type="button" className={`btn danger wide ${armed ? 'armed' : ''}`} onClick={() => (armed ? onConfirm() : setArmed(true))}>
      {armed ? confirmLabel : label}
    </button>
  )
}

/** Delete that moves the record to the recycle bin. Shown only to roles allowed to delete it.
 *  If the record can't be deleted (a signed proposal), explains why instead. */
export function TrashButton({ kind, id, label, extra, onDone }: { kind: BinKind; id: string; label: string; extra?: string; onDone: () => void }) {
  const { trash, can } = useStore()
  const [error, setError] = useState<string>()
  if (!can(kind === 'proposal' ? 'proposal.trash' : 'crm.trash')) return null
  return (
    <>
      {error && <p className="error">{error}</p>}
      <ConfirmButton label={label} confirmLabel={extra ?? 'Tap again to move it to the recycle bin'} onConfirm={() => {
        const why = trash(kind, id)
        if (why) setError(why)
        else onDone()
      }} />
    </>
  )
}
