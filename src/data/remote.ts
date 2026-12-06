import type { SupabaseClient } from '@supabase/supabase-js'
import type { Appointment, Contact, Db, Deal, Settings } from './types'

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
interface OrgRow { id: string; name: string; join_code: string; contact_tags: string[]; lead_sources: string[] }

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

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data
}

export interface Org { id: string; name: string; joinCode: string }

/** Server-side data access for one company. All calls are scoped by org_id and protected by row-level security. */
export class Remote {
  private sb: SupabaseClient
  readonly org: Org
  constructor(sb: SupabaseClient, org: Org) {
    this.sb = sb
    this.org = org
  }

  static async myOrgs(sb: SupabaseClient): Promise<Org[]> {
    const rows = check(await sb.from('organizations').select('id, name, join_code').order('created_at'))
    return (rows as Pick<OrgRow, 'id' | 'name' | 'join_code'>[]).map((r) => ({ id: r.id, name: r.name, joinCode: r.join_code }))
  }
  static async createOrg(sb: SupabaseClient, name: string): Promise<void> {
    check(await sb.rpc('create_organization', { org_name: name }))
  }
  static async joinOrg(sb: SupabaseClient, code: string): Promise<void> {
    check(await sb.rpc('join_organization', { code }))
  }

  async load(): Promise<Db> {
    const id = this.org.id
    const [org, contacts, deals, appts] = await Promise.all([
      this.sb.from('organizations').select('*').eq('id', id).single(),
      this.sb.from('contacts').select('*').eq('org_id', id),
      this.sb.from('deals').select('*').eq('org_id', id),
      this.sb.from('appointments').select('*').eq('org_id', id),
    ])
    const o = check(org) as OrgRow
    return {
      version: 1,
      settings: { companyName: o.name, contactTags: o.contact_tags, leadSources: o.lead_sources },
      contacts: (check(contacts) as ContactRow[]).map(fromContact),
      deals: (check(deals) as DealRow[]).map(fromDeal),
      appointments: (check(appts) as AppointmentRow[]).map(fromAppt),
    }
  }

  async upsertContact(c: Contact) { check(await this.sb.from('contacts').upsert(toContact(c, this.org.id))) }
  async deleteContact(id: string) { check(await this.sb.from('contacts').delete().eq('id', id)) }
  async upsertDeal(d: Deal) { check(await this.sb.from('deals').upsert(toDeal(d, this.org.id))) }
  async deleteDeal(id: string) { check(await this.sb.from('deals').delete().eq('id', id)) }
  async upsertAppointment(a: Appointment) { check(await this.sb.from('appointments').upsert(toAppt(a, this.org.id))) }
  async deleteAppointment(id: string) { check(await this.sb.from('appointments').delete().eq('id', id)) }
  async updateSettings(s: Settings) {
    check(await this.sb.from('organizations')
      .update({ name: s.companyName, contact_tags: s.contactTags, lead_sources: s.leadSources })
      .eq('id', this.org.id))
  }

  /** Calls onChange whenever a teammate changes this company's data. Returns an unsubscribe function. */
  subscribe(onChange: () => void): () => void {
    const filter = `org_id=eq.${this.org.id}`
    const ch = this.sb
      .channel(`org-${this.org.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts', filter }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deals', filter }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter }, onChange)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'organizations', filter: `id=eq.${this.org.id}` }, onChange)
      .subscribe()
    return () => { void this.sb.removeChannel(ch) }
  }
}
