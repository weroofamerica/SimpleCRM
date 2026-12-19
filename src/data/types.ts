export type ContactKind = 'person' | 'business'

export interface Contact {
  id: string
  kind: ContactKind
  name: string
  company?: string
  phone?: string
  email?: string
  address?: string
  tags: string[]
  leadSource?: string
  notes?: string
  createdAt: string
}

export type DealStage =
  | 'new'
  | 'inspection'
  | 'proposal_draft'
  | 'proposal_sent'
  | 'won'
  | 'lost'

export interface Deal {
  id: string
  contactId: string
  title: string
  value: number
  stage: DealStage
  leadSource?: string
  address?: string
  notes?: string
  createdAt: string
  stageChangedAt: string
}

export type AppointmentKind = 'inspection' | 'estimate' | 'job' | 'follow_up' | 'other'

export interface Appointment {
  id: string
  title: string
  kind: AppointmentKind
  start: string // ISO date-time
  durationMin: number
  contactId?: string
  dealId?: string
  location?: string
  notes?: string
}

export interface CatalogItem {
  id: string
  name: string
  category: string
  unit: string // e.g. "sq", "ln ft", "each", "job"
  unitPrice: number
  description?: string
}

export interface ProposalLine {
  id: string
  description: string
  qty: number
  unit: string
  unitPrice: number
}

export type ProposalStatus = 'draft' | 'sent' | 'viewed' | 'accepted' | 'declined'

export interface Proposal {
  id: string
  dealId: string
  /** Assigned by the server in synced mode; may be missing until the first save comes back. */
  number?: number
  title: string
  status: ProposalStatus
  lines: ProposalLine[]
  taxRate: number // percent, applied to the subtotal after discount
  discount: number // dollars off the subtotal
  terms?: string
  /** Secret part of the customer's link. Anyone with the link can view and sign. */
  publicToken: string
  createdAt: string
  sentAt?: string
  viewedAt?: string
  acceptedAt?: string
  declinedAt?: string
  signerName?: string
  signature?: string // PNG data URL
  /** Signed proposals can't be deleted, only voided (owner or admin, with a reason). */
  voidedAt?: string
  voidReason?: string
  /** Company documents the customer gets with this proposal (color charts, product sheets...). */
  attachments: string[]
}

export interface Settings {
  companyName: string
  contactTags: string[]
  leadSources: string[]
  defaultTaxRate: number
  proposalTerms: string
  /** Company profile, shown on proposals */
  companyPhone?: string
  companyEmail?: string
  website?: string
  companyAddress?: string
  licenseNumber?: string
  timeZone: string
  /** Brand colors (#rrggbb); the app recolors itself with them. */
  brandPrimary: string
  brandAccent: string
  logoUrl?: string
  /** The guided setup was finished (or skipped). */
  setupDone: boolean
}

export type DocumentCategory = 'contract' | 'work_order' | 'product_info' | 'color_chart' | 'warranty' | 'photo' | 'other'

export const DOCUMENT_CATEGORIES: { id: DocumentCategory; label: string }[] = [
  { id: 'contract', label: 'Contracts' },
  { id: 'work_order', label: 'Work orders' },
  { id: 'product_info', label: 'Product info' },
  { id: 'color_chart', label: 'Color charts' },
  { id: 'warranty', label: 'Warranties' },
  { id: 'photo', label: 'Photos and media' },
  { id: 'other', label: 'Other' },
]
export const categoryLabel = (c: DocumentCategory) => DOCUMENT_CATEGORIES.find((x) => x.id === c)?.label ?? c

/** A file in the company's document library. */
export interface CompanyDocument {
  id: string
  name: string
  category: DocumentCategory
  mimeType: string
  sizeBytes: number
  createdAt: string
  /** Where the file is stored on the server (online only). */
  storagePath?: string
}

export type BinKind = 'contact' | 'deal' | 'appointment' | 'proposal'

/** One delete: the record and everything that went to the recycle bin with it. */
export interface BinEntry {
  batch: string
  kind: BinKind
  label: string
  deletedAt: string
  contacts: Contact[]
  deals: Deal[]
  appointments: Appointment[]
  proposals: Proposal[]
}

export type ActivityAction = 'added' | 'changed' | 'deleted' | 'restored' | 'voided' | 'purged' | 'removed'

/** One line of the change log, shown as Activity. */
export interface ActivityEntry {
  id: string
  at: string
  who: string
  action: ActivityAction
  table: string
  recordId: string
  contactId?: string
  dealId?: string
  label?: string
  /** added: new values; changed: { field: [old, new] }; deleted: old values */
  changes: Record<string, unknown>
}

export interface Db {
  version: 1
  contacts: Contact[]
  deals: Deal[]
  appointments: Appointment[]
  catalog: CatalogItem[]
  proposals: Proposal[]
  documents: CompanyDocument[]
  settings: Settings
  /** Recycle bin: only loaded for owners and admins. */
  bin: BinEntry[]
  /** Change log kept on the device in preview mode. Online, Activity is read from the server. */
  activity: ActivityEntry[]
}

export const PROPOSAL_STATUSES: { id: ProposalStatus; label: string }[] = [
  { id: 'draft', label: 'Draft' },
  { id: 'sent', label: 'Sent' },
  { id: 'viewed', label: 'Viewed' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'declined', label: 'Declined' },
]
export const proposalStatusLabel = (s: ProposalStatus) => PROPOSAL_STATUSES.find((x) => x.id === s)?.label ?? s

export function proposalTotals(p: Pick<Proposal, 'lines' | 'taxRate' | 'discount'>) {
  const round = (n: number) => Math.round(n * 100) / 100
  const subtotal = round(p.lines.reduce((n, l) => n + l.qty * l.unitPrice, 0))
  const discount = round(Math.min(Math.max(p.discount, 0), subtotal))
  const tax = round(((subtotal - discount) * Math.max(p.taxRate, 0)) / 100)
  return { subtotal, discount, tax, total: round(subtotal - discount + tax) }
}

export const proposalLabel = (p: Pick<Proposal, 'number' | 'title'>) => (p.number ? `#${p.number} ${p.title}` : p.title)

export const STAGES: { id: DealStage; label: string; open: boolean }[] = [
  { id: 'new', label: 'New lead', open: true },
  { id: 'inspection', label: 'Inspection', open: true },
  { id: 'proposal_draft', label: 'Proposal draft', open: true },
  { id: 'proposal_sent', label: 'Proposal sent', open: true },
  { id: 'won', label: 'Won', open: false },
  { id: 'lost', label: 'Lost', open: false },
]

export const APPOINTMENT_KINDS: { id: AppointmentKind; label: string }[] = [
  { id: 'inspection', label: 'Roof inspection' },
  { id: 'estimate', label: 'Estimate' },
  { id: 'job', label: 'Job' },
  { id: 'follow_up', label: 'Follow-up' },
  { id: 'other', label: 'Other' },
]

export const stageLabel = (s: DealStage) => STAGES.find((x) => x.id === s)?.label ?? s
export const kindLabel = (k: AppointmentKind) =>
  APPOINTMENT_KINDS.find((x) => x.id === k)?.label ?? k
