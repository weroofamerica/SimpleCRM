import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Remote } from './remote'
import { can as roleCan, type Permission, type Role } from './roles'
import { DEFAULT_BRAND, DEFAULT_TERMS, defaultCatalog, seedDb } from './seed'
import type {
  ActivityEntry, Appointment, BinEntry, BinKind, CatalogItem, CompanyDocument, Contact, Db, Deal, DealStage, DocumentCategory, Proposal, Settings,
} from './types'
import { deleteLocalFile, getLocalFile, MAX_DOCUMENT_BYTES, MAX_LOGO_BYTES, putLocalFile, shrinkImage } from './files'

const KEY = 'simplecrm.db.v1'
const ROLE_KEY = 'simplecrm.previewRole'

/** Fills in fields added after a device first saved its data. */
function withDefaults(db: Db): Db {
  return {
    ...db,
    catalog: db.catalog ?? defaultCatalog(),
    proposals: (db.proposals ?? []).map((p) => ({ ...p, attachments: p.attachments ?? [] })),
    documents: db.documents ?? [],
    bin: db.bin ?? [],
    activity: db.activity ?? [],
    settings: {
      ...db.settings, defaultTaxRate: db.settings.defaultTaxRate ?? 0, proposalTerms: db.settings.proposalTerms ?? DEFAULT_TERMS,
      timeZone: db.settings.timeZone ?? 'America/New_York', brandPrimary: db.settings.brandPrimary ?? DEFAULT_BRAND.primary,
      brandAccent: db.settings.brandAccent ?? DEFAULT_BRAND.accent, setupDone: db.settings.setupDone ?? true,
    },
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
  upsertDeal: (d: Db, x: Deal): Db => ({ ...d, deals: upsert(d.deals, x) }),
  upsertAppointment: (d: Db, a: Appointment): Db => ({ ...d, appointments: upsert(d.appointments, a) }),
  updateSettings: (d: Db, patch: Partial<Settings>): Db => ({ ...d, settings: { ...d.settings, ...patch } }),
  upsertCatalogItem: (d: Db, x: CatalogItem): Db => ({ ...d, catalog: upsert(d.catalog, x) }),
  deleteCatalogItem: (d: Db, id: string): Db => ({ ...d, catalog: d.catalog.filter((x) => x.id !== id) }),
  upsertProposal: (d: Db, x: Proposal): Db => ({ ...d, proposals: upsert(d.proposals, x) }),

  /** Moves a record and what belongs to it into the recycle bin (same rules as trash_record on the server).
   *  Appointments stay on the calendar when their customer or deal is deleted. */
  trash: (d: Db, kind: BinKind, id: string, batch: string): Db => {
    const dealIds = new Set(
      kind === 'contact' ? d.deals.filter((x) => x.contactId === id).map((x) => x.id) : kind === 'deal' ? [id] : [],
    )
    const e: BinEntry = {
      batch, kind, label: '', deletedAt: new Date().toISOString(),
      contacts: kind === 'contact' ? d.contacts.filter((x) => x.id === id) : [],
      deals: d.deals.filter((x) => dealIds.has(x.id)),
      appointments: kind === 'appointment' ? d.appointments.filter((x) => x.id === id) : [],
      proposals: d.proposals.filter((x) => dealIds.has(x.dealId) || (kind === 'proposal' && x.id === id)),
    }
    e.label = e.contacts[0]?.name ?? (kind === 'deal' ? e.deals[0]?.title : kind === 'proposal' ? e.proposals[0]?.title : e.appointments[0]?.title) ?? ''
    const gone = (list: { id: string }[]) => new Set(list.map((x) => x.id))
    const [c, dl, a, p] = [gone(e.contacts), gone(e.deals), gone(e.appointments), gone(e.proposals)]
    return {
      ...d,
      contacts: d.contacts.filter((x) => !c.has(x.id)),
      deals: d.deals.filter((x) => !dl.has(x.id)),
      appointments: d.appointments.filter((x) => !a.has(x.id)),
      proposals: d.proposals.filter((x) => !p.has(x.id)),
      bin: [e, ...d.bin],
    }
  },
  restore: (d: Db, batch: string): Db => {
    const e = d.bin.find((x) => x.batch === batch)
    if (!e) return d
    return {
      ...d,
      contacts: [...e.contacts, ...d.contacts],
      deals: [...e.deals, ...d.deals],
      appointments: [...e.appointments, ...d.appointments],
      proposals: [...e.proposals, ...d.proposals],
      bin: d.bin.filter((x) => x.batch !== batch),
    }
  },
}

/** Why a record can't go to the recycle bin, if it can't. Signed proposals are kept for good. */
export function trashBlocker(d: Db, kind: BinKind, id: string): string | undefined {
  const signed = (dealIds: string[]) => d.proposals.some((p) => dealIds.includes(p.dealId) && p.status === 'accepted')
  if (kind === 'proposal' && d.proposals.find((p) => p.id === id)?.status === 'accepted') return 'Signed proposals can’t be deleted. Void it instead.'
  if (kind === 'deal' && signed([id])) return 'This deal has a signed proposal, so it’s kept for your records. Mark it Lost instead.'
  if (kind === 'contact' && signed(d.deals.filter((x) => x.contactId === id).map((x) => x.id))) {
    return 'This customer has a signed proposal, so they’re kept for your records.'
  }
  return undefined
}

/* On-device change log, the same shape the server keeps. */
const NOISE = new Set(['signature'])
function diff(before: object, after: object): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (NOISE.has(k)) continue
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = [a[k] ?? null, b[k] ?? null]
  }
  return out
}
function logLocal(d: Db, e: Omit<ActivityEntry, 'id' | 'at' | 'who'>): Db {
  if (e.action === 'changed' && Object.keys(e.changes).length === 0) return d
  const entry: ActivityEntry = { id: newId(), at: new Date().toISOString(), who: 'You', ...e }
  return { ...d, activity: [entry, ...d.activity].slice(0, 2000) }
}
const links = (d: Db, table: string, r: { id: string; contactId?: string; dealId?: string }) => {
  if (table === 'contacts') return { contactId: r.id }
  if (table === 'deals') return { contactId: r.contactId, dealId: r.id }
  if (table === 'proposals') return { dealId: r.dealId, contactId: d.deals.find((x) => x.id === r.dealId)?.contactId }
  return { contactId: r.contactId, dealId: r.dealId }
}
const labelOf = (r: object) => {
  const x = r as { name?: string; title?: string }
  return x.name ?? x.title
}
/** Logs an add or change of one record by comparing with what was there before. */
function logUpsert<T extends { id: string; contactId?: string; dealId?: string }>(before: Db, after: Db, table: string, list: T[], r: T): Db {
  const old = list.find((x) => x.id === r.id)
  return logLocal(after, {
    action: old ? 'changed' : 'added', table, recordId: r.id, label: labelOf(r), ...links(before, table, r),
    changes: old ? diff(old, r) : { ...r, signature: undefined },
  })
}
function logBin(before: Db, after: Db, e: BinEntry, action: 'deleted' | 'restored'): Db {
  let out = after
  const rows: [string, { id: string; contactId?: string; dealId?: string }[]][] =
    [['contacts', e.contacts], ['deals', e.deals], ['appointments', e.appointments], ['proposals', e.proposals]]
  for (const [table, list] of rows) {
    for (const r of list) out = logLocal(out, { action, table, recordId: r.id, label: labelOf(r), ...links(before, table, r), changes: {} })
  }
  return out
}

