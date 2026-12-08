// Invited sign-up needs no confirmation email: sign up, the invite confirms the account, then they're signed in on the Join screen.
import puppeteer from 'puppeteer-core'
const url = 'file://' + process.argv[2]
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' })
const p = await b.newPage()
const calls = []
await p.setRequestInterception(true)
const exp = Math.floor(Date.now() / 1000) + 3600
const user = { id: '44444444-4444-4444-4444-444444444444', email: 'crew@example.com', aud: 'authenticated', role: 'authenticated' }
p.on('request', (r) => { const u = new URL(r.url()); if (u.host !== 'mock.supabase.co') return r.continue()
  const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
  const json = (x, status = 200) => r.respond({ status, contentType: 'application/json', headers: h, body: JSON.stringify(x) })
  if (r.method() === 'OPTIONS') return r.respond({ status: 200, headers: h })
  calls.push(u.pathname + (u.searchParams.get('grant_type') ? '?' + u.searchParams.get('grant_type') : ''))
  if (u.pathname === '/auth/v1/signup') return json({ code: 429, error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' }, 429)
  if (u.pathname === '/auth/v1/token') return json({ access_token: 'a.b.c', token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user })
  if (u.pathname === '/auth/v1/user') return json(user)
  if (u.pathname.endsWith('/rpc/get_invite')) return json({ companyName: 'Roofing America', email: 'crew@example.com', role: 'crew_member', status: 'open' })
  if (u.pathname.endsWith('/rpc/finish_invited_signup')) return json('confirmed')
  return json([]) })
await p.goto(url); await p.evaluate(() => localStorage.clear())
await p.goto(url + '?fresh=1#/invite/tok123')
await new Promise((r) => setTimeout(r, 1500))
await p.evaluate(() => {
  const i = document.querySelector('input[type=password]')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'password123'); i.dispatchEvent(new Event('input', { bubbles: true }))
})
await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Create your account').click())
await new Promise((r) => setTimeout(r, 2500))
const text = await p.evaluate(() => document.body.innerText)
console.log(JSON.stringify({ calls, text: text.slice(0, 200) }))
if (!text.includes('Join Roofing America') || !calls.includes('/rest/v1/rpc/finish_invited_signup')) { console.log('FAIL'); process.exit(1) }
console.log('invited signup check passed')
await b.close()
