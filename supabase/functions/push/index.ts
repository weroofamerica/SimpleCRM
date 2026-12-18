// SimpleCRM push: sends iPhone notifications for new leads, jobs sold and jobs scheduled.
// Deploy: Supabase dashboard > Edge Functions > Deploy a new function > Via editor, name it push,
// paste this whole file, Deploy. Then turn OFF "Verify JWT" for it (the database calls it without a login).
// That is safe: a call only delivers notifications the database itself recorded (see
// supabase/migrations/0006_push_and_account_deletion.sql), each one once.
//
// Secrets (Edge Functions > Secrets), from your Apple push key (docs/IPHONE.md):
//   APNS_KEY_ID       the key's 10-character Key ID
//   APNS_TEAM_ID      your Apple Team ID
//   APNS_PRIVATE_KEY  the whole contents of the AuthKey_XXXXXXXXXX.p8 file
//   APNS_BUNDLE_ID    com.roofingamerica.simplecrm
import { createClient } from 'npm:@supabase/supabase-js@2'

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function firstKey(name: string): string | undefined {
  try {
    const map = JSON.parse(Deno.env.get(name) ?? '{}') as Record<string, string>
    return map.default ?? Object.values(map)[0]
  } catch { return undefined }
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Apple's sign-in for push: a short token signed with the .p8 key (ES256). Apple accepts one for up to an hour. */
let cached: { jwt: string; at: number } | null = null
async function appleToken(keyId: string, teamId: string, p8: string): Promise<string> {
  if (cached && Date.now() - cached.at < 40 * 60_000) return cached.jwt
  const der = Uint8Array.from(atob(p8.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const enc = new TextEncoder()
  const head = b64url(enc.encode(JSON.stringify({ alg: 'ES256', kid: keyId })))
  const claims = b64url(enc.encode(JSON.stringify({ iss: teamId, iat: Math.floor(Date.now() / 1000) })))
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`)))
  cached = { jwt: `${head}.${claims}.${b64url(sig)}`, at: Date.now() }
  return cached.jwt
}

type Delivery = { event_id: number; token: string; title: string; body: string; path: string }

/** Sends one notification. App Store and TestFlight apps use Apple's live server; a phone built for testing uses the sandbox. */
async function send(d: Delivery, jwt: string, topic: string): Promise<'ok' | 'gone' | string> {
  const payload = JSON.stringify({
    aps: { alert: { title: d.title, body: d.body }, sound: 'default' },
    path: d.path,
  })
  let last = ''
  for (const host of ['api.push.apple.com', 'api.sandbox.push.apple.com']) {
    const res = await fetch(`https://${host}/3/device/${d.token}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${jwt}`,
        'apns-topic': topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'content-type': 'application/json',
      },
      body: payload,
    })
    if (res.ok) return 'ok'
    const reason = ((await res.json().catch(() => ({}))) as { reason?: string }).reason ?? String(res.status)
    // A phone from a test build is unknown to the live server: try the sandbox before giving up.
    if (reason === 'BadDeviceToken' && host === 'api.push.apple.com') { last = reason; continue }
    if (res.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') return 'gone'
    return reason
  }
  return last
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'Use POST' }, 405)
  const keyId = Deno.env.get('APNS_KEY_ID')
  const teamId = Deno.env.get('APNS_TEAM_ID')
  const p8 = Deno.env.get('APNS_PRIVATE_KEY')
  const topic = Deno.env.get('APNS_BUNDLE_ID') ?? 'com.roofingamerica.simplecrm'
  if (!keyId || !teamId || !p8) return reply({ error: 'Add the APNS_KEY_ID, APNS_TEAM_ID and APNS_PRIVATE_KEY secrets first.' }, 500)

  const url = Deno.env.get('SUPABASE_URL')!
  const service = firstKey('SUPABASE_SECRET_KEYS') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin = createClient(url, service, { auth: { persistSession: false } })

  const { data, error } = await admin.rpc('claim_push_deliveries')
  if (error) return reply({ error: error.message }, 500)
  const deliveries = (data ?? []) as Delivery[]
  if (!deliveries.length) return reply({ sent: 0 })

  const jwt = await appleToken(keyId, teamId, p8)
  const results = await Promise.all(deliveries.map(async (d) => ({ d, r: await send(d, jwt, topic).catch((e) => String(e)) })))
  const gone = results.filter((x) => x.r === 'gone').map((x) => x.d.token)
  if (gone.length) await admin.from('push_devices').delete().in('token', gone)
  const failed = results.filter((x) => x.r !== 'ok' && x.r !== 'gone')
  for (const f of failed) console.error(`push to ...${f.d.token.slice(-6)} failed: ${f.r}`)
  return reply({ sent: results.length - failed.length - gone.length, removed: gone.length, failed: failed.length })
})
