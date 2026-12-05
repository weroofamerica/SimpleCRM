import { Layout } from './components/Layout'
import { StoreProvider } from './data/store'
import { STAGES, type DealStage } from './data/types'
import { AppointmentDetail, AppointmentForm, CalendarView } from './pages/Calendar'
import { ContactDetail, ContactForm, ContactList } from './pages/Contacts'
import { Dashboard } from './pages/Dashboard'
import { DealDetail, DealForm, DealPipeline } from './pages/Deals'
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

    case 'settings':
      return <Layout section="settings"><SettingsPage /></Layout>

    default:
      return <Layout section="" fab={{ label: 'New lead', href: '#/deals/new' }}><Dashboard /></Layout>
  }
}

export default function App() {
  return (
    <StoreProvider>
      <Routes />
    </StoreProvider>
  )
}
