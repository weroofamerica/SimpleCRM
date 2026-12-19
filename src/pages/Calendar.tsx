import { useState, type FormEvent } from 'react'
import { Empty, Field, Header, TrashButton } from '../components/ui'
import { newId, useStore } from '../data/store'
import { APPOINTMENT_KINDS, kindLabel, type Appointment, type AppointmentKind, type Contact } from '../data/types'
import { addToMyCalendar } from '../native/calendar'
import { dayHeading, dayKey, mapHref, timeOfDay, toLocalInput } from '../format'
import { back, go } from '../router'

const DAY = 86_400_000

export function CalendarView() {
  const { db } = useStore()
  const [selected, setSelected] = useState(dayKey(new Date()))
  const contactName = (id?: string) => db.contacts.find((c) => c.id === id)?.name

  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const strip = Array.from({ length: 14 }, (_, i) => new Date(start.getTime() + i * DAY))
  const countOn = (k: string) => db.appointments.filter((a) => dayKey(new Date(a.start)) === k).length

  const upcoming = db.appointments
    .filter((a) => dayKey(new Date(a.start)) >= selected)
    .sort((a, b) => a.start.localeCompare(b.start))
  const groups = new Map<string, Appointment[]>()
  for (const a of upcoming) {
    const k = dayKey(new Date(a.start))
    groups.set(k, [...(groups.get(k) ?? []), a])
  }

  return (
    <>
      <Header title="Calendar" />
      <div className="day-strip">
        {strip.map((d) => {
          const k = dayKey(d)
          return (
            <button key={k} className={`day ${k === selected ? 'on' : ''}`} onClick={() => setSelected(k)}>
              <small>{d.toLocaleDateString('en-US', { weekday: 'short' })}</small>
              <strong>{d.getDate()}</strong>
              {countOn(k) > 0 && <span className="dot" aria-label={`${countOn(k)} appointments`} />}
            </button>
          )
        })}
      </div>
      {groups.size === 0 ? <Empty>Nothing scheduled from this day on.</Empty> : (
        [...groups].map(([k, list]) => (
          <section key={k} className="section">
            <div className="section-head"><h2>{dayHeading(new Date(`${k}T12:00:00`))}</h2></div>
            <ul className="list">
              {list.map((a) => (
                <li key={a.id}>
                  <a className={`row k-${a.kind}`} href={`#/calendar/${a.id}`}>
                    <span className="row-time">{timeOfDay(a.start)}</span>
                    <span className="row-main">
                      <strong>{a.title}</strong>
                      <small>{[kindLabel(a.kind), contactName(a.contactId), a.location].filter(Boolean).join(' · ')}</small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  )
}

function AddToCalendarButton({ appointment, contact }: { appointment: Appointment; contact?: Contact }) {
  const { db, remote } = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const add = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await addToMyCalendar(appointment, contact, { remote, company: db.settings.companyName })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      // Closing the phone's New Event screen without saving isn't an error.
      if (!/cancel/i.test(msg)) setError(msg)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="spaced">
      <button type="button" className="btn wide" disabled={busy} onClick={() => void add()}>{busy ? 'Opening…' : '📅 Add to my calendar'}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}

export function AppointmentDetail({ id }: { id: string }) {
  const { db, can } = useStore()
  const a = db.appointments.find((x) => x.id === id)
  if (!a) return <><Header title="Appointment" onBack /><Empty>This appointment isn't here. It may have been deleted.</Empty></>
  const c = db.contacts.find((x) => x.id === a.contactId)
  const deal = db.deals.find((x) => x.id === a.dealId)
  const end = new Date(new Date(a.start).getTime() + a.durationMin * 60_000)
  return (
    <>
      <Header title={a.title} onBack action={can('schedule.write') ? <a href={`#/calendar/${a.id}/edit`}>Edit</a> : undefined} />
      <div className="pad">
        <dl className="facts">
          <dt>Type</dt><dd>{kindLabel(a.kind)}</dd>
          <dt>When</dt><dd>{dayHeading(new Date(a.start))}, {timeOfDay(a.start)} to {timeOfDay(end.toISOString())}</dd>
          {c && <><dt>Contact</dt><dd><a href={`#/contacts/${c.id}`}>{c.name}</a></dd></>}
          {deal && <><dt>Deal</dt><dd><a href={`#/deals/${deal.id}`}>{deal.title}</a></dd></>}
          {a.location && <><dt>Where</dt><dd><a href={mapHref(a.location)} target="_blank" rel="noreferrer">{a.location}</a></dd></>}
        </dl>
        {a.notes && <p className="notes">{a.notes}</p>}
        <AddToCalendarButton appointment={a} contact={c} />
        <TrashButton kind="appointment" id={a.id} label="Delete appointment" onDone={() => go('/calendar')} />
      </div>
    </>
  )
}

export function AppointmentForm({ id, contactId, dealId }: { id?: string; contactId?: string; dealId?: string }) {
  const { db, upsertAppointment } = useStore()
  const existing = id ? db.appointments.find((x) => x.id === id) : undefined
  const deal = dealId ? db.deals.find((x) => x.id === dealId) : undefined
  const cid = contactId ?? deal?.contactId
  const contact = db.contacts.find((x) => x.id === cid)
  const defaultStart = () => {
    const d = new Date(Date.now() + DAY)
    d.setHours(9, 0, 0, 0)
    return d.toISOString()
  }
  const [a, setA] = useState<Appointment>(
    existing ?? {
      id: newId(), title: deal ? `Inspect: ${deal.title}` : '', kind: 'inspection', start: defaultStart(), durationMin: 60,
      contactId: cid, dealId, location: deal?.address || contact?.address,
    },
  )
  const set = <K extends keyof Appointment>(k: K, v: Appointment[K]) => setA((x) => ({ ...x, [k]: v }))
  const save = (e: FormEvent) => {
    e.preventDefault()
    upsertAppointment({ ...a, title: a.title.trim() || kindLabel(a.kind) })
    if (existing) back()
    else go(`/calendar/${a.id}`)
  }
  const contacts = [...db.contacts].sort((x, y) => x.name.localeCompare(y.name))
  return (
    <>
      <Header title={existing ? 'Edit appointment' : 'New appointment'} onBack />
      <form className="form pad" onSubmit={save}>
        <Field label="Type">
          <select value={a.kind} onChange={(e) => set('kind', e.target.value as AppointmentKind)}>
            {APPOINTMENT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </Field>
        <Field label="Title"><input value={a.title} placeholder={kindLabel(a.kind)} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="Starts">
          <input type="datetime-local" required value={toLocalInput(a.start)} onChange={(e) => e.target.value && set('start', new Date(e.target.value).toISOString())} />
        </Field>
        <Field label="Length">
          <select value={a.durationMin} onChange={(e) => set('durationMin', Number(e.target.value))}>
            {[15, 30, 45, 60, 90, 120, 240, 480].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} hr`}</option>)}
          </select>
        </Field>
        <Field label="Contact">
          <select value={a.contactId ?? ''} onChange={(e) => set('contactId', e.target.value || undefined)}>
            <option value="">None</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Location"><input value={a.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>
        <Field label="Notes"><textarea rows={3} value={a.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
        <button className="btn primary wide" type="submit">Save</button>
      </form>
    </>
  )
}
