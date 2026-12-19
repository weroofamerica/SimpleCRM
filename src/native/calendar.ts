import { CapacitorCalendar } from '@ebarooni/capacitor-calendar'
import type { Appointment, Contact } from '../data/types'
import { kindLabel } from '../data/types'
import { calendarEventUrl, type Remote } from '../data/remote'
import { isNative } from '../platform'

const details = (a: Appointment, c?: Contact) =>
  [kindLabel(a.kind), c?.name, c?.phone, a.notes].filter(Boolean).join('\n')

/** iPhone app: opens the phone's own "New Event" screen, filled in, so the person picks the calendar and taps Add. */
async function addOnPhone(a: Appointment, c?: Contact) {
  const start = new Date(a.start).getTime()
  await CapacitorCalendar.createEventWithPrompt({
    title: a.title,
    location: a.location,
    startDate: start,
    endDate: start + a.durationMin * 60_000,
    description: details(a, c),
    alerts: [-60],
  })
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

/** A one-event calendar file (used in preview mode, where there's no server to make one). */
export function appointmentIcs(a: Appointment, c: Contact | undefined, company: string) {
  const start = new Date(a.start)
  const end = new Date(start.getTime() + a.durationMin * 60_000)
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//SimpleCRM//${esc(company)}//EN`, 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${a.id}@simplecrm`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(a.title)}`, a.location ? `LOCATION:${esc(a.location)}` : '', `DESCRIPTION:${esc(details(a, c))}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-PT1H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n') + '\r\n'
}

/** Adds one appointment to this person's own calendar, whichever way works where the app is running. */
export async function addToMyCalendar(a: Appointment, c: Contact | undefined, opts: { remote?: Remote; company: string }) {
  if (isNative) return addOnPhone(a, c)
  if (opts.remote) {
    // The server's .ics link: on iPhone Safari it opens straight into "Add to Calendar".
    const token = await opts.remote.calendarFeedToken()
    window.location.href = calendarEventUrl(token, a.id)
    return
  }
  const url = URL.createObjectURL(new Blob([appointmentIcs(a, c, opts.company)], { type: 'text/calendar' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${a.title.replace(/[^\w -]+/g, '').trim() || 'appointment'}.ics`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
