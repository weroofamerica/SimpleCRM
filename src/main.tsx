import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { rememberInvite } from './pages/Auth'
import { startPush } from './native/push'

// A team invite link (#/invite/<token>): remember the token through sign-up, then open the app's home.
// Done before the first render so the page never sits on an empty route.
const takeInvite = () => {
  const m = window.location.hash.match(/^#\/invite\/([^/?#]+)/)
  if (m) rememberInvite(m[1])
  return !!m
}
// After confirming their email, people come back to /?invite=<token> (see SignIn).
const fromQuery = new URLSearchParams(window.location.search).get('invite')
if (fromQuery) rememberInvite(fromQuery)
if (takeInvite()) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/`)
// Also when a link is opened in a tab that already has the app open.
window.addEventListener('hashchange', () => { if (takeInvite()) window.location.replace('#/') })

// iPhone app: tapping a notification opens its deal or job.
startPush()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
