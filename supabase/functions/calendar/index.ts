// SimpleCRM calendar: Apple Calendar subscribe links and Google Calendar sync.
// Deploy: Supabase dashboard > Edge Functions > Deploy a new function > Via editor, name it calendar,
// paste this whole file, Deploy. Then turn OFF "Verify JWT" for it: calendar apps and Google call it
// without a SimpleCRM login. The parts that change anything check the person's login themselves.
//
// Secrets (Edge Functions > Secrets), for Google Calendar (docs/CALENDARS.md):
//   GOOGLE_CLIENT_ID      from Google Cloud > APIs & Services > Credentials
//   GOOGLE_CLIENT_SECRET  same place
//   APP_URL               the app's web address, e.g. https://simplecrm-xxxx.vercel.app
//
// Paths (after /functions/v1/calendar):
//   GET  /feed/<token>.ics               every appointment, for a calendar app to subscribe to
//   GET  /event/<token>/<id>.ics         one appointment, to add to a phone's calendar
//   POST /google/start                   (signed in, owner or admin) gives the Google sign-in address
//   GET  /google/callback                Google comes back here after the owner allows access
//   POST /google/disconnect              (signed in, owner or admin)
//   POST /google/resync                  (signed in, owner or admin) copies everything again
//   POST /sync                           (the database) copies queued changes to Google
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

function firstKey(name: string): string | undefined {
  try {
    const map = JSON.parse(Deno.env.get(name) ?? '{}') as Record<string, string>
    return map.default ?? Object.values(map)[0]
  } catch { return undefined }
}
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const ANON = firstKey('SUPABASE_PUBLISHABLE_KEYS') ?? Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE = firstKey('SUPABASE_SECRET_KEYS') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } })
const CALLBACK = `${SUPABASE_URL}/functions/v1/calendar/google/callback`
const SCOPES = 'openid email https://www.googleapis.com/auth/calendar.app.created'

const KIND: Record<string, string> = { inspection: 'Roof inspection', estimate: 'Estimate', job: 'Job', follow_up: 'Follow-up', other: 'Appointment' }

// ---------------------------------------------------------------------------
// Calendar files (.ics)
// ---------------------------------------------------------------------------

type FeedEvent = {
  id: string; title: string; kind: string; start_at: string; duration_min: number; location: string | null; notes: string | null
  customer: string | null; customer_phone: string | null; company: string; time_zone: string
}

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
/** Calendar files keep lines to 75 bytes; longer ones continue on the next line after a space. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line
  const out: string[] = []
  let cur = ''
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = '' }
    cur += ch
  }
  out.push(cur)
  return out.join('\r\n ')
}
function details(e: Pick<FeedEvent, 'customer' | 'customer_phone' | 'notes'>, link?: string) {
  return [e.customer && `Customer: ${e.customer}`, e.customer_phone && `Phone: ${e.customer_phone}`, e.notes, link && `Open in SimpleCRM: ${link}`]
    .filter(Boolean).join('\n')
}
function ics(name: string, events: FeedEvent[], appUrl?: string): string {
  const now = icsTime(new Date())
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SimpleCRM//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ]
  for (const e of events) {
    const start = new Date(e.start_at)
    const end = new Date(start.getTime() + e.duration_min * 60_000)
    lines.push('BEGIN:VEVENT', `UID:${e.id}@simplecrm`, `DTSTAMP:${now}`, `DTSTART:${icsTime(start)}`, `DTEND:${icsTime(end)}`,
      `SUMMARY:${icsText(`${KIND[e.kind] ?? 'Appointment'}: ${e.title}`)}`)
    if (e.location) lines.push(`LOCATION:${icsText(e.location)}`)
    const link = appUrl ? `${appUrl.replace(/\/*$/, '/')}#/calendar/${e.id}` : undefined
    const d = details(e, link)
    if (d) lines.push(`DESCRIPTION:${icsText(d)}`)
    if (link) lines.push(`URL:${link}`)
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
async function feed(token: string, only?: string): Promise<Response> {
  const { data, error } = await admin.rpc('calendar_feed_events', { feed_token: token })
  if (error) return new Response('Calendar unavailable', { status: 500 })
  let events = (data ?? []) as FeedEvent[]
  if (only) events = events.filter((e) => e.id === only)
  if (!events.length && only) return new Response('Not found', { status: 404 })
  const company = events[0]?.company ?? 'SimpleCRM'
  return new Response(ics(only ? events[0].title : `${company} jobs`, events, Deno.env.get('APP_URL')), {
    headers: {
      ...cors,
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="${only ? 'appointment' : 'simplecrm'}.ics"`,
      'Cache-Control': 'no-store',
    },
  })
}

// ---------------------------------------------------------------------------
// Signed-in requests from the app
// ---------------------------------------------------------------------------

/** The signed-in owner or admin making this request, with their company. */
async function settingsUser(req: Request): Promise<{ sb: SupabaseClient; userId: string; org: string } | Response> {
  const auth = req.headers.get('Authorization') ?? ''
  const sb = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } })
  const { data } = await sb.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!data?.user) return json({ error: 'Please sign in again.' }, 401)
  const { data: m } = await sb.from('memberships').select('org_id').eq('user_id', data.user.id).maybeSingle()
  if (!m) return json({ error: 'You are not on a team.' }, 403)
  const { data: ok } = await sb.rpc('can', { org: m.org_id, perm: 'settings' })
  if (!ok) return json({ error: 'Only owners and admins can connect calendars.' }, 403)
  return { sb, userId: data.user.id, org: m.org_id as string }
}

