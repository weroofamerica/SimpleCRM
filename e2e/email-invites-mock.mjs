// Email sending and the communication record, against a stand-in Supabase server (request interception).
// Build first: VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=sb_publishable_test npx vite build --mode single --outDir dist-mock
// Usage: node e2e/email-invites-mock.mjs /abs/path/to/dist-mock/index.html [screenshot dir]
import puppeteer from 'puppeteer-core'

const url = 'file://' + process.argv[2]
const shots = process.argv[3]
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = (msg) => { throw new Error(msg) }
const ORG = '00000000-0000-0000-0000-0000000000aa', ME = '11111111-1111-1111-1111-111111111111'
const now = new Date().toISOString()

// Server state
let account = null
const invites = []
const messages = []
const calls = []
let failNextSend = false

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' })
const p = await b.newPage()
await p.setViewport({ width: 390, height: 844 })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
await p.setRequestInterception(true)
p.on('request', async (req) => {
  const u = new URL(req.url())
  if (u.host !== 'mock.supabase.co') return req.continue()
  const json = (body, status = 200) => req.respond({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(body) })
  if (req.method() === 'OPTIONS') return req.respond({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' } })
  const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const rows = (list) => one ? (list[0] ? json(list[0]) : json({ message: 'none' }, 406)) : json(list)
  const path = u.pathname
  const body = req.postData() ? JSON.parse(req.postData()) : undefined
  if (path.startsWith('/functions/v1/send-email')) {
    calls.push(['send', body])
    if (failNextSend) { failNextSend = false; return json({ error: 'Google rejected the email login. Check the address and create a new app password, then connect again.' }, 502) }
    const inv = invites.find((i) => i.id === body.inviteId)
    const to = body.kind === 'test' ? account.from_email : inv.email
    messages.push({ id: String(messages.length + 1), channel: 'email', kind: body.kind, from_address: account.from_email, to_address: to,
      subject: body.kind === 'test' ? 'SimpleCRM test email' : 'Join Roofing America on SimpleCRM',
      body: body.kind === 'test' ? 'This is a test' : `Tap this link: ${body.appUrl}#/invite/${inv.token}`,
      status: 'sent', error: null, sent_by_email: 'owner@gmail.com', created_at: new Date().toISOString(), to_email: to })
    return json({ ok: true, to })
  }
  if (path === '/rest/v1/rpc/connect_email') {
    calls.push(['connect', body])
    account = { org_id: ORG, from_email: body.address.trim().toLowerCase(), from_name: body.display_name, connected_at: now, last_error: null, last_error_at: null }
    return json(null)
  }
  if (path === '/rest/v1/rpc/create_invite') {
    const inv = { id: 'inv' + (invites.length + 1), email: body.invite_email, role: body.invite_role, token: 'tok' + (invites.length + 1), created_at: now, expires_at: new Date(Date.now() + 7 * 864e5).toISOString() }
    invites.push(inv)
    return json(inv.token)
  }
  const table = path.replace('/rest/v1/', '')
  switch (table) {
    case 'memberships':
      if (u.searchParams.get('select')?.includes('organizations')) return json([{ role: 'owner', organizations: { id: ORG, name: 'Roofing America' } }])
      return json([{ user_id: ME, email: 'owner@gmail.com', role: 'owner', created_at: now }])
    case 'organizations': return rows([{ id: ORG, name: 'Roofing America', contact_tags: ['Residential'], lead_sources: ['Referral'], default_tax_rate: 0, proposal_terms: '', setup_completed_at: now }])
    case 'email_accounts': return rows(account ? [account] : [])
    case 'invites': {
      const tok = u.searchParams.get('token')
      return rows(tok ? invites.filter((i) => `eq.${i.token}` === tok) : invites)
    }
    case 'messages': {
      const to = u.searchParams.get('to_email')?.replace('eq.', '')
      return json(messages.filter((m) => m.to_email === to).reverse())
    }
    default: return json([])
  }
})

const text = () => p.evaluate(() => document.body.innerText)
const go = async (hash) => { await p.evaluate((h) => { location.hash = h }, hash); await wait(600) }
const clickText = async (selector, label) => {
  const ok = await p.evaluate((s, l) => { const el = [...document.querySelectorAll(s)].find((x) => x.textContent.trim().startsWith(l)); el?.click(); return !!el }, selector, label)
  if (!ok) fail(`no ${selector} "${label}"`)
  await wait(700)
}
const type = async (label, value) => {
  const ok = await p.evaluate((l, v) => {
    const f = [...document.querySelectorAll('label.field')].find((x) => x.querySelector('span')?.textContent === l)
    const i = f?.querySelector('input'); if (!i) return false
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); return true
  }, label, value)
  if (!ok) fail(`no field ${label}`)
}
const shot = async (name) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true }) }

