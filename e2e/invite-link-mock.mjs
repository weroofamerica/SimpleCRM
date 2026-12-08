import puppeteer from 'puppeteer-core'
const url = 'file://' + process.argv[2]
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' })
const setup = async (p) => {
  await p.setRequestInterception(true)
  p.on('request', (r) => { const u = new URL(r.url()); if (u.host !== 'mock.supabase.co') return r.continue()
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }
    if (r.method() === 'OPTIONS') return r.respond({ status: 200, headers: h })
    if (u.pathname.endsWith('/rpc/get_invite')) return r.respond({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify({ companyName: 'Roofing America', email: 'crew@example.com', role: 'crew_member', status: 'open' }) })
    return r.respond({ status: 200, contentType: 'application/json', headers: h, body: '[]' }) })
}
const show = async (p, label) => { await new Promise((r) => setTimeout(r, 1500)); console.log(label, JSON.stringify({ hash: await p.evaluate(() => location.hash), text: (await p.evaluate(() => document.body.innerText)).slice(0, 160) })) }
// Fresh load from an email link
const p = await b.newPage(); await setup(p)
await p.goto(url + '#/invite/tok123'); await show(p, 'fresh:')
// Link pasted into a tab that already has the app open
await p.evaluate(() => { localStorage.clear(); location.hash = '#/' }); await new Promise((r) => setTimeout(r, 500))
await p.evaluate(() => { location.hash = '#/invite/tok456' }); await show(p, 'open tab:')
console.log('saved', await p.evaluate(() => localStorage.getItem('simplecrm.inviteToken')))
await b.close()
