/** The 10 roles from the back-end spec. The database enforces the same groups (see supabase/migrations/0003). */
export type Role =
  | 'owner' | 'admin' | 'office_manager' | 'sales_manager' | 'salesperson'
  | 'production_manager' | 'crew_lead' | 'crew_member' | 'bookkeeper' | 'subcontractor'

export const ROLES: { id: Role; label: string; about: string }[] = [
  { id: 'owner', label: 'Owner', about: 'Everything, including billing and ownership' },
  { id: 'admin', label: 'Admin', about: 'Everything except billing and ownership' },
  { id: 'office_manager', label: 'Office manager', about: 'Customers, scheduling, proposals and invoices' },
  { id: 'sales_manager', label: 'Sales manager', about: 'All sales, approves discounts' },
  { id: 'salesperson', label: 'Salesperson', about: 'Their own customers, deals and proposals' },
  { id: 'production_manager', label: 'Production manager', about: 'Jobs, crews and schedule; no prices' },
  { id: 'crew_lead', label: 'Crew lead', about: 'Assigned jobs only; no prices' },
  { id: 'crew_member', label: 'Crew member', about: 'Assigned jobs only; no prices' },
  { id: 'bookkeeper', label: 'Bookkeeper', about: 'Views everything, manages invoices and payments' },
  { id: 'subcontractor', label: 'Subcontractor', about: 'Assigned jobs only; no prices' },
]
export const roleLabel = (r: string) => ROLES.find((x) => x.id === r)?.label ?? r

const GROUPS = {
  'crm.read': ['owner', 'admin', 'office_manager', 'sales_manager', 'salesperson', 'production_manager', 'bookkeeper'],
  'crm.write': ['owner', 'admin', 'office_manager', 'sales_manager', 'salesperson'],
  'crm.trash': ['owner', 'admin', 'office_manager'],
  'schedule.write': ['owner', 'admin', 'office_manager', 'sales_manager', 'salesperson', 'production_manager'],
  'money.read': ['owner', 'admin', 'office_manager', 'sales_manager', 'salesperson', 'bookkeeper'],
  'proposal.write': ['owner', 'admin', 'office_manager', 'sales_manager', 'salesperson'],
  'proposal.trash': ['owner', 'admin'],
  'proposal.void': ['owner', 'admin'],
  settings: ['owner', 'admin'],
  // Company documents (contracts, product sheets, color charts). Same groups as can() in migration 0007.
  'docs.read': ['owner', 'admin', 'office_manager', 'sales_manager', 'salesperson', 'production_manager', 'bookkeeper'],
  'docs.write': ['owner', 'admin', 'office_manager'],
  team: ['owner', 'admin'],
  bin: ['owner', 'admin'],
} satisfies Record<string, Role[]>

export type Permission = keyof typeof GROUPS
export const can = (role: Role, perm: Permission) => (GROUPS[perm] as Role[]).includes(role)

/** Roles that only ever see the jobs they're assigned to (jobs arrive in phase 5). */
export const isFieldRole = (r: Role) => r === 'crew_lead' || r === 'crew_member' || r === 'subcontractor'

/** Only an owner can make or manage another owner; owners and admins manage everyone else. */
export const mayAssign = (me: Role, target: Role) => (target === 'owner' ? me === 'owner' : can(me, 'team'))
