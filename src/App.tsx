import { Layout } from './components/Layout'
import { PROPOSAL_STATUSES, STAGES, type DealStage, type ProposalStatus } from './data/types'
import { AppointmentDetail, AppointmentForm, CalendarView } from './pages/Calendar'
import { ContactDetail, ContactForm, ContactList } from './pages/Contacts'
import { Dashboard, FieldHome } from './pages/Dashboard'
import { RecycleBin } from './pages/RecycleBin'
import { TeamPage } from './pages/Team'
import { PersonPage } from './pages/Person'
import { EmailSettings } from './pages/EmailSettings'
import { Empty, Header } from './components/ui'
import { isFieldRole } from './data/roles'
import { useStore } from './data/store'
import { AuthGate } from './pages/Auth'
import { CatalogForm, CatalogList } from './pages/Catalog'
import { CustomerProposalPage } from './pages/CustomerProposal'
import { DealDetail, DealForm, DealPipeline } from './pages/Deals'
import { ProposalDetail, ProposalEditor, ProposalList } from './pages/Proposals'
import { SettingsPage } from './pages/Settings'
import { useRoute } from './router'
import { PushBridge } from './pages/Notifications'
import { BrandPage, CalendarSettingsPage, CompanyProfilePage, DocumentsPage } from './pages/Company'
import { SetupWizard } from './pages/Setup'
import { BrandStyle } from './components/BrandStyle'

const NoAccess = ({ section }: { section: string }) => (
  <Layout section={section}><Header title="Not available" onBack /><Empty>Your role doesn't have access to this.</Empty></Layout>
)

function Routes() {
  const [section = '', a, b, c] = useRoute()
  const { db, role, can } = useStore()

  // A new company's owner or admin starts with the guided setup (they can leave it with "Later").
  if (section === 'setup' && can('settings')) return <SetupWizard />
  if (!db.settings.setupDone && can('settings')) {
    // Coming back from connecting Google during setup: continue at the calendar step.
    if (section === 'settings' && a === 'calendar' && (b === 'connected' || b === 'error')) {
      return <SetupWizard startAt="calendars" flash={b === 'connected'
        ? { ok: true, text: 'Google Calendar is connected. Your appointments are being added now.' }
        : { ok: false, text: `Google Calendar didn't connect: ${c ? decodeURIComponent(c) : 'unknown problem'}` }} />
    }
    if (section !== 'p') return <SetupWizard />
  }

  // Crew and subcontractors only see their own jobs (and Settings).
  if (isFieldRole(role) && section !== 'settings') return <Layout section=""><FieldHome /></Layout>
  if (['contacts', 'deals', 'calendar'].includes(section) && !can('crm.read')) return <NoAccess section={section} />
  if (section === 'proposals' && !can('money.read')) return <NoAccess section={section} />

  switch (section) {
    case 'contacts':
      if (a === 'new') return <Layout section="contacts"><ContactForm /></Layout>
      if (a && b === 'edit') return <Layout section="contacts"><ContactForm id={a} /></Layout>
      if (a) return <Layout section="contacts"><ContactDetail id={a} /></Layout>
      return <Layout section="contacts" fab={{ label: 'New contact', href: '#/contacts/new', perm: 'crm.write' }}><ContactList /></Layout>

    case 'deals': {
      if (a === 'new') return <Layout section="deals"><DealForm contactId={b} /></Layout>
      if (a === 'stage') {
        const stage = STAGES.some((s) => s.id === b) ? (b as DealStage) : undefined
        return <Layout section="deals" fab={{ label: 'New lead', href: '#/deals/new', perm: 'crm.write' }}><DealPipeline key={stage} stage={stage} /></Layout>
      }
      if (a && b === 'edit') return <Layout section="deals"><DealForm id={a} /></Layout>
      if (a) return <Layout section="deals"><DealDetail id={a} /></Layout>
      return <Layout section="deals" fab={{ label: 'New lead', href: '#/deals/new', perm: 'crm.write' }}><DealPipeline /></Layout>
    }

    case 'calendar':
      if (a === 'new') {
        return (
          <Layout section="calendar">
            <AppointmentForm contactId={b === 'contact' ? c : undefined} dealId={b === 'deal' ? c : undefined} />
          </Layout>
        )
      }
      if (a && b === 'edit') return <Layout section="calendar"><AppointmentForm id={a} /></Layout>
      if (a) return <Layout section="calendar"><AppointmentDetail id={a} /></Layout>
      return <Layout section="calendar" fab={{ label: 'New appointment', href: '#/calendar/new', perm: 'schedule.write' }}><CalendarView /></Layout>

    case 'proposals': {
      if (a === 'new') return <Layout section="proposals"><ProposalEditor dealId={b} /></Layout>
      if (a === 'status') {
        const status = PROPOSAL_STATUSES.some((s) => s.id === b) ? (b as ProposalStatus) : undefined
        return <Layout section="proposals"><ProposalList status={status} /></Layout>
      }
      if (a && b === 'edit') return <Layout section="proposals"><ProposalEditor id={a} /></Layout>
      if (a) return <Layout section="proposals"><ProposalDetail id={a} /></Layout>
      return <Layout section="proposals"><ProposalList /></Layout>
    }

    case 'settings':
      if (a === 'catalog' && b === 'new') return <Layout section="settings"><CatalogForm /></Layout>
      if (a === 'catalog' && b) return <Layout section="settings"><CatalogForm id={b} /></Layout>
      if (a === 'catalog') return <Layout section="settings"><CatalogList /></Layout>
      if (a === 'team' && b) return <Layout section="settings"><PersonPage email={decodeURIComponent(b).toLowerCase()} /></Layout>
      if (a === 'company') return <Layout section="settings"><CompanyProfilePage /></Layout>
      if (a === 'brand') return <Layout section="settings"><BrandPage /></Layout>
      if (a === 'documents') return <Layout section="settings"><DocumentsPage /></Layout>
      if (a === 'calendar') return <Layout section="settings"><CalendarSettingsPage status={b} detail={c} /></Layout>
      if (a === 'email') return <Layout section="settings"><EmailSettings /></Layout>
      if (a === 'team') return <Layout section="settings"><TeamPage /></Layout>
      if (a === 'bin') return <Layout section="settings"><RecycleBin /></Layout>
      return <Layout section="settings"><SettingsPage /></Layout>

    default:
      return <Layout section="" fab={{ label: 'New lead', href: '#/deals/new', perm: 'crm.write' }}><Dashboard /></Layout>
  }
}

export default function App() {
  const [section, token] = useRoute()
  // A customer's proposal link is public: it skips sign-in and the staff app.
  if (section === 'p' && token) return <CustomerProposalPage token={token} />
  return (
    <AuthGate>
      <PushBridge />
      <BrandStyle />
      <Routes />
    </AuthGate>
  )
}
