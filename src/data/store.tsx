import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Remote } from './remote'
import { DEFAULT_TERMS, defaultCatalog, seedDb } from './seed'
import type { Appointment, CatalogItem, Contact, Db, Deal, DealStage, Proposal, Settings } from './types'

const KEY = 'simplecrm.db.v1'

/** Fills in fields added after a device first saved its data. */
function withDefaults(db: Db): Db {
  return {
    ...db,
    catalog: db.catalog ?? defaultCatalog(),
    proposals: db.proposals ?? [],
    settings: { ...db.settings, defaultTaxRate: db.settings.defaultTaxRate ?? 0, proposalTerms: db.settings.proposalTerms ?? DEFAULT_TERMS },
  }
}

function loadLocal(): Db {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const db = JSON.parse(raw) as Db
      if (db.version === 1) return withDefaults(db)
    }
  } catch {
    // Storage unavailable or corrupt: fall back to sample data.
  }
  return seedDb()
}

export const newId = () =>
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/-/g, '').slice(0, 16)

/* Pure state changes, shared by the on-device and the server-backed modes. */
const upsert = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list]

const ops = {
  upsertContact: (d: Db, c: Contact): Db => ({ ...d, contacts: upsert(d.contacts, c) }),
  deleteContact: (d: Db, id: string): Db => {
    const dealIds = new Set(d.deals.filter((x) => x.contactId === id).map((x) => x.id))
    return {
      ...d,
      contacts: d.contacts.filter((x) => x.id !== id),
      deals: d.deals.filter((x) => x.contactId !== id),
      proposals: d.proposals.filter((p) => !dealIds.has(p.dealId)),
      appointments: d.appointments.map((a) => ({
        ...a,
        contactId: a.contactId === id ? undefined : a.contactId,
        dealId: a.dealId && dealIds.has(a.dealId) ? undefined : a.dealId,
      })),
    }
  },
  upsertDeal: (d: Db, x: Deal): Db => ({ ...d, deals: upsert(d.deals, x) }),
  deleteDeal: (d: Db, id: string): Db => ({
    ...d,
    deals: d.deals.filter((x) => x.id !== id),
    proposals: d.proposals.filter((p) => p.dealId !== id),
    appointments: d.appointments.map((a) => (a.dealId === id ? { ...a, dealId: undefined } : a)),
  }),
  upsertAppointment: (d: Db, a: Appointment): Db => ({ ...d, appointments: upsert(d.appointments, a) }),
  deleteAppointment: (d: Db, id: string): Db => ({ ...d, appointments: d.appointments.filter((x) => x.id !== id) }),
  updateSettings: (d: Db, patch: Partial<Settings>): Db => ({ ...d, settings: { ...d.settings, ...patch } }),
  upsertCatalogItem: (d: Db, x: CatalogItem): Db => ({ ...d, catalog: upsert(d.catalog, x) }),
  deleteCatalogItem: (d: Db, id: string): Db => ({ ...d, catalog: d.catalog.filter((x) => x.id !== id) }),
  upsertProposal: (d: Db, x: Proposal): Db => ({ ...d, proposals: upsert(d.proposals, x) }),
  deleteProposal: (d: Db, id: string): Db => ({ ...d, proposals: d.proposals.filter((x) => x.id !== id) }),
}

/** On-device numbering; the server numbers proposals itself in synced mode. */
const nextNumber = (d: Db) => Math.max(1000, ...d.proposals.map((p) => p.number ?? 0)) + 1

