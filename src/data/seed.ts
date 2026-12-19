import type { CatalogItem, Db } from './types'

const day = 86_400_000

function at(daysFromNow: number, hour: number, minute = 0): string {
  const d = new Date(Date.now() + daysFromNow * day)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}
const ago = (days: number) => new Date(Date.now() - days * day).toISOString()

export const DEFAULT_BRAND = { primary: '#10284a', accent: '#e8622c' }

export const DEFAULT_TERMS =
  'A 30% deposit is due when this proposal is accepted, and the balance is due when the work is complete. ' +
  'Prices are good for 30 days. Rotted decking found during tear-off is replaced at $95 per sheet, with your approval first.'

/** Starter price list. Every company edits it to their own prices. */
export function defaultCatalog(): CatalogItem[] {
  return [
    { id: 'cat1', category: 'Roofing', name: 'Tear off existing shingles, 1 layer', unit: 'sq', unitPrice: 85 },
    { id: 'cat2', category: 'Roofing', name: 'Architectural shingles, installed', unit: 'sq', unitPrice: 465 },
    { id: 'cat3', category: 'Roofing', name: '3-tab shingles, installed', unit: 'sq', unitPrice: 395 },
    { id: 'cat4', category: 'Roofing', name: 'Synthetic underlayment and ice and water shield', unit: 'job', unitPrice: 1450 },
    { id: 'cat5', category: 'Roofing', name: 'Replace rotted decking (OSB sheet)', unit: 'each', unitPrice: 95 },
    { id: 'cat6', category: 'Roofing', name: 'Ridge vent', unit: 'ln ft', unitPrice: 12 },
    { id: 'cat7', category: 'Roofing', name: 'Drip edge', unit: 'ln ft', unitPrice: 4 },
    { id: 'cat8', category: 'Repair', name: 'Leak repair', unit: 'job', unitPrice: 450 },
    { id: 'cat9', category: 'Repair', name: 'Pipe boot replacement', unit: 'each', unitPrice: 175 },
    { id: 'cat10', category: 'Gutters', name: 'Seamless 5-inch gutters', unit: 'ln ft', unitPrice: 11 },
    { id: 'cat11', category: 'Other', name: 'Dumpster and cleanup', unit: 'job', unitPrice: 650 },
  ]
}

