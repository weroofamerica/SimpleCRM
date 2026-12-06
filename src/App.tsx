import { Layout } from './components/Layout'
import { PROPOSAL_STATUSES, STAGES, type DealStage, type ProposalStatus } from './data/types'
import { AppointmentDetail, AppointmentForm, CalendarView } from './pages/Calendar'
import { ContactDetail, ContactForm, ContactList } from './pages/Contacts'
import { Dashboard } from './pages/Dashboard'
import { AuthGate } from './pages/Auth'
import { CatalogForm, CatalogList } from './pages/Catalog'
import { CustomerProposalPage } from './pages/CustomerProposal'
import { DealDetail, DealForm, DealPipeline } from './pages/Deals'
import { ProposalDetail, ProposalEditor, ProposalList } from './pages/Proposals'
import { SettingsPage } from './pages/Settings'
import { useRoute } from './router'

function Routes() {
  const [section = '', a, b, c] = useRoute()

  switch (section) {
    case 'contacts':
      if (a === 'new') return <Layout section="contacts"><ContactForm /></Layout>
      if (a && b === 'edit') return <Layout section="contacts"><ContactForm id={a} /></Layout>
      if (a) return <Layout section="contacts"><ContactDetail id={a} /></Layout>
      return <Layout section="contacts" fab={{ label: 'New contact', href: '#/contacts/new' }}><ContactList /></Layout>

    case 'deals': {
      if (a === 'new') return <Layout section="deals"><DealForm contactId={b} /></Layout>
      if (a === 'stage') {
        const stage = STAGES.some((s) => s.id === b) ? (b as DealStage) : undefined
        return <Layout section="deals" fab={{ label: 'New lead', href: '#/deals/new' }}><DealPipeline key={stage} stage={stage} /></Layout>
      }
      if (a && b === 'edit') return <Layout section="deals"><DealForm id={a} /></Layout>
      if (a) return <Layout section="deals"><DealDetail id={a} /></Layout>
      return <Layout section="deals" fab={{ label: 'New lead', href: '#/deals/new' }}><DealPipeline /></Layout>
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
      return <Layout section="calendar" fab={{ label: 'New appointment', href: '#/calendar/new' }}><CalendarView /></Layout>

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
      return <Layout section="settings"><SettingsPage /></Layout>

    default:
      return <Layout section="" fab={{ label: 'New lead', href: '#/deals/new' }}><Dashboard /></Layout>
  }
}

export default function App() {
  const [section, token] = useRoute()
  // A customer's proposal link is public: it skips sign-in and the staff app.
  if (section === 'p' && token) return <CustomerProposalPage token={token} />
  return (
    <AuthGate>
      <Routes />
    </AuthGate>
  )
}
