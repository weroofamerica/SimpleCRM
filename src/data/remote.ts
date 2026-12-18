import type { SupabaseClient } from '@supabase/supabase-js'
import type { Role } from './roles'
import type {
  ActivityEntry, Appointment, BinEntry, BinKind, CatalogItem, CompanyDocument, Contact, Db, Deal, DocumentCategory, Proposal, ProposalLine,
  ProposalStatus, Settings,
} from './types'
import { webAppUrl } from '../platform'

/* Row shapes as stored in Postgres (snake_case). */
interface ContactRow {
  id: string; org_id: string; kind: Contact['kind']; name: string; company: string | null; phone: string | null
  email: string | null; address: string | null; tags: string[]; lead_source: string | null; notes: string | null; created_at: string
}
interface DealRow {
  id: string; org_id: string; contact_id: string; title: string; value: number | string; stage: Deal['stage']
  lead_source: string | null; address: string | null; notes: string | null; created_at: string; stage_changed_at: string
}
interface AppointmentRow {
  id: string; org_id: string; title: string; kind: Appointment['kind']; start_at: string; duration_min: number
  contact_id: string | null; deal_id: string | null; location: string | null; notes: string | null
}
/** Recycle-bin columns on contacts, deals, appointments and proposals. */
interface Trashable { deleted_at?: string | null; trash_batch?: string | null }
interface OrgRow {
  id: string; name: string; contact_tags: string[]; lead_sources: string[]
  default_tax_rate: number | string; proposal_terms: string
  phone?: string | null; email?: string | null; website?: string | null; address?: string | null; license_number?: string | null
  time_zone?: string | null; brand_primary?: string | null; brand_accent?: string | null; logo_url?: string | null
  setup_completed_at?: string | null
}
interface CatalogRow { id: string; org_id: string; name: string; category: string; unit: string; unit_price: number | string; description: string | null }
interface ProposalRow {
  id: string; org_id: string; deal_id: string; number: number | null; title: string; status: ProposalStatus
  lines: ProposalLine[]; tax_rate: number | string; discount: number | string; terms: string | null; public_token: string
  created_at: string; sent_at: string | null; viewed_at: string | null; accepted_at: string | null; declined_at: string | null
  signer_name: string | null; signature: string | null; voided_at?: string | null; void_reason?: string | null
  attachments?: string[] | null
}
interface DocumentRow { id: string; name: string; category: DocumentCategory; storage_path: string; mime_type: string; size_bytes: number; created_at: string }

const u = <T,>(v: T | null) => v ?? undefined
const n = <T,>(v: T | undefined) => (v === undefined || v === '' ? null : v)

const fromContact = (r: ContactRow): Contact => ({
  id: r.id, kind: r.kind, name: r.name, company: u(r.company), phone: u(r.phone), email: u(r.email),
  address: u(r.address), tags: r.tags ?? [], leadSource: u(r.lead_source), notes: u(r.notes), createdAt: r.created_at,
})
const toContact = (c: Contact, org: string): ContactRow => ({
  id: c.id, org_id: org, kind: c.kind, name: c.name, company: n(c.company), phone: n(c.phone), email: n(c.email),
  address: n(c.address), tags: c.tags, lead_source: n(c.leadSource), notes: n(c.notes), created_at: c.createdAt,
})
const fromDeal = (r: DealRow): Deal => ({
  id: r.id, contactId: r.contact_id, title: r.title, value: Number(r.value), stage: r.stage, leadSource: u(r.lead_source),
  address: u(r.address), notes: u(r.notes), createdAt: r.created_at, stageChangedAt: r.stage_changed_at,
})
const toDeal = (d: Deal, org: string): DealRow => ({
  id: d.id, org_id: org, contact_id: d.contactId, title: d.title, value: d.value, stage: d.stage,
  lead_source: n(d.leadSource), address: n(d.address), notes: n(d.notes), created_at: d.createdAt, stage_changed_at: d.stageChangedAt,
})
const fromAppt = (r: AppointmentRow): Appointment => ({
  id: r.id, title: r.title, kind: r.kind, start: r.start_at, durationMin: r.duration_min, contactId: u(r.contact_id),
  dealId: u(r.deal_id), location: u(r.location), notes: u(r.notes),
})
const toAppt = (a: Appointment, org: string): AppointmentRow => ({
  id: a.id, org_id: org, title: a.title, kind: a.kind, start_at: a.start, duration_min: a.durationMin,
  contact_id: n(a.contactId), deal_id: n(a.dealId), location: n(a.location), notes: n(a.notes),
})

