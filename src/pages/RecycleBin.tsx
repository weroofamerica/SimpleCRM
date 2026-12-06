import { useState } from 'react'
import { Empty, Header } from '../components/ui'
import { useStore } from '../data/store'
import type { BinEntry } from '../data/types'
import { plural, timeAgo } from '../format'

const KIND = { contact: 'Customer', deal: 'Deal', proposal: 'Proposal', appointment: 'Appointment' }
const DAY = 86_400_000

function contents(e: BinEntry) {
  const parts = [
    e.kind !== 'deal' && e.deals.length ? plural(e.deals.length, 'deal') : '',
    e.kind !== 'proposal' && e.proposals.length ? plural(e.proposals.length, 'proposal') : '',
  ].filter(Boolean)
  return parts.length ? `with ${parts.join(' and ')}` : ''
}

export function RecycleBin() {
  const { db, restore, can } = useStore()
  const [restored, setRestored] = useState<string>()
  if (!can('bin')) return <><Header title="Recycle bin" onBack /><Empty>Only owners and admins can open the recycle bin.</Empty></>
  return (
    <>
      <Header title="Recycle bin" onBack />
      <p className="muted pad">Deleted items stay here for 90 days, then they're removed for good. Restoring brings back everything that was deleted with it.</p>
      {restored && <p className="notice" style={{ margin: '0 16px 12px' }}>Restored {restored}.</p>}
      {db.bin.length === 0 ? <Empty>The recycle bin is empty.</Empty> : (
        <ul className="list">
          {db.bin.map((e) => {
            const daysLeft = Math.max(0, 90 - Math.floor((Date.now() - new Date(e.deletedAt).getTime()) / DAY))
            const blocked =
              (e.kind === 'deal' && e.deals.some((d) => !db.contacts.some((c) => c.id === d.contactId))) ? 'Restore the customer first'
              : (e.kind === 'proposal' && e.proposals.some((p) => !db.deals.some((d) => d.id === p.dealId))) ? 'Restore the deal first'
              : undefined
            return (
              <li key={e.batch} className="member-row">
                <span><span className="role-pill">{KIND[e.kind]}</span> <strong>{e.label}</strong> {contents(e)}</span>
                <small className="muted">Deleted {timeAgo(e.deletedAt)} · removed for good in {plural(daysLeft, 'day')}</small>
                {blocked ? <p className="muted">{blocked}</p> : (
                  <button className="btn wide" onClick={() => { restore(e.batch); setRestored(e.label) }}>Restore</button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
