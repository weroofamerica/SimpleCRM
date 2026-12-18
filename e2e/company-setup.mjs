// Guided setup, brand colors, logo, documents, proposal attachments and "Add to my calendar", in preview mode
// (no server: files are kept in the browser).
// Build first: npx vite build --mode single --outDir dist-preview
// Usage: node e2e/company-setup.mjs /abs/path/to/dist-preview [screenshot dir]
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')

const dir = process.argv[2]
const shots = process.argv[3]
const fail = (msg) => { throw new Error(msg) }
const server = createServer((req, res) => {
  try { res.end(readFileSync(join(dir, 'index.html'))) } catch { res.statusCode = 404; res.end() }
}).listen(0)
const url = `http://127.0.0.1:${server.address().port}/`

const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true })
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const shot = async (n) => shots && p.screenshot({ path: `${shots}/${n}.png`, fullPage: true })

// A new company: setup not done yet. The owner lands in the guided setup.
await p.goto(url)
await p.evaluate(() => {
  const db = JSON.parse(localStorage.getItem('simplecrm.db.v1') ?? 'null')
  if (db) { db.settings.setupDone = false; localStorage.setItem('simplecrm.db.v1', JSON.stringify(db)) }
})
await p.reload()
if (!(await p.getByText('Step 1 of 6').isVisible())) {
  // First visit saved nothing yet: open the wizard directly.
  await p.goto(url + '#/setup')
}
await p.getByText('Step 1 of 6').waitFor()

// 1. Company details
await p.getByLabel('Company name').fill('Summit Roofing Co')
await p.getByLabel('Phone').fill('(555) 555-0142')
await p.getByLabel('Website').fill('summitroofing.example')
await p.getByLabel('Business address').fill('12 Ridge Rd, Denver, CO 80202')
await p.getByLabel('Contractor license number').fill('RC-88123')
await p.getByLabel('Time zone (for calendar events)').selectOption('America/Denver')
await shot('setup-1-company')
await p.getByRole('button', { name: 'Next' }).click()

// 2. Colors: a chart swatch for the main color, a typed hex code for the accent
await p.getByText('Step 2 of 6').waitFor()
await p.getByRole('radio', { name: '#15803d' }).click()
await p.getByRole('button', { name: /Accent color/ }).click()
await p.getByLabel('Hex code').fill('facc15')
await p.waitForTimeout(800)
const bar = await p.locator('.topbar').evaluate((e) => getComputedStyle(e).backgroundColor)
if (bar !== 'rgb(21, 128, 61)') fail(`top bar should be the new green, is ${bar}`)
const fabText = await p.locator('.bp-fab').evaluate((e) => getComputedStyle(e).color)
if (fabText !== 'rgb(17, 17, 17)') fail(`text on the yellow accent should be dark, is ${fabText}`)
await shot('setup-2-colors')
await p.getByRole('button', { name: 'Next' }).click()