const fromCatalog = (r: CatalogRow): CatalogItem => ({
  id: r.id, name: r.name, category: r.category, unit: r.unit, unitPrice: Number(r.unit_price), description: u(r.description),
})
const toCatalog = (c: CatalogItem, org: string): CatalogRow => ({
  id: c.id, org_id: org, name: c.name, category: c.category, unit: c.unit, unit_price: c.unitPrice, description: n(c.description),
})
const fromProposal = (r: ProposalRow): Proposal => ({
  id: r.id, dealId: r.deal_id, number: u(r.number), title: r.title, status: r.status, lines: r.lines ?? [],
  taxRate: Number(r.tax_rate), discount: Number(r.discount), terms: u(r.terms), publicToken: r.public_token,
  createdAt: r.created_at, sentAt: u(r.sent_at), viewedAt: u(r.viewed_at), acceptedAt: u(r.accepted_at),
  declinedAt: u(r.declined_at), signerName: u(r.signer_name), signature: u(r.signature),
  voidedAt: u(r.voided_at ?? null), voidReason: u(r.void_reason ?? null), attachments: r.attachments ?? [],
})
/** Staff never write the customer's response fields; only respond_to_proposal does. */
const toProposal = (p: Proposal, org: string) => ({
  id: p.id, org_id: org, deal_id: p.dealId, title: p.title, status: p.status, lines: p.lines, tax_rate: p.taxRate,
  discount: p.discount, terms: n(p.terms), public_token: p.publicToken, created_at: p.createdAt, sent_at: n(p.sentAt),
  attachments: p.attachments,
})

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data
}

export interface Org { id: string; name: string; role: Role; userId: string; email: string }

export interface Member { userId: string; email: string; role: Role; joinedAt: string }
export interface Invite { id: string; email: string; role: Role; token: string; createdAt: string; expiresAt: string }
export interface EmailAccount { fromEmail: string; fromName: string; connectedAt: string; lastError?: string; lastErrorAt?: string }
export interface Message {
  id: string; channel: 'email' | 'sms'; kind: 'invite' | 'test' | 'message'; from: string; to: string; subject?: string; body: string
  status: 'sent' | 'failed'; error?: string; sentBy?: string; at: string
}
export interface GoogleCalendarLink {
  email: string; calendarName: string; kinds: string[]; connectedAt: string; lastSyncedAt?: string; lastError?: string; lastErrorAt?: string
}
const fromDocument = (r: DocumentRow): CompanyDocument => ({
  id: r.id, name: r.name, category: r.category, mimeType: r.mime_type, sizeBytes: Number(r.size_bytes), createdAt: r.created_at, storagePath: r.storage_path,
})
export interface InviteInfo { companyName: string; email: string; role: Role; status: 'open' | 'used' | 'expired' | 'revoked' }

interface ActivityRow {
  id: number; at: string; actor_email: string | null; source: string; table_name: string; record_id: string; action: ActivityEntry['action']
  contact_id: string | null; deal_id: string | null; label: string | null; changes: Record<string, unknown>
}
const fromActivity = (r: ActivityRow): ActivityEntry => ({
  id: String(r.id), at: r.at, who: r.source === 'customer' ? 'Customer' : r.source === 'system' ? 'SimpleCRM' : r.actor_email ?? 'Someone',
  action: r.action, table: r.table_name, recordId: r.record_id, contactId: u(r.contact_id), dealId: u(r.deal_id),
  label: u(r.label), changes: r.changes ?? {},
})

/** Splits rows into live records and recycle-bin entries (one entry per delete). */
function splitTrash<R extends Trashable, T>(rows: R[], map: (r: R) => T) {
  const live: T[] = []
  const trashed: { batch: string; at: string; item: T }[] = []
  for (const r of rows) {
    if (r.deleted_at && r.trash_batch) trashed.push({ batch: r.trash_batch, at: r.deleted_at, item: map(r) })
    else if (!r.deleted_at) live.push(map(r))
  }
  return { live, trashed }
}

/** Server-side data access for one company. All calls are scoped by org_id and protected by row-level security. */
export class Remote {
  private sb: SupabaseClient
  readonly org: Org
  constructor(sb: SupabaseClient, org: Org) {
    this.sb = sb
    this.org = org
  }

