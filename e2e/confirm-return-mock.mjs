// After "Confirm email", Supabase sends people to /?invite=<token>#access_token=...: they must land signed in on the Join screen.
import puppeteer from 'puppeteer-core'
const url = 'file://' + process.argv[2]
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' })
const p = await b.newPage()
await p.setRequestInterception(true)
p.on('request', (r) => { const u = new URL(r.url()); if (u.host !== 'mock.supabase.co') return r.continue()
  const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
  const json = (x) => r.respond({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify(x) })
  if (r.method() === 'OPTIONS') return r.respond({ status: 200, headers: h })
  if (u.pathname === '/auth/v1/user') return json({ id: '44444444-4444-4444-4444-444444444444', email: 'crew@example.com', aud: 'authenticated', role: 'authenticated' })
  if (u.pathname.endsWith('/rpc/get_invite')) return json({ companyName: 'Roofing America', email: 'crew@example.com', role: 'crew_member', status: 'open' })
  return json([]) })
await p.goto(url)
await p.evaluate(() => localStorage.clear())
const exp = Math.floor(Date.now() / 1000) + 3600
await p.goto(`${url}?invite=tok999#access_token=aaa.bbb.ccc&expires_at=${exp}&expires_in=3600&refresh_token=rrr&token_type=bearer&type=signup`)
await new Promise((r) => setTimeout(r, 2500))
const text = await p.evaluate(() => document.body.innerText)
console.log(JSON.stringify({ saved: await p.evaluate(() => localStorage.getItem('simplecrm.inviteToken')), text: text.slice(0, 220) }))
if (!text.includes('Join Roofing America')) { console.log('FAIL'); process.exit(1) }
console.log('confirm return check passed')
await b.close()
