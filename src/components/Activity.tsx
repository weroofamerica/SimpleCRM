import { useEffect, useState } from 'react'
import { useStore } from '../data/store'
import { proposalStatusLabel, stageLabel, type ActivityEntry, type DealStage, type ProposalStatus } from '../data/types'
import { money, timeAgo } from '../format'
import { Empty, Section } from './ui'

const THING: Record<string, string> = {
  contacts: 'customer', deals: 'deal', appointments: 'appointment', proposals: 'proposal', catalog_items: 'price list item',
}
const VERB: Record<ActivityEntry['action'], string> = {
  added: 'added', changed: 'changed', deleted: 'deleted', restored: 'restored', voided: 'voided', purged: 'permanently removed', removed: 'removed',
}

/** Field names from the server (snake_case) and the device (camelCase), in plain words. Others are left out. */
const FIELDS: Record<string, string> = {
  name: 'Name', title: 'Title', value: 'Value', stage: 'Stage', status: 'Status', phone: 'Phone', email: 'Email', address: 'Address',
  company: 'Company', notes: 'Notes', tags: 'Tags', lead_source: 'Lead source', leadSource: 'Lead source', kind: 'Type',
  start_at: 'Time', start: 'Time', duration_min: 'Length', durationMin: 'Length', location: 'Location', lines: 'Line items',
  tax_rate: 'Tax rate', taxRate: 'Tax rate', discount: 'Discount', terms: 'Terms', signer_name: 'Signed by', signerName: 'Signed by',
  signature: 'Signature', void_reason: 'Void reason', voidReason: 'Void reason', contact_id: 'Customer', contactId: 'Customer',
}
const MONEY = new Set(['value', 'discount'])

function show(field: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '(blank)'
  if (MONEY.has(field)) return money(Number(v))
  if (field === 'stage') return stageLabel(v as DealStage)
  if (field === 'status') return proposalStatusLabel(v as ProposalStatus)
  if (field === 'start_at' || field === 'start') return new Date(String(v)).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
  if (field === 'lines' && Array.isArray(v)) return `${v.length} ${v.length === 1 ? 'item' : 'items'}`
  if (field === 'tax_rate' || field === 'taxRate') return `${v}%`
  if (field === 'duration_min' || field === 'durationMin') return `${v} min`
  if (Array.isArray(v)) return v.join(', ') || '(none)'
  const s = String(v)
  return s.length > 60 ? `${s.slice(0, 57)}…` : s
}

function Line({ e, showMoney }: { e: ActivityEntry; showMoney: boolean }) {
  const thing = THING[e.table] ?? e.table
  const changes = e.action === 'changed'
    ? Object.entries(e.changes).filter(([k]) => FIELDS[k] && (showMoney || !MONEY.has(k)))
    : []
  return (
    <li className="activity">
      <div><strong>{e.who}</strong> {VERB[e.action]} {thing} <em>{e.label}</em></div>
      {changes.length > 0 && (
        <ul className="activity-changes">
          {changes.map(([k, v]) => {
            const [before, after] = Array.isArray(v) ? v : [undefined, v]
            return <li key={k}>{FIELDS[k]}: {k === 'signature' ? 'signed' : <>{show(k, before)} → {show(k, after)}</>}</li>
          })}
        </ul>
      )}
      <small className="muted">{timeAgo(e.at)} · {new Date(e.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</small>
    </li>
  )
}

/** The change log for one customer or one deal: who did what, and when. */
export function Activity(filter: { contactId?: string; dealId?: string }) {
  const { db, loadActivity, can } = useStore()
  const [entries, setEntries] = useState<ActivityEntry[]>()
  const [error, setError] = useState<string>()
  const [all, setAll] = useState(false)
  const { contactId, dealId } = filter
  useEffect(() => {
    let live = true
    loadActivity({ contactId, dealId }).then(
      (x) => live && setEntries(x),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    )
    return () => { live = false }
  }, [db, loadActivity, contactId, dealId])

  const shown = all ? entries : entries?.slice(0, 8)
  return (
    <Section title="Activity">
      {error ? <p className="error pad-x">{error}</p>
        : !entries ? <p className="muted pad-x">Loading…</p>
        : entries.length === 0 ? <Empty>No changes recorded yet.</Empty>
        : (
          <>
            <ul className="list activity-list">{shown!.map((e) => <Line key={e.id} e={e} showMoney={can('money.read')} />)}</ul>
            {!all && entries.length > 8 && <div className="pad"><button className="btn wide" onClick={() => setAll(true)}>Show all {entries.length}</button></div>}
          </>
        )}
    </Section>
  )
}