  /** The company this user belongs to (a person belongs to one company), or undefined. */
  static async myOrg(sb: SupabaseClient, userId: string, email: string): Promise<Org | undefined> {
    const rows = check(await sb.from('memberships').select('role, organizations(id, name)').eq('user_id', userId)) as unknown as
      { role: Role; organizations: { id: string; name: string } | null }[]
    const r = rows[0]
    return r?.organizations ? { id: r.organizations.id, name: r.organizations.name, role: r.role, userId, email } : undefined
  }
  static async getInvite(sb: SupabaseClient, token: string): Promise<InviteInfo | null> {
    return check(await sb.rpc('get_invite', { invite_token: token })) as InviteInfo | null
  }
  static async acceptInvite(sb: SupabaseClient, token: string): Promise<void> {
    check(await sb.rpc('accept_invite', { invite_token: token }))
  }
  /** Creates the company and gives it a starter price list. */
  static async createOrg(sb: SupabaseClient, name: string, catalog: CatalogItem[]): Promise<void> {
    const orgId = check(await sb.rpc('create_organization', { org_name: name })) as string
    const rows = catalog.map((c) => toCatalog({ ...c, id: `${orgId.slice(0, 8)}-${c.id}` }, orgId))
    check(await sb.from('catalog_items').insert(rows))
  }

  async load(): Promise<Db> {
    const id = this.org.id
    const [org, contacts, deals, appts, catalog, proposals, documents] = await Promise.all([
      this.sb.from('organizations').select('*').eq('id', id).single(),
      this.sb.from('contacts').select('*').eq('org_id', id),
      this.sb.from('deals').select('*').eq('org_id', id),
      this.sb.from('appointments').select('*').eq('org_id', id),
      this.sb.from('catalog_items').select('*').eq('org_id', id),
      this.sb.from('proposals').select('*').eq('org_id', id),
      this.sb.from('documents').select('id, name, category, storage_path, mime_type, size_bytes, created_at').eq('org_id', id).order('created_at', { ascending: false }),
    ])
    const o = check(org) as OrgRow
    const c = splitTrash(check(contacts) as (ContactRow & Trashable)[], fromContact)
    const d = splitTrash(check(deals) as (DealRow & Trashable)[], fromDeal)
    const a = splitTrash(check(appts) as (AppointmentRow & Trashable)[], fromAppt)
    const p = splitTrash(check(proposals) as (ProposalRow & Trashable)[], fromProposal)

    // Group what's in the bin by delete. The main record is the customer, else the deal, else what's left.
    const bin = new Map<string, BinEntry>()
    const entry = (batch: string, at: string) => {
      let e = bin.get(batch)
      if (!e) bin.set(batch, (e = { batch, kind: 'appointment', label: '', deletedAt: at, contacts: [], deals: [], appointments: [], proposals: [] }))
      return e
    }
    for (const x of p.trashed) entry(x.batch, x.at).proposals.push(x.item)
    for (const x of a.trashed) entry(x.batch, x.at).appointments.push(x.item)
    for (const x of d.trashed) entry(x.batch, x.at).deals.push(x.item)
    for (const x of c.trashed) entry(x.batch, x.at).contacts.push(x.item)
    for (const e of bin.values()) {
      const [kind, label]: [BinKind, string] = e.contacts[0] ? ['contact', e.contacts[0].name]
        : e.deals[0] ? ['deal', e.deals[0].title]
        : e.proposals[0] ? ['proposal', e.proposals[0].title]
        : ['appointment', e.appointments[0]?.title ?? '']
      e.kind = kind
      e.label = label
    }

    return {
      version: 1,
      settings: {
        companyName: o.name, contactTags: o.contact_tags, leadSources: o.lead_sources,
        defaultTaxRate: Number(o.default_tax_rate), proposalTerms: o.proposal_terms,
        companyPhone: u(o.phone ?? null), companyEmail: u(o.email ?? null), website: u(o.website ?? null),
        companyAddress: u(o.address ?? null), licenseNumber: u(o.license_number ?? null),
        timeZone: o.time_zone ?? 'America/New_York', brandPrimary: o.brand_primary ?? '#10284a', brandAccent: o.brand_accent ?? '#e8622c',
        logoUrl: u(o.logo_url ?? null), setupDone: !!o.setup_completed_at,
      },
      // A role that can't see documents gets an error here: it just sees none.
      documents: documents.error ? [] : (documents.data as DocumentRow[]).map(fromDocument),
      contacts: c.live,
      deals: d.live,
      appointments: a.live,
      catalog: (check(catalog) as CatalogRow[]).map(fromCatalog),
      proposals: p.live,
      bin: [...bin.values()].sort((x, y) => y.deletedAt.localeCompare(x.deletedAt)),
      activity: [],
    }
  }