/** On-device numbering; the server numbers proposals itself in synced mode. */
const nextNumber = (d: Db) => Math.max(1000, ...d.proposals.map((p) => p.number ?? 0)) + 1

interface Store {
  db: Db
  /** Set when the app talks to a server; undefined in on-device mode. */
  remote?: Remote
  syncError?: string
  /** The signed-in person's role. In preview mode it can be switched to see the app as any role. */
  role: Role
  can: (perm: Permission) => boolean
  /** Preview mode only: see the app as another role. */
  setPreviewRole?: (r: Role) => void
  upsertContact: (c: Contact) => void
  upsertDeal: (d: Deal) => void
  moveDeal: (id: string, stage: DealStage) => void
  upsertAppointment: (a: Appointment) => void
  updateSettings: (patch: Partial<Settings>) => void
  upsertCatalogItem: (x: CatalogItem) => void
  deleteCatalogItem: (id: string) => void
  upsertProposal: (x: Proposal) => void
  /** Moves a record (and what belongs to it) to the recycle bin. Returns why not, if it can't. */
  trash: (kind: BinKind, id: string) => string | undefined
  restore: (batch: string) => void
  voidProposal: (id: string, reason: string) => void
  /** Change log for a customer or a deal, newest first. */
  loadActivity: (filter: { contactId?: string; dealId?: string }) => Promise<ActivityEntry[]>
  /** Customer response, for the on-device demo. In synced mode the customer's page calls the server directly. */
  respondToProposalLocally?: (token: string, response: { accept: true; signerName: string; signature: string } | { accept: false }) => void
  /** On-device mode only. */
  resetSampleData?: () => void
  /** Company document library. These wait for the upload, so they return a promise and throw a readable message. */
  addDocument: (file: File, name: string, category: DocumentCategory) => Promise<CompanyDocument>
  updateDocument: (id: string, patch: { name?: string; category?: DocumentCategory }) => void
  /** Returns why not, if the document can't be deleted. */
  deleteDocument: (id: string) => Promise<string | undefined>
  /** A link that opens the file (good for a few minutes when synced). */
  documentUrl: (d: CompanyDocument) => Promise<string>
  uploadLogo: (file: File) => Promise<void>
  finishSetup: () => Promise<void>
}

