import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Remote } from './remote'
import { seedDb } from './seed'
import type { Appointment, Contact, Db, Deal, DealStage, Settings } from './types'

const KEY = 'simplecrm.db.v1'

function loadLocal(): Db {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const db = JSON.parse(raw) as Db
      if (db.version === 1) return db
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
    appointments: d.appointments.map((a) => (a.dealId === id ? { ...a, dealId: undefined } : a)),
  }),
  upsertAppointment: (d: Db, a: Appointment): Db => ({ ...d, appointments: upsert(d.appointments, a) }),
  deleteAppointment: (d: Db, id: string): Db => ({ ...d, appointments: d.appointments.filter((x) => x.id !== id) }),
  updateSettings: (d: Db, patch: Partial<Settings>): Db => ({ ...d, settings: { ...d.settings, ...patch } }),
}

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