  async upsertContact(c: Contact) { check(await this.sb.from('contacts').upsert(toContact(c, this.org.id))) }
  async upsertDeal(d: Deal) { check(await this.sb.from('deals').upsert(toDeal(d, this.org.id))) }
  async upsertAppointment(a: Appointment) { check(await this.sb.from('appointments').upsert(toAppt(a, this.org.id))) }
  async updateSettings(s: Settings) {
    check(await this.sb.from('organizations')
      .update({
        name: s.companyName, contact_tags: s.contactTags, lead_sources: s.leadSources,
        default_tax_rate: s.defaultTaxRate, proposal_terms: s.proposalTerms,
        phone: n(s.companyPhone), email: n(s.companyEmail), website: n(s.website), address: n(s.companyAddress),
        license_number: n(s.licenseNumber), time_zone: s.timeZone, brand_primary: s.brandPrimary.toLowerCase(),
        brand_accent: s.brandAccent.toLowerCase(), logo_url: n(s.logoUrl),
      })
      .eq('id', this.org.id))
  }
  async upsertCatalogItem(c: CatalogItem) { check(await this.sb.from('catalog_items').upsert(toCatalog(c, this.org.id))) }
  async deleteCatalogItem(id: string) { check(await this.sb.from('catalog_items').delete().eq('id', id)) }
  async upsertProposal(p: Proposal) { check(await this.sb.from('proposals').upsert(toProposal(p, this.org.id))) }

  /** Moves a record, and what belongs to it, to the recycle bin. */
  async trash(kind: BinKind, id: string) { check(await this.sb.rpc('trash_record', { kind, record_id: id })) }
  async restore(batch: string) { check(await this.sb.rpc('restore_batch', { batch })) }
  async voidProposal(id: string, reason: string) { check(await this.sb.rpc('void_proposal', { proposal_id: id, reason })) }

  /** Change log for one customer or one deal, newest first. */
  async activity(filter: { contactId?: string; dealId?: string }): Promise<ActivityEntry[]> {
    let q = this.sb.from('activity_log').select('*').eq('org_id', this.org.id).order('id', { ascending: false }).limit(200)
    if (filter.contactId) q = q.eq('contact_id', filter.contactId)
    if (filter.dealId) q = q.eq('deal_id', filter.dealId)
    return (check(await q) as ActivityRow[]).map(fromActivity)
  }

