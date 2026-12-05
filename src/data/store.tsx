import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { seedDb } from './seed'
import type { Appointment, Contact, Db, Deal, DealStage, Settings } from './types'

const KEY = 'simplecrm.db.v1'

function load(): Db {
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
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).slice(0, 12)

interface Store {
  db: Db
  upsertContact: (c: Contact) => void
  deleteContact: (id: string) => void
  upsertDeal: (d: Deal) => void
  moveDeal: (id: string, stage: DealStage) => void
  deleteDeal: (id: string) => void
  upsertAppointment: (a: Appointment) => void
  deleteAppointment: (id: string) => void
  updateSettings: (patch: Partial<Settings>) => void
  resetSampleData: () => void
}

const Ctx = createContext<Store | null>(null)

const upsert = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list]

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<Db>(load)

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db))
    } catch {
      // Ignore quota or private-mode errors; data stays in memory.
    }
  }, [db])

  const upsertContact = useCallback((c: Contact) => setDb((d) => ({ ...d, contacts: upsert(d.contacts, c) })), [])
  const deleteContact = useCallback(
    (id: string) =>
      setDb((d) => {
        const dealIds = new Set(d.deals.filter((x) => x.contactId === id).map((x) => x.id))
        return {
          ...d,
          contacts: d.contacts.filter((x) => x.id !== id),
          deals: d.deals.filter((x) => x.contactId !== id),
          appointments: d.appointments
            .filter((a) => !a.dealId || !dealIds.has(a.dealId))
            .map((a) => (a.contactId === id ? { ...a, contactId: undefined } : a)),
        }
      }),
    [],
  )
  const upsertDeal = useCallback((x: Deal) => setDb((d) => ({ ...d, deals: upsert(d.deals, x) })), [])
  const moveDeal = useCallback(
    (id: string, stage: DealStage) =>
      setDb((d) => ({
        ...d,
        deals: d.deals.map((x) =>
          x.id === id && x.stage !== stage ? { ...x, stage, stageChangedAt: new Date().toISOString() } : x,
        ),
      })),
    [],
  )
  const deleteDeal = useCallback(
    (id: string) =>
      setDb((d) => ({
        ...d,
        deals: d.deals.filter((x) => x.id !== id),
        appointments: d.appointments.map((a) => (a.dealId === id ? { ...a, dealId: undefined } : a)),
      })),
    [],
  )
  const upsertAppointment = useCallback(
    (a: Appointment) => setDb((d) => ({ ...d, appointments: upsert(d.appointments, a) })),
    [],
  )
  const deleteAppointment = useCallback(
    (id: string) => setDb((d) => ({ ...d, appointments: d.appointments.filter((x) => x.id !== id) })),
    [],
  )
  const updateSettings = useCallback(
    (patch: Partial<Settings>) => setDb((d) => ({ ...d, settings: { ...d.settings, ...patch } })),
    [],
  )
  const resetSampleData = useCallback(() => setDb(seedDb()), [])

  const value = useMemo(
    () => ({ db, upsertContact, deleteContact, upsertDeal, moveDeal, deleteDeal, upsertAppointment, deleteAppointment, updateSettings, resetSampleData }),
    [db, upsertContact, deleteContact, upsertDeal, moveDeal, deleteDeal, upsertAppointment, deleteAppointment, updateSettings, resetSampleData],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be used inside StoreProvider')
  return s
}