/** Sample data so a new install has something to click through. All names are made up. */
export function seedDb(): Db {
  return {
    version: 1,
    settings: {
      companyName: 'Roofing America',
      contactTags: ['Homeowner', 'Builder', 'Company', 'General Contractor', 'Property Manager', 'Other'],
      leadSources: [
        'Google', 'Facebook', 'Word of Mouth', 'Angi', 'Yard Sign',
        'Repeat Customer', 'Website', 'Instagram', 'Storm Canvassing',
      ],
      defaultTaxRate: 0,
      proposalTerms: DEFAULT_TERMS,
      companyPhone: '(502) 555-0142',
      companyEmail: 'office@roofingamerica.example',
      companyAddress: '1200 Main St, Louisville, KY',
      timeZone: 'America/New_York',
      brandPrimary: DEFAULT_BRAND.primary,
      brandAccent: DEFAULT_BRAND.accent,
      setupDone: true,
    },
    catalog: defaultCatalog(),
    documents: [],
    proposals: [
      {
        id: 'p1', dealId: 'd1', number: 1001, title: 'Full tear-off and re-roof', status: 'sent', publicToken: 'sampletoken1001',
        taxRate: 0, discount: 400, terms: DEFAULT_TERMS, createdAt: ago(6), sentAt: ago(4), attachments: [],
        lines: [
          { id: 'l1', description: 'Tear off existing shingles, 1 layer', qty: 24, unit: 'sq', unitPrice: 85 },
          { id: 'l2', description: 'Architectural shingles, installed', qty: 26, unit: 'sq', unitPrice: 465 },
          { id: 'l3', description: 'Synthetic underlayment and ice and water shield', qty: 1, unit: 'job', unitPrice: 1450 },
          { id: 'l4', description: 'Ridge vent', qty: 40, unit: 'ln ft', unitPrice: 12 },
          { id: 'l5', description: 'Dumpster and cleanup', qty: 1, unit: 'job', unitPrice: 650 },
        ],
      },
    ],
    contacts: [
      { id: 'c1', kind: 'person', name: 'Sample: Jordan Miles', phone: '(555) 201-4410', email: 'jordan@example.com', address: '118 Oak Ridge Dr', tags: ['Homeowner'], leadSource: 'Google', createdAt: ago(40) },
      { id: 'c2', kind: 'person', name: 'Sample: Priya Shah', phone: '(555) 201-7782', address: '42 Creekside Ln', tags: ['Homeowner'], leadSource: 'Yard Sign', createdAt: ago(12) },
      { id: 'c3', kind: 'business', name: 'Sample: Summit Builders', company: 'Summit Builders', phone: '(555) 340-1200', email: 'office@example.com', tags: ['Builder'], leadSource: 'Word of Mouth', createdAt: ago(90) },
      { id: 'c4', kind: 'person', name: 'Sample: Dale Turner', phone: '(555) 778-3301', address: '9 Hilltop Ct', tags: ['Homeowner'], leadSource: 'Angi', createdAt: ago(5) },
      { id: 'c5', kind: 'business', name: 'Sample: Maple Grove Apartments', company: 'Maple Grove Apartments', phone: '(555) 610-0090', tags: ['Property Manager'], leadSource: 'Website', createdAt: ago(60) },
    ],
    deals: [
      { id: 'd1', contactId: 'c1', title: 'Full tear-off and re-roof', value: 18_400, stage: 'proposal_sent', leadSource: 'Google', address: '118 Oak Ridge Dr', createdAt: ago(30), stageChangedAt: ago(4) },
      { id: 'd2', contactId: 'c2', title: 'Storm damage repair', value: 6_250, stage: 'inspection', leadSource: 'Yard Sign', address: '42 Creekside Ln', createdAt: ago(12), stageChangedAt: ago(2) },
      { id: 'd3', contactId: 'c3', title: 'New construction, 4 homes', value: 72_000, stage: 'proposal_draft', leadSource: 'Word of Mouth', createdAt: ago(20), stageChangedAt: ago(6) },
      { id: 'd4', contactId: 'c4', title: 'Leak repair', value: 1_150, stage: 'new', leadSource: 'Angi', address: '9 Hilltop Ct', createdAt: ago(1), stageChangedAt: ago(1) },
      { id: 'd5', contactId: 'c5', title: 'Flat roof coating, Building B', value: 24_800, stage: 'won', leadSource: 'Website', createdAt: ago(50), stageChangedAt: ago(9) },
      { id: 'd6', contactId: 'c1', title: 'Gutter replacement', value: 2_300, stage: 'lost', leadSource: 'Google', createdAt: ago(70), stageChangedAt: ago(45) },
    ],
    appointments: [
      { id: 'a1', title: 'Inspect storm damage', kind: 'inspection', start: at(0, 10), durationMin: 60, contactId: 'c2', dealId: 'd2', location: '42 Creekside Ln' },
      { id: 'a2', title: 'Follow up on proposal', kind: 'follow_up', start: at(0, 15, 30), durationMin: 15, contactId: 'c1', dealId: 'd1' },
      { id: 'a3', title: 'Estimate leak repair', kind: 'estimate', start: at(1, 9), durationMin: 45, contactId: 'c4', dealId: 'd4', location: '9 Hilltop Ct' },
      { id: 'a4', title: 'Building B coating, day 1', kind: 'job', start: at(3, 7), durationMin: 480, contactId: 'c5', dealId: 'd5' },
    ],
    bin: [],
    activity: [],
  }
}
