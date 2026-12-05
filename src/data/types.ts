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

export interface Settings {
  companyName: string
  contactTags: string[]
  leadSources: string[]
}

export interface Db {
  version: 1
  contacts: Contact[]
  deals: Deal[]
  appointments: Appointment[]
  settings: Settings
}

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