/** Same rule as delete_document on the server. */
export function documentBlocker(d: Db, id: string): string | undefined {
  const signed = d.proposals.find((p) => p.status === 'accepted' && p.attachments.includes(id))
  return signed ? `Signed proposal #${signed.number ?? ''} includes this document, so it's kept with the signed copy.` : undefined
}

const Ctx = createContext<Store | null>(null)

const ROLE_IDS: Role[] = ['owner', 'admin', 'office_manager', 'sales_manager', 'salesperson', 'production_manager', 'crew_lead', 'crew_member', 'bookkeeper', 'subcontractor']
function loadPreviewRole(): Role {
  try {
    const r = localStorage.getItem(ROLE_KEY) as Role | null
    if (r && ROLE_IDS.includes(r)) return r
  } catch {
    // ignore
  }
  return 'owner'
}

export function StoreProvider({ remote, children }: { remote?: Remote; children: ReactNode }) {
  const [db, setDb] = useState<Db | null>(() => (remote ? null : loadLocal()))
  const [syncError, setSyncError] = useState<string>()
  const [previewRole, setPreviewRoleState] = useState<Role>(loadPreviewRole)
  const role: Role = remote ? remote.org.role : previewRole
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
    (write: (r: Remote) => Promise<void>, thenReload = false) => {
      if (!remote) return
      queue.current = queue.current
        .then(() => write(remote))
        .then(() => {
          setSyncError(undefined)
          if (thenReload) void reload()
        })
        .catch((e: unknown) => {
          setSyncError(`Not saved: ${e instanceof Error ? e.message : String(e)}`)
          void reload()
        })
    },
    [remote, reload],
  )

  const apply = useCallback((f: (d: Db) => Db) => setDb((d) => (d ? f(d) : d)), [])
  /** Applies a change; in preview mode also writes it to the on-device change log. */
  const change = useCallback(
    (f: (d: Db) => Db, log: (before: Db, after: Db) => Db) => apply((d) => (remote ? f(d) : log(d, f(d)))),
    [apply, remote],
  )

  const store = useMemo<Store | null>(() => {
    if (!db) return null
    const upsertDeal = (x: Deal) => {
      change((d) => ops.upsertDeal(d, x), (b, a) => logUpsert(b, a, 'deals', b.deals, x))
      send((r) => r.upsertDeal(x))
    }
    return {
      db,
      remote,
      syncError,
      role,
      can: (perm) => roleCan(role, perm),
      setPreviewRole: remote ? undefined : (r) => {
        setPreviewRoleState(r)
        try { localStorage.setItem(ROLE_KEY, r) } catch { /* ignore */ }
      },
      upsertContact: (c) => {
        change((d) => ops.upsertContact(d, c), (b, a) => logUpsert(b, a, 'contacts', b.contacts, c))
        send((r) => r.upsertContact(c))
      },
      upsertDeal,
      moveDeal: (id, stage) => {
        const deal = dbRef.current?.deals.find((x) => x.id === id)
        if (!deal || deal.stage === stage) return
        upsertDeal({ ...deal, stage, stageChangedAt: new Date().toISOString() })
      },
      upsertAppointment: (x) => {
        change((d) => ops.upsertAppointment(d, x), (b, a) => logUpsert(b, a, 'appointments', b.appointments, x))
        send((r) => r.upsertAppointment(x))
      },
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
        change((d) => ops.upsertProposal(d, p), (b, a) => logUpsert(b, a, 'proposals', b.proposals, p))
        send((r) => r.upsertProposal(p))
      },
      trash: (kind, id) => {
        const current = dbRef.current
        if (!current) return 'Not loaded yet'
        const blocked = trashBlocker(current, kind, id)
        if (blocked) return blocked
        const batch = newId()
        change((d) => ops.trash(d, kind, id, batch), (b, a) => logBin(b, a, a.bin[0], 'deleted'))
        // The server picks its own batch id, so reload to show the bin as the server has it.
        send((r) => r.trash(kind, id), true)
        return undefined
      },
      restore: (batch) => {
        const e = dbRef.current?.bin.find((x) => x.batch === batch)
        if (!e) return
        change((d) => ops.restore(d, batch), (b, a) => logBin(b, a, e, 'restored'))
        send((r) => r.restore(batch), true)
      },
      voidProposal: (id, reason) => {
        const p = dbRef.current?.proposals.find((x) => x.id === id)
        if (!p) return
        const next = { ...p, voidedAt: new Date().toISOString(), voidReason: reason }
        change((d) => ops.upsertProposal(d, next), (b, a) =>
          logLocal(a, { action: 'voided', table: 'proposals', recordId: id, label: p.title, ...links(b, 'proposals', p), changes: { void_reason: [null, reason] } }))
        send((r) => r.voidProposal(id, reason), true)
      },
      loadActivity: async (filter) => {
        if (remote) return remote.activity(filter)
        const all = dbRef.current?.activity ?? []
        return all.filter((e) => (filter.contactId ? e.contactId === filter.contactId : true) && (filter.dealId ? e.dealId === filter.dealId : true))
      },
      respondToProposalLocally: remote ? undefined : (token, res) =>
        apply((d) => {
          const p = d.proposals.find((x) => x.publicToken === token)
          if (!p || p.status === 'accepted' || p.status === 'declined' || p.voidedAt) return d
          const now = new Date().toISOString()
          const next: Proposal = res.accept
            ? { ...p, status: 'accepted', acceptedAt: now, signerName: res.signerName, signature: res.signature }
            : { ...p, status: 'declined', declinedAt: now }
          let out = logLocal(ops.upsertProposal(d, next), {
            action: 'changed', table: 'proposals', recordId: p.id, label: p.title, ...links(d, 'proposals', p),
            changes: { status: [p.status, next.status], ...(res.accept ? { signature: [null, 'signed'], signer_name: [null, res.signerName] } : {}) },
          })
          out = { ...out, activity: out.activity.map((e, i) => (i === 0 ? { ...e, who: 'Customer' } : e)) }
          const deal = d.deals.find((x) => x.id === p.dealId)
          if (res.accept && deal && deal.stage !== 'won') {
            const won = { ...deal, stage: 'won' as const, stageChangedAt: now }
            out = logUpsert(out, ops.upsertDeal(out, won), 'deals', out.deals, won)
            out = { ...out, activity: out.activity.map((e, i) => (i === 0 ? { ...e, who: 'Customer' } : e)) }
          }
          return out
        }),
      resetSampleData: remote ? undefined : () => setDb(seedDb()),

      addDocument: async (file, name, category) => {
        if (file.size > MAX_DOCUMENT_BYTES) throw new Error('That file is over 25 MB. Try a smaller copy (for example, save the PDF at a lower quality).')
        let doc: CompanyDocument
        if (remote) {
          doc = await remote.addDocument(file, name, category)
        } else {
          doc = { id: newId(), name, category, mimeType: file.type || 'application/octet-stream', sizeBytes: file.size, createdAt: new Date().toISOString() }
          await putLocalFile(doc.id, file)
        }
        apply((d) => ({ ...d, documents: [doc, ...d.documents.filter((x) => x.id !== doc.id)] }))
        return doc
      },
      updateDocument: (id, patch) => {
        apply((d) => ({ ...d, documents: d.documents.map((x) => (x.id === id ? { ...x, ...patch } : x)) }))
        send((r) => r.updateDocument(id, patch))
      },
      deleteDocument: async (id) => {
        const current = dbRef.current
        if (!current) return 'Not loaded yet'
        const blocked = documentBlocker(current, id)
        if (blocked) return blocked
        try {
          if (remote) await remote.deleteDocument(id)
          else await deleteLocalFile(id).catch(() => undefined)
        } catch (e) {
          return e instanceof Error ? e.message : String(e)
        }
        apply((d) => ({
          ...d,
          documents: d.documents.filter((x) => x.id !== id),
          proposals: d.proposals.map((p) => (p.status !== 'accepted' && p.attachments.includes(id) ? { ...p, attachments: p.attachments.filter((a) => a !== id) } : p)),
        }))
        return undefined
      },
      documentUrl: async (doc) => {
        if (remote) return remote.documentUrl(doc)
        const blob = await getLocalFile(doc.id)
        if (!blob) throw new Error('This file is no longer on this device.')
        return URL.createObjectURL(blob)
      },
      uploadLogo: async (file) => {
        if (!file.type.startsWith('image/')) throw new Error('Pick a picture file (PNG, JPG, SVG or WebP).')
        if (file.size > MAX_LOGO_BYTES) throw new Error('That picture is over 5 MB. Try a smaller copy.')
        let url: string
        if (remote) {
          const ext = (file.name.split('.').pop() ?? 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
          url = await remote.uploadLogo(file, ext)
        } else {
          url = await shrinkImage(file)
        }
        const next = ops.updateSettings(dbRef.current ?? db, { logoUrl: url }).settings
        apply((d) => ops.updateSettings(d, { logoUrl: url }))
        if (remote) await remote.updateSettings(next)
      },
      finishSetup: async () => {
        if (remote) await remote.finishSetup()
        apply((d) => ops.updateSettings(d, { setupDone: true }))
      },
    }
  }, [db, remote, syncError, role, apply, change, send])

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

/** For parts drawn both inside and outside the signed-in app. */
export const useOptionalStore = (): Store | null => useContext(Ctx)

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore must be used inside StoreProvider')
  return s
}