// ---------------------------------------------------------------------------
// Google sign-in (OAuth)
// ---------------------------------------------------------------------------

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
async function hmac(text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(Deno.env.get('GOOGLE_CLIENT_SECRET')!),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))))
}
/** The state Google hands back: who started connecting, signed so it can't be forged. */
async function makeState(org: string, user: string) {
  const body = b64url(new TextEncoder().encode(JSON.stringify({ o: org, u: user, t: Date.now() })))
  return `${body}.${await hmac(body)}`
}
async function readState(state: string): Promise<{ o: string; u: string } | null> {
  const [body, sig] = state.split('.')
  if (!body || !sig || sig !== (await hmac(body))) return null
  const s = JSON.parse(new TextDecoder().decode(fromB64url(body))) as { o: string; u: string; t: number }
  return Date.now() - s.t < 20 * 60_000 ? s : null
}

const back = (path: string) => Response.redirect(`${(Deno.env.get('APP_URL') ?? '').replace(/\/*$/, '/')}#/settings/calendar/${path}`, 302)

async function googleCallback(url: URL): Promise<Response> {
  if (!Deno.env.get('APP_URL')) return new Response('Add the APP_URL secret to the calendar function.', { status: 500 })
  const state = await readState(url.searchParams.get('state') ?? '')
  if (!state) return back('error/' + encodeURIComponent('The Google sign-in expired. Try again.'))
  const code = url.searchParams.get('code')
  if (!code) return back('error/' + encodeURIComponent('Google access was not allowed.'))

  // Still an owner or admin of that company?
  const { data: m } = await admin.from('memberships').select('role').eq('org_id', state.o).eq('user_id', state.u).maybeSingle()
  if (!m || !['owner', 'admin'].includes(m.role)) return back('error/' + encodeURIComponent('Only owners and admins can connect calendars.'))

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: Deno.env.get('GOOGLE_CLIENT_ID')!, client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET')!,
      redirect_uri: CALLBACK, grant_type: 'authorization_code',
    }),
  })
  const tok = await res.json() as { access_token?: string; refresh_token?: string; id_token?: string; error_description?: string }
  if (!tok.access_token || !tok.refresh_token) return back('error/' + encodeURIComponent(tok.error_description ?? 'Google did not give access. Try again.'))
  const email = tok.id_token ? (JSON.parse(new TextDecoder().decode(fromB64url(tok.id_token.split('.')[1]))) as { email?: string }).email : undefined

  const { data: org } = await admin.from('organizations').select('name, time_zone').eq('id', state.o).single()
  const name = `${org?.name ?? 'Company'} (SimpleCRM)`
  const cal = await fetch('https://www.googleapis.com/calendar/v3/calendars', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ summary: name, description: 'Appointments and jobs from SimpleCRM. Changes made here are not copied back.', timeZone: org?.time_zone ?? 'America/New_York' }),
  })
  const calendar = await cal.json() as { id?: string; error?: { message?: string } }
  if (!calendar.id) return back('error/' + encodeURIComponent(calendar.error?.message ?? 'Could not create the calendar in Google.'))

  await admin.from('google_calendar_tokens').upsert({ org_id: state.o, refresh_token: tok.refresh_token })
  const { error } = await admin.from('google_calendar_links').upsert({
    org_id: state.o, google_email: email ?? 'Google account', calendar_id: calendar.id, calendar_name: name,
    connected_by: state.u, connected_at: new Date().toISOString(), last_error: null, last_error_at: null,
  })
  if (error) return back('error/' + encodeURIComponent(error.message))
  await admin.rpc('queue_all_calendar_sync', { org: state.o })
  await sync()
  return back('connected')
}

