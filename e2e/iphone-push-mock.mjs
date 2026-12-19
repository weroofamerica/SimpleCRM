// The iPhone app's notifications and "Delete my account", in Chrome pretending to be the iPhone app
// (a stand-in for the native bridge) against a stand-in Supabase server.
// Build first:
//   VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=sb_publishable_test \
//   VITE_PUBLIC_APP_URL=https://crm.example.com npx vite build --mode single --outDir dist-mock
// Usage: node e2e/iphone-push-mock.mjs /abs/path/to/dist-mock/index.html [screenshot dir]
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright') // needs Playwright (npm i -D playwright, or a global install)

const url = 'file://' + process.argv[2]
const shots = process.argv[3]
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = (msg) => { throw new Error(msg) }
const ORG = '00000000-0000-0000-0000-0000000000aa', ME = '11111111-1111-1111-1111-111111111111'
const now = new Date().toISOString()
const TOKEN = 'ab'.repeat(32)

// Server state
const devices = new Set()
const calls = []
let deleteError = 'You\'re the only owner. Make someone else an owner in Settings > Team first, then delete your account.'

const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))

// The iPhone app's native side: just enough of Capacitor's bridge for the push plugin.
await p.addInitScript((token) => {
  window.webkit = { messageHandlers: { bridge: { postMessage() {} } } }
  const state = { permission: localStorage.getItem('mock.permission') ?? 'prompt', listeners: {}, nativeCalls: [] }
  window.__native = state
  window.Capacitor = {
    PluginHeaders: [{ name: 'PushNotifications', methods: [
      { name: 'checkPermissions', rtype: 'promise' }, { name: 'requestPermissions', rtype: 'promise' },
      { name: 'register', rtype: 'promise' }, { name: 'removeListener', rtype: 'promise' }, { name: 'addListener', rtype: 'callback' },
    ] }],
    async nativePromise(plugin, method, opts) {
      state.nativeCalls.push(method)
      if (method === 'checkPermissions') return { receive: state.permission }
      if (method === 'requestPermissions') { state.permission = 'granted'; localStorage.setItem('mock.permission', 'granted'); return { receive: 'granted' } }
      if (method === 'register') { setTimeout(() => state.listeners.registration?.forEach((cb) => cb({ value: token })), 50); return undefined }
      return undefined
    },
    nativeCallback(plugin, method, opts, cb) {
      (state.listeners[opts.eventName] ??= []).push(cb)
      return String(Math.random())
    },
  }
  // Pretend the person taps a notification.
  window.__tap = (path) => state.listeners.pushNotificationActionPerformed?.forEach((cb) => cb({ actionId: 'tap', notification: { data: { path } } }))
}, TOKEN)

await p.route('https://mock.supabase.co/**', async (route) => {
  const req = route.request()
  const u = new URL(req.url())
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) })
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers })
  const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const rows = (list) => one ? (list[0] ? json(list[0]) : json({ message: 'none' }, 406)) : json(list)
  const path = u.pathname
  const body = req.postData() ? JSON.parse(req.postData()) : undefined
  if (path.startsWith('/rest/v1/rpc/')) {
    const fn = path.slice('/rest/v1/rpc/'.length)
    calls.push([fn, body])
    if (fn === 'register_push_device') { devices.add(body.device_token); return json(null) }
    if (fn === 'unregister_push_device') { devices.delete(body.device_token); return json(null) }
    if (fn === 'push_device_registered') return json(devices.has(body.device_token))
    if (fn === 'delete_my_account') {
      if (deleteError) return json({ code: 'P0001', message: deleteError }, 400)
      return json('deleted')
    }
    if (fn === 'create_invite') return json('tok1')
    return json(null)
  }
  if (path.startsWith('/auth/v1/logout')) { calls.push(['logout']); return route.fulfill({ status: 204, headers }) }
  const table = path.replace('/rest/v1/', '')
  switch (table) {
    case 'memberships':
      if (u.searchParams.get('select')?.includes('organizations')) return json([{ role: 'owner', organizations: { id: ORG, name: 'Roofing America' } }])
      return json([{ user_id: ME, email: 'owner@gmail.com', role: 'owner', created_at: now }])
    case 'organizations': return rows([{ id: ORG, name: 'Roofing America', contact_tags: ['Residential'], lead_sources: ['Referral'], default_tax_rate: 0, proposal_terms: '', setup_completed_at: now }])
    case 'invites': return rows([{ id: 'inv1', email: 'crew@example.com', role: 'crew_member', token: 'tok1', created_at: now, expires_at: new Date(Date.now() + 7 * 864e5).toISOString() }])
    default: return json([])
  }
})

