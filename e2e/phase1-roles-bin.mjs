// Phase 1 checks on the on-device build: change log, recycle bin, void-only signed proposals, and role views.
// Usage: node e2e/phase1-roles-bin.mjs /abs/path/to/dist-single/index.html  (needs puppeteer-core and Chrome)
import puppeteer from 'puppeteer-core'

const url = 'file://' + process.argv[2]
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' })
const p = await b.newPage()
await p.setViewport({ width: 390, height: 844 })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const results = {}
const fail = (msg) => { throw new Error(msg) }
const text = () => p.evaluate(() => document.body.innerText)
const go = async (hash) => { await p.evaluate((h) => { location.hash = h }, hash); await wait(250) }
const clickText = async (selector, label) => {
  const ok = await p.evaluate((s, l) => {
    const el = [...document.querySelectorAll(s)].find((x) => x.textContent.trim().startsWith(l))
    el?.click()
    return !!el
  }, selector, label)
  if (!ok) fail(`no ${selector} "${label}"`)
  await wait(250)
}
const tapTwice = async (label) => { await clickText('button', label); await clickText('button', 'Tap again') }

await p.goto(url + '#/')
await p.evaluate(() => localStorage.clear())
await p.goto(url + '#/deals/d2')
await p.reload()
await p.waitForSelector('.stage-picker')

// 1. Change log: moving a deal shows in its Activity.
await clickText('.stage-picker button', 'Proposal draft')
await wait(300)
const t1 = await text()
if (!/You changed deal Storm damage repair/.test(t1) || !/Stage: Inspection → Proposal draft/.test(t1)) fail('activity missing stage change')
results.activity = 'stage change logged'

// 2. Recycle bin: delete a deal, find it in the bin, restore it.
await go('/deals/d4')
await tapTwice('Delete deal')
if (!(await p.evaluate(() => location.hash)).startsWith('#/deals')) fail('did not leave deleted deal')
await go('/settings/bin')
if (!/Leak repair/.test(await text())) fail('deleted deal not in bin')
await clickText('button', 'Restore')
await go('/deals/d4')
if (!/Leak repair/.test(await p.$eval('.topbar h1', (e) => e.textContent))) fail('deal not restored')
results.bin = 'deleted and restored'

// Deleting a customer takes their deals and proposals along, as one bin entry.
await go('/contacts/c2')
await tapTwice('Delete customer')
await go('/settings/bin')
const binText = await text()
if (!/Sample: Priya Shah with 1 deal/.test(binText)) fail('customer bin entry wrong: ' + binText.slice(0, 300))
await p.screenshot({ path: '/tmp/shots/recycle-bin.png' })
await clickText('button', 'Restore')
results.customerBin = 'customer + deal restored together'

// 3. Signed proposals: customer signs, then the deal can't be deleted and the proposal can only be voided.
await go('/p/sampletoken1001')
await p.waitForSelector('canvas')
await p.type('input[autocomplete=name]', 'Jordan Miles')
await p.$eval('canvas', (el) => el.scrollIntoView({ block: 'center' }))
const box = await (await p.$('canvas')).boundingBox()
await p.mouse.move(box.x + 30, box.y + 80)
await p.mouse.down()
for (let i = 0; i < 10; i++) await p.mouse.move(box.x + 30 + i * 20, box.y + 80 + (i % 2 ? -25 : 25))
await p.mouse.up()
await p.click('.check input')
await p.click('.accept .btn.primary')
await p.waitForSelector('.answer.ok')
await go('/deals/d1')
await tapTwice('Delete deal')
if (!/signed proposal, so it’s kept/.test(await text())) fail('signed deal was deletable')
await go('/proposals/p1')
if (/Delete proposal/.test(await text())) fail('signed proposal shows Delete')
await clickText('button', 'Void this signed proposal')
await p.type('input[required]', 'Customer cancelled')
await clickText('button', 'Void proposal')
const t3 = await text()
if (!/Voided .*Customer cancelled/.test(t3) || !/\bVoid\b/.test(await p.$eval('.badge', (e) => e.textContent))) fail('void not shown')
await go('/p/sampletoken1001')
if (!/no longer active/.test(await text())) fail('customer page not void')
await go('/deals/d1')
if (!/voided proposal Full tear-off/.test(await text())) fail('void not in activity')
results.signed = 'kept, voided with reason, customer page closed'
await p.screenshot({ path: '/tmp/shots/deal-activity.png', fullPage: true })

// 4. Role views (preview switcher).
const asRole = async (role) => {
  await go('/settings')
  await p.select('.form select', role)
  await wait(200)
}
await asRole('crew_member')
await go('/deals')
const crew = await text()
if (!/Your jobs/.test(crew) || /\$/.test(crew)) fail('crew sees deals or prices')
if ((await p.$$('.tabbar a')).length !== 2) fail('crew tab bar should have Home and Settings')
await p.screenshot({ path: '/tmp/shots/crew-home.png' })
results.crew = 'jobs screen only, no prices'

await asRole('production_manager')
await go('/deals/stage/won')
const pm = await text()
if (/\$/.test(pm)) fail('production manager sees prices: ' + pm.match(/.{20}\$.{20}/)?.[0])
if (await p.$('a[href="#/proposals"]')) fail('production manager has Proposals tab')
await go('/proposals')
if (!/doesn't have access/.test(await text())) fail('production manager opened proposals')
await go('/deals/d5')
if (/\$|Proposals/.test(await text())) fail('production manager deal shows money')
results.productionManager = 'customers and schedule, no prices'

await asRole('bookkeeper')
await go('/deals/d2')
const bk = await text()
if (/Delete deal/.test(bk) || (await p.$('.topbar-action a'))) fail('bookkeeper can edit or delete')
await go('/deals')
if (await p.$('.fab')) fail('bookkeeper has add button')
results.bookkeeper = 'view only'

await asRole('salesperson')
await go('/deals/d2')
const sp = await text()
if (/Delete deal/.test(sp) || !(await p.$('.topbar-action a'))) fail('salesperson edit/delete wrong')
await go('/settings')
if (/Recycle bin|Team|Default terms/.test(await text())) fail('salesperson sees admin settings')
results.salesperson = 'edits, no delete, no settings'

await asRole('owner')
results.errors = errors
console.log(JSON.stringify(results, null, 1))
await b.close()
if (errors.length) process.exit(1)