// ---------------------------------------------------------------------------
// Copying changes to Google
// ---------------------------------------------------------------------------

type Item = {
  appointment_id: string; org_id: string; calendar_id: string; refresh_token: string; time_zone: string; in_sync: boolean
  title: string | null; kind: string | null; start_at: string | null; duration_min: number | null; location: string | null
  notes: string | null; customer: string | null; customer_phone: string | null
}

/** Google event ids use the letters a-v and digits; this one is made from the appointment's id. */
const eventId = (id: string) => 'crm' + Array.from(new TextEncoder().encode(id), (b) => b.toString(16).padStart(2, '0')).join('')

async function accessToken(refresh: string): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: Deno.env.get('GOOGLE_CLIENT_ID')!, client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET')!, refresh_token: refresh, grant_type: 'refresh_token' }),
  })
  const tok = await res.json() as { access_token?: string; error?: string }
  if (tok.access_token) return tok.access_token
  throw new Error(tok.error === 'invalid_grant'
    ? 'Google access was removed or expired. Connect Google Calendar again in Settings > Calendar.'
    : `Google sign-in failed (${tok.error ?? res.status})`)
}

async function syncOne(i: Item, token: string): Promise<void> {
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(i.calendar_id)}/events`
  const id = eventId(i.appointment_id)
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  if (!i.in_sync) {
    const res = await fetch(`${base}/${id}`, { method: 'DELETE', headers })
    if (res.ok || res.status === 404 || res.status === 410) return
    throw new Error(`Google: ${res.status} ${await res.text()}`)
  }
  const start = new Date(i.start_at!)
  const end = new Date(start.getTime() + (i.duration_min ?? 60) * 60_000)
  const appUrl = Deno.env.get('APP_URL')
  const event = {
    id, status: 'confirmed',
    summary: `${KIND[i.kind ?? ''] ?? 'Appointment'}: ${i.title}`,
    location: i.location ?? undefined,
    description: details(i, appUrl ? `${appUrl.replace(/\/*$/, '/')}#/calendar/${i.appointment_id}` : undefined) || undefined,
    start: { dateTime: start.toISOString(), timeZone: i.time_zone },
    end: { dateTime: end.toISOString(), timeZone: i.time_zone },
    extendedProperties: { private: { simplecrmId: i.appointment_id } },
  }
  let res = await fetch(`${base}/${id}`, { method: 'PUT', headers, body: JSON.stringify(event) })
  if (res.status === 404) res = await fetch(base, { method: 'POST', headers, body: JSON.stringify(event) })
  if (!res.ok) throw new Error(`Google: ${res.status} ${await res.text()}`)
}

async function sync(): Promise<{ done: number; failed: number }> {
  let done = 0, failed = 0
  for (let round = 0; round < 10; round++) {
    const { data, error } = await admin.rpc('claim_calendar_sync')
    if (error) throw new Error(error.message)
    const items = (data ?? []) as Item[]
    if (!items.length) break
    const byOrg = Map.groupBy(items, (i) => i.org_id)
    for (const [org, list] of byOrg) {
      let token: string
      try {
        token = await accessToken(list[0].refresh_token)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        await admin.from('google_calendar_links').update({ last_error: msg, last_error_at: new Date().toISOString() }).eq('org_id', org)
        for (const i of list) await fail(i, msg)
        failed += list.length
        continue
      }
      let lastError: string | null = null
      for (const i of list) {
        try {
          await syncOne(i, token)
          await admin.from('calendar_sync_queue').delete().eq('appointment_id', i.appointment_id).not('claimed_at', 'is', null)
          done++
        } catch (e) {
          lastError = e instanceof Error ? e.message : String(e)
          await fail(i, lastError)
          failed++
        }
      }
      await admin.from('google_calendar_links').update(lastError
        ? { last_error: lastError.slice(0, 500), last_error_at: new Date().toISOString() }
        : { last_synced_at: new Date().toISOString(), last_error: null, last_error_at: null }).eq('org_id', org)
    }
  }
  return { done, failed }
}
async function fail(i: Item, msg: string) {
  const { data } = await admin.from('calendar_sync_queue').select('attempts').eq('appointment_id', i.appointment_id).maybeSingle()
  await admin.from('calendar_sync_queue')
    .update({ claimed_at: null, attempts: (data?.attempts ?? 0) + 1, last_error: msg.slice(0, 500) })
    .eq('appointment_id', i.appointment_id)
}

// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const url = new URL(req.url)
  const path = url.pathname.replace(/^.*?\/calendar(?=\/|$)/, '')

  let m = path.match(/^\/feed\/([0-9a-f]{48})\.ics$/)
  if (m && req.method === 'GET') return feed(m[1])
  m = path.match(/^\/event\/([0-9a-f]{48})\/([\w-]{1,64})\.ics$/)
  if (m && req.method === 'GET') return feed(m[1], m[2])

  if (path === '/google/callback' && req.method === 'GET') return googleCallback(url)

  if (path === '/sync' && req.method === 'POST') {
    try { return json(await sync()) } catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 500) }
  }

  if (req.method === 'POST' && path.startsWith('/google/')) {
    const who = await settingsUser(req)
    if (who instanceof Response) return who
    if (path === '/google/start') {
      if (!Deno.env.get('GOOGLE_CLIENT_ID') || !Deno.env.get('GOOGLE_CLIENT_SECRET') || !Deno.env.get('APP_URL')) {
        return json({ error: 'Google Calendar isn\'t set up on the server yet. See docs/CALENDARS.md.' }, 500)
      }
      const q = new URLSearchParams({
        client_id: Deno.env.get('GOOGLE_CLIENT_ID')!, redirect_uri: CALLBACK, response_type: 'code', scope: SCOPES,
        access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: await makeState(who.org, who.userId),
      })
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` })
    }
    if (path === '/google/disconnect') {
      const { data: t } = await admin.from('google_calendar_tokens').select('refresh_token').eq('org_id', who.org).maybeSingle()
      if (t) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t.refresh_token)}`, { method: 'POST' }).catch(() => undefined)
      const { error } = await who.sb.rpc('disconnect_google_calendar', { org: who.org })
      return error ? json({ error: error.message }, 400) : json({ ok: true })
    }
    if (path === '/google/resync') {
      await admin.rpc('queue_all_calendar_sync', { org: who.org })
      try { return json(await sync()) } catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 500) }
    }
  }
  return json({ error: 'Not found' }, 404)
})