  async members(): Promise<Member[]> {
    const rows = check(await this.sb.from('memberships').select('user_id, email, role, created_at').eq('org_id', this.org.id).order('created_at')) as
      { user_id: string; email: string | null; role: Role; created_at: string }[]
    return rows.map((r) => ({ userId: r.user_id, email: r.email ?? '', role: r.role, joinedAt: r.created_at }))
  }
  async openInvites(): Promise<Invite[]> {
    const rows = check(await this.sb.from('invites').select('id, email, role, token, created_at, expires_at')
      .eq('org_id', this.org.id).is('accepted_at', null).is('revoked_at', null).order('created_at', { ascending: false })) as
      { id: string; email: string; role: Role; token: string; created_at: string; expires_at: string }[]
    return rows.map((r) => ({ id: r.id, email: r.email, role: r.role, token: r.token, createdAt: r.created_at, expiresAt: r.expires_at }))
  }
  async createInvite(email: string, role: Role): Promise<string> {
    return check(await this.sb.rpc('create_invite', { org: this.org.id, invite_email: email, invite_role: role })) as string
  }
  async emailAccount(): Promise<EmailAccount | null> {
    const r = check(await this.sb.from('email_accounts').select('*').eq('org_id', this.org.id).maybeSingle()) as
      { from_email: string; from_name: string; connected_at: string; last_error: string | null; last_error_at: string | null } | null
    return r && { fromEmail: r.from_email, fromName: r.from_name, connectedAt: r.connected_at, lastError: u(r.last_error), lastErrorAt: u(r.last_error_at) }
  }
  async connectEmail(address: string, name: string, appPassword: string) {
    check(await this.sb.rpc('connect_email', { org: this.org.id, address, display_name: name, app_password: appPassword }))
  }
  async disconnectEmail() { check(await this.sb.rpc('disconnect_email', { org: this.org.id })) }
  /** Sends through the send-email function, which also saves the message to the record. */
  async sendEmail(body: { kind: 'test' } | { kind: 'invite'; inviteId: string }): Promise<void> {
    const appUrl = webAppUrl()
    const { error } = await this.sb.functions.invoke('send-email', { body: { ...body, appUrl } })
    if (!error) return
    let msg = error.message
    const ctx = (error as { context?: Response }).context
    try { if (ctx && typeof ctx.json === 'function') msg = ((await ctx.json()) as { error?: string }).error ?? msg } catch { /* keep message */ }
    if (/Failed to send a request|not found|404/i.test(msg)) msg = 'The email sender isn\'t set up on the server yet (send-email function). See the setup steps.'
    throw new Error(msg)
  }
  async messagesTo(email: string): Promise<Message[]> {
    const rows = check(await this.sb.from('messages').select('*').eq('org_id', this.org.id).eq('to_email', email.toLowerCase())
      .order('created_at', { ascending: false }).limit(200)) as
      { id: string; channel: Message['channel']; kind: Message['kind']; from_address: string; to_address: string; subject: string | null; body: string
        status: Message['status']; error: string | null; sent_by_email: string | null; created_at: string }[]
    return rows.map((r) => ({ id: r.id, channel: r.channel, kind: r.kind, from: r.from_address, to: r.to_address, subject: u(r.subject),
      body: r.body, status: r.status, error: u(r.error), sentBy: u(r.sent_by_email), at: r.created_at }))
  }
  async inviteIdForToken(token: string): Promise<string | undefined> {
    const r = check(await this.sb.from('invites').select('id').eq('token', token).maybeSingle()) as { id: string } | null
    return r?.id
  }
  async revokeInvite(id: string) { check(await this.sb.rpc('revoke_invite', { invite_id: id })) }
  async setRole(userId: string, role: Role) { check(await this.sb.rpc('set_member_role', { org: this.org.id, member: userId, new_role: role })) }
  async removeMember(userId: string) { check(await this.sb.rpc('remove_member', { org: this.org.id, member: userId })) }

  async finishSetup() { check(await this.sb.rpc('finish_company_setup', { org: this.org.id })) }

  /** Uploads the logo to the public branding folder and returns its web address. */
  async uploadLogo(file: Blob, ext: string): Promise<string> {
    const path = `${this.org.id}/logo-${Date.now()}.${ext}`
    const up = await this.sb.storage.from('branding').upload(path, file, { contentType: file.type, upsert: true })
    if (up.error) throw new Error(up.error.message)
    return this.sb.storage.from('branding').getPublicUrl(path).data.publicUrl
  }

  /** Uploads a file to the document library. */
  async addDocument(file: File, name: string, category: DocumentCategory): Promise<CompanyDocument> {
    const id = crypto.randomUUID()
    const safe = file.name.replace(/[^\w.-]+/g, '-').slice(-80) || 'file'
    const path = `${this.org.id}/${id}-${safe}`
    const up = await this.sb.storage.from('company-files').upload(path, file, { contentType: file.type || 'application/octet-stream' })
    if (up.error) throw new Error(up.error.message)
    const row = check(await this.sb.from('documents').insert({
      id, org_id: this.org.id, name, category, storage_path: path, mime_type: file.type || 'application/octet-stream', size_bytes: file.size,
    }).select('id, name, category, storage_path, mime_type, size_bytes, created_at').single()) as DocumentRow
    return fromDocument(row)
  }
  async updateDocument(id: string, patch: { name?: string; category?: DocumentCategory }) {
    check(await this.sb.from('documents').update(patch).eq('id', id))
  }
  async deleteDocument(id: string) {
    const path = check(await this.sb.rpc('delete_document', { document_id: id })) as string
    await this.sb.storage.from('company-files').remove([path])
  }
  /** A link to open a document, good for 10 minutes. */
  async documentUrl(d: CompanyDocument): Promise<string> {
    const r = await this.sb.storage.from('company-files').createSignedUrl(d.storagePath ?? '', 600)
    if (r.error) throw new Error(r.error.message)
    return r.data.signedUrl
  }