// 3. Logo and photos
await p.getByText('Step 3 of 6').waitFor()
await p.locator('.logo-picker input[type=file]').setInputFiles(join(process.cwd(), 'public/icons/icon-192.png'))
await p.locator('.logo-box img').waitFor()
await p.locator('.form input[type=file]').setInputFiles({ name: 'finished-job.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) })
await p.getByText('finished-job', { exact: true }).waitFor()
await shot('setup-3-logo')
await p.getByRole('button', { name: 'Next' }).click()

// 4. Documents: a contract and a color chart
await p.getByText('Step 4 of 6').waitFor()
const pdf = (title) => Buffer.from(`%PDF-1.4\n% ${title}\n%%EOF\n`)
await p.locator('.form input[type=file]').setInputFiles({ name: 'Customer_contract.pdf', mimeType: 'application/pdf', buffer: pdf('contract') })
await p.getByText('Customer contract', { exact: true }).waitFor()
await p.getByLabel('What are you uploading?').selectOption('color_chart')
await p.locator('.form input[type=file]').setInputFiles({ name: 'Shingle colors.pdf', mimeType: 'application/pdf', buffer: pdf('colors') })
await p.getByText('Shingle colors', { exact: true }).waitFor()
await shot('setup-4-documents')
await p.getByRole('button', { name: 'Next' }).click()

// 5. Calendars (preview explains they need the full version)
await p.getByText('Step 5 of 6').waitFor()
await p.getByText('Google Calendar connects once you\'re signed in').waitFor()
await shot('setup-5-calendars')
await p.getByRole('button', { name: 'Next' }).click()

// 6. Done
await p.getByText('Step 6 of 6').waitFor()
await p.getByText('3 documents').waitFor() // 2 documents and the photo
await shot('setup-6-done')
await p.getByRole('button', { name: 'Start using SimpleCRM' }).click()
await p.waitForFunction(() => location.hash === '#/')
await p.locator('.topbar-logo').waitFor()
if (!(await p.locator('.topbar h1').textContent()).includes('Summit Roofing Co')) fail('home should show the new company name')

// Reloading keeps setup finished, the colors and the files.
await p.reload()
await p.locator('.stats').waitFor()

// Attach the color chart to the sample proposal.
await p.goto(url + '#/proposals/p1/edit')
await p.getByText('Documents for the customer').waitFor()
await p.getByRole('checkbox', { name: /Shingle colors/ }).check()
await p.getByRole('button', { name: 'Save proposal' }).click()
await p.waitForFunction(() => location.hash !== '#/proposals/p1/edit')
await p.goto(url + '#/proposals/p1')
await p.getByText('Included documents').waitFor()
await p.getByText('License #RC-88123').waitFor()

// Customer view: company logo, contact details, and the document opens.
await p.goto(url + '#/p/sampletoken1001')
await p.locator('.doc-logo').waitFor()
await p.getByText(/\(555\) 555-0142 · .* · summitroofing\.example/).waitFor()
// Record where the new tab goes (headless Chrome downloads PDFs instead of showing them).
await p.evaluate(() => {
  window.__opened = []
  window.open = () => { const w = { close() {}, location: { set href(u) { window.__opened.push(u) } } }; return w }
})
await p.getByRole('button', { name: /Shingle colors/ }).click()
await p.waitForFunction(() => window.__opened.length > 0)
const opened = await p.evaluate(() => window.__opened[0])
if (!opened.startsWith('blob:')) fail(`document should open from this device, opened ${opened}`)
await shot('customer-view')

// A signed proposal keeps its documents: they can't be deleted from the library.
await p.evaluate(() => {
  const db = JSON.parse(localStorage.getItem('simplecrm.db.v1'))
  db.proposals[0].status = 'accepted'
  localStorage.setItem('simplecrm.db.v1', JSON.stringify(db))
})
await p.goto(url + '#/settings/documents')
await p.reload()
const row = p.locator('li', { hasText: 'Shingle colors' })
await row.getByRole('button', { name: 'Edit' }).click()
await row.getByRole('button', { name: 'Delete document' }).click()
await row.getByRole('button', { name: 'Tap again to delete for good' }).click()
await row.getByText(/Signed proposal #1001 includes this document/).waitFor()

// Unused documents can be deleted.
const c = p.locator('li', { hasText: 'Customer contract' })
await c.getByRole('button', { name: 'Edit' }).click()
await c.getByRole('button', { name: 'Delete document' }).click()
await c.getByRole('button', { name: 'Tap again to delete for good' }).click()
await p.getByText('Customer contract', { exact: true }).waitFor({ state: 'detached' })

// "Add to my calendar" on an appointment downloads a calendar file.
const appt = await p.evaluate(() => JSON.parse(localStorage.getItem('simplecrm.db.v1')).appointments[0].id)
await p.goto(url + `#/calendar/${appt}`)
const dl = p.waitForEvent('download')
await p.getByRole('button', { name: /Add to my calendar/ }).click()
const ics = readFileSync(await (await dl).path(), 'utf8')
if (!ics.includes('BEGIN:VEVENT') || !ics.includes('DTSTART:')) fail('calendar file is missing its event')

// Settings shows the new sections.
await p.goto(url + '#/settings')
for (const t of ['Company details', 'Logo and colors', 'Documents', 'Calendars', 'Guided setup']) await p.getByText(t, { exact: true }).waitFor()
await shot('settings')

if (errors.length) fail('page errors: ' + errors.join('; '))
console.log('Company setup checks passed: setup steps, colors, logo, documents, attachments, customer view, calendar file')
await b.close()
server.close()
