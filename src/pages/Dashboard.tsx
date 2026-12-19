import { Header, Section, Empty } from '../components/ui'
import { roleLabel } from '../data/roles'
import { useStore } from '../data/store'
import { STAGES, kindLabel } from '../data/types'
import { dayKey, daysSince, money, plural, timeOfDay } from '../format'
import { PushInvite } from './Notifications'

const FOLLOW_UP_DAYS = 3

/** Crew and subcontractors see only the jobs they're assigned to. Jobs arrive in phase 5. */
export function FieldHome() {
  const { db, role } = useStore()
  return (
    <>
      <Header title={db.settings.companyName} action={<a className="icon-btn" href="#/settings" aria-label="Settings">⚙</a>} />
      <div className="field-home">
        <h2>Your jobs</h2>
        <p className="card">No jobs assigned to you yet. When the office puts you on a job, it shows up here with the address and the work to do.</p>
        <p className="muted">Signed in as {roleLabel(role)}.</p>
      </div>
    </>
  )
}

export function Dashboard() {
  const { db, can } = useStore()
  const showMoney = can('money.read')
  const contactName = (id?: string) => db.contacts.find((c) => c.id === id)?.name ?? ''

  const today = dayKey(new Date())
  const todays = db.appointments
    .filter((a) => dayKey(new Date(a.start)) === today)
    .sort((a, b) => a.start.localeCompare(b.start))

  const open = db.deals.filter((d) => STAGES.find((s) => s.id === d.stage)?.open)
  const pipelineValue = open.reduce((n, d) => n + d.value, 0)

  const now = new Date()
  const thisMonth = (iso: string) => {
    const d = new Date(iso)
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
  }
  const wonThisMonth = db.deals.filter((d) => d.stage === 'won' && thisMonth(d.stageChangedAt))
  const closed = db.deals.filter((d) => d.stage === 'won' || d.stage === 'lost')
  const winRate = closed.length ? Math.round((100 * closed.filter((d) => d.stage === 'won').length) / closed.length) : 0

  const needsFollowUp = db.deals
    .filter((d) => d.stage === 'proposal_sent' && daysSince(d.stageChangedAt) >= FOLLOW_UP_DAYS)
    .sort((a, b) => a.stageChangedAt.localeCompare(b.stageChangedAt))
  const newLeads = db.deals.filter((d) => d.stage === 'new')

  return (
    <>
      <Header title={db.settings.companyName} action={<a className="icon-btn" href="#/settings" aria-label="Settings">⚙</a>} />
      <PushInvite />
      <div className="stats">
        <a className="stat" href="#/deals">
          <span className="stat-value">{showMoney ? money(pipelineValue) : open.length}</span>
          <span className="stat-label">Open pipeline{showMoney && <> · {plural(open.length, 'deal')}</>}</span>
        </a>
        <a className="stat" href="#/deals/stage/won">
          <span className="stat-value">{showMoney ? money(wonThisMonth.reduce((n, d) => n + d.value, 0)) : wonThisMonth.length}</span>
          <span className="stat-label">Sold this month{showMoney && <> · {wonThisMonth.length}</>}</span>
        </a>
        <a className="stat" href="#/deals/stage/new">
          <span className="stat-value">{newLeads.length}</span>
          <span className="stat-label">New leads</span>
        </a>
        <div className="stat">
          <span className="stat-value">{winRate}%</span>
          <span className="stat-label">Win rate</span>
        </div>
      </div>

      <Section title="Today" action={can('schedule.write') ? <a href="#/calendar/new">+ Add</a> : undefined}>
        {todays.length === 0 ? (
          <Empty>Nothing scheduled today.</Empty>
        ) : (
          <ul className="list">
            {todays.map((a) => (
              <li key={a.id}>
                <a className="row" href={`#/calendar/${a.id}`}>
                  <span className="row-time">{timeOfDay(a.start)}</span>
                  <span className="row-main">
                    <strong>{a.title}</strong>
                    <small>{[kindLabel(a.kind), contactName(a.contactId), a.location].filter(Boolean).join(' · ')}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Needs a follow-up">
        {needsFollowUp.length === 0 ? (
          <Empty>No proposals waiting more than {FOLLOW_UP_DAYS} days.</Empty>
        ) : (
          <ul className="list">
            {needsFollowUp.map((d) => (
              <li key={d.id}>
                <a className="row" href={`#/deals/${d.id}`}>
                  <span className="row-main">
                    <strong>{contactName(d.contactId)}</strong>
                    <small>{d.title} · sent {daysSince(d.stageChangedAt)} days ago</small>
                  </span>
                  {showMoney && <span className="row-value">{money(d.value)}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Pipeline by stage">
        <ul className="list">
          {STAGES.filter((s) => s.open).map((s) => {
            const ds = db.deals.filter((d) => d.stage === s.id)
            return (
              <li key={s.id}>
                <a className="row" href={`#/deals/stage/${s.id}`}>
                  <span className="row-main"><strong>{s.label}</strong><small>{plural(ds.length, 'deal')}</small></span>
                  {showMoney && <span className="row-value">{money(ds.reduce((n, d) => n + d.value, 0))}</span>}
                </a>
              </li>
            )
          })}
        </ul>
      </Section>
    </>
  )
}