const text = () => p.evaluate(() => document.body.innerText)
const go = async (hash) => { await p.evaluate((h) => { location.hash = h }, hash); await wait(600) }
const clickText = async (selector, label) => {
  const el = p.locator(selector, { hasText: label }).first()
  if (!(await el.count())) fail(`no ${selector} "${label}"`)
  await el.click()
  await wait(700)
}
const shot = async (name) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png` }) }

await p.goto(url + '#/')
await p.evaluate((me) => {
  localStorage.clear()
  const exp = Math.floor(Date.now() / 1000) + 3600
  localStorage.setItem('sb-mock-auth-token', JSON.stringify({ access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id: me, email: 'owner@gmail.com', aud: 'authenticated', role: 'authenticated' } }))
}, ME)
await p.reload()
await wait(1500)

// 1. Home asks once, in the app's own words, before iOS shows its prompt.
let t = await text()
if (!t.includes('Get notified about new jobs')) fail('no notification card on Home: ' + t.slice(0, 400) + ' ' + errors.join('|'))
await shot('1-home-invite')
await clickText('button', 'Turn on')
await wait(500)
if (!devices.has(TOKEN)) fail('phone not saved for notifications: ' + JSON.stringify(calls))
if ((await text()).includes('Get notified about new jobs')) fail('card still shown after turning on')

// 2. Settings shows the switch on; turning it off removes the phone; on again saves it.
await go('#/settings')
t = await text()
if (!t.includes('Job notifications')) fail('no notifications switch in Settings')
if ((await p.getAttribute('button[role=switch]', 'aria-checked')) !== 'true') fail('switch should be on')
await shot('2-settings-on')
await p.click('button[role=switch]'); await wait(500)
if (devices.has(TOKEN)) fail('turning off did not remove the phone')
if ((await p.getAttribute('button[role=switch]', 'aria-checked')) !== 'false') fail('switch should be off')
await p.click('button[role=switch]'); await wait(500)
if (!devices.has(TOKEN)) fail('turning on again did not save the phone')

// 3. Tapping a notification opens the deal.
await p.evaluate(() => window.__tap('#/deals/d123'))
await wait(300)
if ((await p.evaluate(() => location.hash)) !== '#/deals/d123') fail('tap did not open the deal')
await p.evaluate(() => window.__tap('javascript:alert(1)'))
if ((await p.evaluate(() => location.hash)) !== '#/deals/d123') fail('odd paths must be ignored')

// 4. Links others open use the web address, not the app's own (capacitor://localhost).
await go('#/settings/team')
await p.fill('input[type=email]', 'crew@example.com')
await clickText('button', 'Create invite link')
const links = await p.evaluate(() => [...document.querySelectorAll('a, input, textarea')].map((e) => e.href || e.value || '').concat(document.body.innerText).join(' '))
if (!links.includes('https://crm.example.com/#/invite/tok1')) fail('invite link should use the web address: ' + links.slice(0, 600))

// 5. Delete my account: the reason shows when it can't, and it signs out when it does.
await go('#/settings')
await clickText('button', 'Delete my account')
await clickText('button', 'Tap again to delete')
if (!(await text()).includes('only owner')) fail('delete error not shown')
await shot('3-delete-refused')
deleteError = null
await wait(4500) // the confirm button disarms after 4 seconds
await clickText('button', 'Delete my account')
await clickText('button', 'Tap again to delete')
await wait(800)
if (!calls.some(([f]) => f === 'delete_my_account')) fail('delete not called')
if (devices.has(TOKEN)) fail('phone should stop getting notifications when the account is deleted')
t = await text()
if (!/sign in/i.test(t)) fail('should be back at sign in after deleting: ' + t.slice(0, 300))
await shot('4-after-delete')

if (errors.length) fail('page errors: ' + errors.join(' | '))
console.log('iPhone app checks passed: notifications, tap to open, web links, delete account')
await b.close()