interface Store {
  db: Db
  /** Set when the app talks to a server; undefined in on-device mode. */
  remote?: Remote
  syncError?: string
  upsertContact: (c: Contact) => void
  deleteContact: (id: string) => void
  upsertDeal: (d: Deal) => void
  moveDeal: (id: string, stage: DealStage) => void
  deleteDeal: (id: string) => void
  upsertAppointment: (a: Appointment) => void
  deleteAppointment: (id: string) => void
  updateSettings: (patch: Partial<Settings>) => void
  upsertCatalogItem: (x: CatalogItem) => void
  deleteCatalogItem: (id: string) => void
  upsertProposal: (x: Proposal) => void
  deleteProposal: (id: string) => void
  /** Customer response, for the on-device demo. In synced mode the customer's page calls the server directly. */
  respondToProposalLocally?: (token: string, response: { accept: true; signerName: string; signature: string } | { accept: false }) => void
  /** On-device mode only. */
  resetSampleData?: () => void
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ remote, children }: { remote?: Remote; children: ReactNode }) {
  const [db, setDb] = useState<Db | null>(() => (remote ? null : loadLocal()))
  const [syncError, setSyncError] = useState<string>()
  const dbRef = useRef(db)
  dbRef.current = db

  // On-device mode: save every change.
  useEffect(() => {
    if (remote || !db) return
    try {
      localStorage.setItem(KEY, JSON.stringify(db))
    } catch {
      // Ignore quota or private-mode errors; data stays in memory.
    }
  }, [db, remote])

  // Server mode: load, then reload shortly after any change a teammate makes.
  const reload = useCallback(async () => {
    if (!remote) return
    try {
      setDb(await remote.load())
      setSyncError(undefined)
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : String(e))
    }
  }, [remote])

  useEffect(() => {
    if (!remote) return
    void reload()
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = remote.subscribe(() => {
      clearTimeout(timer)
      timer = setTimeout(() => void reload(), 400)
    })
    const onFocus = () => void reload()
    window.addEventListener('focus', onFocus)
    return () => {
      clearTimeout(timer)
      unsubscribe()
      window.removeEventListener('focus', onFocus)
    }
  }, [remote, reload])

  // Server writes run one at a time, in order, so a new contact is saved before the deal that points to it.
  const queue = useRef<Promise<void>>(Promise.resolve())
  const send = useCallback(
    (write: (r: Remote) => Promise<void>) => {
      if (!remote) return
      queue.current = queue.current
        .then(() => write(remote))
        .then(() => setSyncError(undefined))
        .catch((e: unknown) => {
          setSyncError(`Not saved: ${e instanceof Error ? e.message : String(e)}`)
          void reload()
        })
    },
    [remote, reload],
  )

  const apply = useCallback((f: (d: Db) => Db) => setDb((d) => (d ? f(d) : d)), [])

  const store = useMemo<Store | null>(() => {
    if (!db) return null
    return {
      db,
      remote,
      syncError,
      upsertContact: (c) => { apply((d) => ops.upsertContact(d, c)); send((r) => r.upsertContact(c)) },
      deleteContact: (id) => { apply((d) => ops.deleteContact(d, id)); send((r) => r.deleteContact(id)) },
      upsertDeal: (x) => { apply((d) => ops.upsertDeal(d, x)); send((r) => r.upsertDeal(x)) },
      moveDeal: (id, stage) => {
        const deal = dbRef.current?.deals.find((x) => x.id === id)
        if (!deal || deal.stage === stage) return
        const next = { ...deal, stage, stageChangedAt: new Date().toISOString() }
        apply((d) => ops.upsertDeal(d, next))
        send((r) => r.upsertDeal(next))
      },
      deleteDeal: (id) => { apply((d) => ops.deleteDeal(d, id)); send((r) => r.deleteDeal(id)) },
      upsertAppointment: (a) => { apply((d) => ops.upsertAppointment(d, a)); send((r) => r.upsertAppointment(a)) },
      deleteAppointment: (id) => { apply((d) => ops.deleteAppointment(d, id)); send((r) => r.deleteAppointment(id)) },
      updateSettings: (patch) => {
        const current = dbRef.current
        if (!current) return
        const next = ops.updateSettings(current, patch).settings
        apply((d) => ops.updateSettings(d, patch))
        send((r) => r.updateSettings(next))
      },
      upsertCatalogItem: (x) => { apply((d) => ops.upsertCatalogItem(d, x)); send((r) => r.upsertCatalogItem(x)) },
      deleteCatalogItem: (id) => { apply((d) => ops.deleteCatalogItem(d, id)); send((r) => r.deleteCatalogItem(id)) },
      upsertProposal: (x) => {
        const p = remote || x.number ? x : { ...x, number: dbRef.current ? nextNumber(dbRef.current) : undefined }
        apply((d) => ops.upsertProposal(d, p))
        send((r) => r.upsertProposal(p))
      },
      deleteProposal: (id) => { apply((d) => ops.deleteProposal(d, id)); send((r) => r.deleteProposal(id)) },
      respondToProposalLocally: remote ? undefined : (token, res) =>
        apply((d) => {
          const p = d.proposals.find((x) => x.publicToken === token)
          if (!p || p.status === 'accepted' || p.status === 'declined') return d
          const now = new Date().toISOString()
          const next: Proposal = res.accept
            ? { ...p, status: 'accepted', acceptedAt: now, signerName: res.signerName, signature: res.signature }
            : { ...p, status: 'declined', declinedAt: now }
          let out = ops.upsertProposal(d, next)
          const deal = d.deals.find((x) => x.id === p.dealId)
          if (res.accept && deal && deal.stage !== 'won') out = ops.upsertDeal(out, { ...deal, stage: 'won', stageChangedAt: now })
          return out
        }),
      resetSampleData: remote ? undefined : () => setDb(seedDb()),
    }
  }, [db, remote, syncError, apply, send])

  if (!store) {
    return (
      <div className="splash">
        {syncError ? <p>Couldn't load your data: {syncError}</p> : <p>Loading…</p>}
        {syncError && <button className="btn" onClick={() => void reload()}>Try again</button>}
      </div>
    )
  }
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be used inside StoreProvider')
  return s
}