await p.goto(url + '#/')
await p.evaluate((me) => {
  localStorage.clear()
  const exp = Math.floor(Date.now() / 1000) + 3600
  localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: me, email: 'owner@gmail.com', aud: 'authenticated', role: 'authenticated' } }))
}, ME)
await p.goto(url + '#/settings')
await wait(1200)
{ const t0 = await text(); if (!t0.includes('Send invites from your own email')) fail('Settings has no Email link: ' + t0.slice(0, 600) + ' ERR ' + errors.join('|') + ' HTML ' + (await p.content()).slice(0, 800)) }

// 1. Team before email is connected: invite link only, a pointer to Settings > Email, no Gmail (mailto) and no Text on a computer.
await go('#/settings/team')
let t = await text()
if (!t.includes('Create invite link') || !t.includes('connect your email')) fail('Team should point to email setup first')

// 2. Connect Gmail; a test email goes out.
await go('#/settings/email')
await shot('1-connect-gmail')
await type('Your Gmail address', 'Owner@Gmail.com')
await type('App password', 'abcd efgh ijkl mnop')
await clickText('button', 'Connect and send')
t = await text()
if (!t.includes('Connected. A test email was sent to owner@gmail.com')) fail('connect notice missing: ' + t)
if (!/sending from/i.test(t) || !t.includes('owner@gmail.com')) fail('connected address not shown: ' + t)
await shot('2-email-connected')

// 3. Send an invite: it emails automatically.
await go('#/settings/team')
await type('Their email', 'crew@example.com')
await clickText('button', 'Send invite')
t = await text()
if (!t.includes('Invite emailed to crew@example.com from owner@gmail.com')) fail('invite not emailed: ' + t)
const hasMailto = await p.evaluate(() => !!document.querySelector('a[href^="mailto:"]'))
const hasSms = await p.evaluate(() => !!document.querySelector('a[href^="sms:"]'))
if (hasMailto) fail('Gmail (mailto) link still shown')
if (hasSms) fail('Text button shown on a computer')
await shot('3-invite-sent')

// 4. A failed send shows why, and is retried with "Email it again".
failNextSend = true
await clickText('button', 'Email it again')
if (!(await text()).includes('Google rejected the email login')) fail('send failure not shown')
await clickText('button', 'Email it again')
if (!(await text()).includes('Invite emailed to crew@example.com')) fail('resend failed')

// 5. Their profile lists every message.
await clickText('a', 'crew@example.com')
t = await text()
if (!/communication \(2\)/i.test(t) || !t.includes('Join Roofing America on SimpleCRM') || !t.includes('hasn\'t joined yet')) fail('profile record missing: ' + t)
await clickText('summary', 'Email')
if (!(await text()).includes('#/invite/tok1')) fail('message body not shown')
await shot('4-profile-record')

const sends = calls.filter((c) => c[0] === 'send').map((c) => c[1].kind).join(',')
if (sends !== 'test,invite,invite,invite') fail('unexpected sends ' + sends)
if (errors.length) fail('page errors: ' + errors.join(' | '))
console.log('all email invite checks passed')
await b.close()