  /** This person's private calendar subscribe link token (Apple Calendar and others). */
  async calendarFeedToken(reset = false): Promise<string> {
    return check(await this.sb.rpc(reset ? 'reset_my_calendar_feed' : 'my_calendar_feed')) as string
  }
  async googleCalendar(): Promise<GoogleCalendarLink | null> {
    const r = check(await this.sb.from('google_calendar_links').select('*').eq('org_id', this.org.id).maybeSingle()) as
      { google_email: string; calendar_name: string; sync_kinds: string[]; connected_at: string; last_synced_at: string | null
        last_error: string | null; last_error_at: string | null } | null
    return r && { email: r.google_email, calendarName: r.calendar_name, kinds: r.sync_kinds, connectedAt: r.connected_at,
      lastSyncedAt: u(r.last_synced_at), lastError: u(r.last_error), lastErrorAt: u(r.last_error_at) }
  }
  /** Calls the calendar edge function (Google sign-in, disconnect, copy everything again). */
  async calendarAction<T>(action: 'google/start' | 'google/disconnect' | 'google/resync'): Promise<T> {
    const { data, error } = await this.sb.functions.invoke(`calendar/${action}`, { body: {} })
    if (!error) return data as T
    let msg = error.message
    const ctx = (error as { context?: Response }).context
    try { if (ctx && typeof ctx.json === 'function') msg = ((await ctx.json()) as { error?: string }).error ?? msg } catch { /* keep message */ }
    if (/Failed to send a request|not found|404/i.test(msg)) msg = 'The calendar connection isn\'t set up on the server yet (calendar function). See docs/CALENDARS.md.'
    throw new Error(msg)
  }
  async setCalendarKinds(kinds: string[]) { check(await this.sb.rpc('set_calendar_sync_kinds', { org: this.org.id, kinds })) }

  /** Calls onChange whenever a teammate changes this company's data. Returns an unsubscribe function. */
  subscribe(onChange: () => void): () => void {
    const filter = `org_id=eq.${this.org.id}`
    const ch = this.sb
      .channel(`org-${this.org.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts', filter }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deals', filter }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'catalog_items', filter }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'proposals', filter }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'documents', filter }, onChange)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'organizations', filter: `id=eq.${this.org.id}` }, onChange)
      .subscribe()
    return () => { void this.sb.removeChannel(ch) }
  }
}

/** What a customer sees through their proposal link (no sign-in). */
export interface PublicProposal {
  number: number | null; title: string; status: ProposalStatus; lines: ProposalLine[]; taxRate: number; discount: number
  terms: string | null; sentAt: string | null; acceptedAt: string | null; declinedAt: string | null
  signerName: string | null; signature: string | null; companyName: string; customerName: string; jobAddress: string | null
  voided?: boolean
  company?: PublicCompany
  attachments?: PublicAttachment[]
}
export interface PublicCompany {
  phone?: string | null; email?: string | null; website?: string | null; address?: string | null; licenseNumber?: string | null
  logoUrl?: string | null; brandPrimary?: string; brandAccent?: string
}
export interface PublicAttachment { id: string; name: string; mimeType: string; sizeBytes: number; url?: string }

/** Where a customer opens a document attached to their proposal (files edge function). */
export const publicAttachmentUrl = (token: string, documentId: string) =>
  `${(import.meta.env.VITE_SUPABASE_URL as string).replace(/\/*$/, '')}/functions/v1/files/proposal/${token}/${documentId}`
/** Subscribe link for calendar apps (calendar edge function). */
export const calendarFeedUrl = (token: string) =>
  `${(import.meta.env.VITE_SUPABASE_URL as string).replace(/\/*$/, '')}/functions/v1/calendar/feed/${token}.ics`
export const calendarEventUrl = (token: string, appointmentId: string) =>
  `${(import.meta.env.VITE_SUPABASE_URL as string).replace(/\/*$/, '')}/functions/v1/calendar/event/${token}/${appointmentId}.ics`

export async function getPublicProposal(sb: SupabaseClient, token: string): Promise<PublicProposal | null> {
  const p = check(await sb.rpc('get_public_proposal', { token })) as PublicProposal | null
  return p && { ...p, taxRate: Number(p.taxRate), discount: Number(p.discount) }
}

export async function respondToProposal(
  sb: SupabaseClient, token: string, res: { accept: true; signerName: string; signature: string } | { accept: false },
): Promise<void> {
  check(await sb.rpc('respond_to_proposal', res.accept
    ? { token, accept: true, signer: res.signerName, sig: res.signature }
    : { token, accept: false }))
}
