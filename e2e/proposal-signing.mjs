import puppeteer from 'puppeteer-core'

const url = 'file://' + process.argv[2]
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' })
const p = await b.newPage()
await p.setViewport({ width: 390, height: 844 })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

// Staff: create a proposal from the price list on deal d2, then send it.
await p.goto(url + '#/proposals/new/d2')
await p.waitForSelector('.form')
await p.click('.actions .btn')
await p.waitForSelector('.pick-row')
const picks = await p.$$('.pick-row')
await picks[1].click()
await picks[7].click()
await p.click('.sheet-head .link-btn')
await p.click('button[type=submit]')
await p.waitForSelector('.status-line')
const created = await p.$eval('.topbar h1', (e) => e.textContent)
await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Mark as sent'))?.click())
await wait(300)
const statusAfterSend = await p.$eval('.badge', (e) => e.textContent)

// Customer: open the link, sign, accept.
const token = await p.evaluate(() => document.querySelector('.link-box').textContent.split('#/p/')[1])
await p.goto(url + '#/p/' + token)
await p.waitForSelector('canvas')
await p.type('input[autocomplete=name]', 'Priya Shah')
await p.$eval('canvas', (el) => el.scrollIntoView({ block: 'center' }))
const box = await (await p.$('canvas')).boundingBox()
await p.mouse.move(box.x + 30, box.y + 80)
await p.mouse.down()
for (let i = 0; i < 12; i++) await p.mouse.move(box.x + 30 + i * 18, box.y + 80 + (i % 2 ? -25 : 25))
await p.mouse.up()
await p.click('.check input')
await p.click('.accept .btn.primary')
await p.waitForSelector('.answer.ok')
const answer = await p.$eval('.answer.ok h2', (e) => e.textContent)
await p.screenshot({ path: '/tmp/shots/signed.png' })

const db = await p.evaluate(() => JSON.parse(localStorage.getItem('simplecrm.db.v1')))
const prop = db.proposals.find((x) => x.publicToken === token)
console.log(JSON.stringify({
  created, statusAfterSend, answer, status: prop.status, number: prop.number, signer: prop.signerName,
  hasSignature: prop.signature?.startsWith('data:image/png'), lines: prop.lines.map((l) => l.description),
  dealStage: db.deals.find((d) => d.id === 'd2').stage, errors,
}, null, 1))
await b.close()
