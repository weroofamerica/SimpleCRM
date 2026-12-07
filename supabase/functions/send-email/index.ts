// SimpleCRM send-email: sends an email from the company's own address and records it.
// Deploy: Supabase dashboard > Edge Functions > Deploy a new function > Via editor, name it send-email,
// paste this whole file, Deploy. It needs no settings: Supabase provides the URL and keys.
//
// Request body (from the signed-in app):
//   { kind: 'test' }                                   sends a test email to the company's own address
//   { kind: 'invite', inviteId: '...', appUrl: '...' } emails a team invite link
import { createClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6.9.16'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner', admin: 'Admin', office_manager: 'Office manager', sales_manager: 'Sales manager',
  salesperson: 'Salesperson', production_manager: 'Production manager', crew_lead: 'Crew lead',
  crew_member: 'Crew member', bookkeeper: 'Bookkeeper', subcontractor: 'Subcontractor',
}

/** Turns mail-server errors into something an owner can act on. */
function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  if (/535|534|Username and Password not accepted|Invalid login|BadCredentials/i.test(m))
    return 'Google rejected the email login. Check the address and create a new app password, then connect again.'
  if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND|timed out/i.test(m)) return 'Could not reach the mail server. Try again in a minute.'
  return m
}

/** Supabase provides the new keys as a JSON map ({"default": "sb_..."}); older projects only have the legacy ones. */
function firstKey(name: string): string | undefined {
  try {
    const map = JSON.parse(Deno.env.get(name) ?? '{}') as Record<string, string>
    return map.default ?? Object.values(map)[0]
  } catch { return undefined }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Use POST' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anon = firstKey('SUPABASE_PUBLISHABLE_KEYS') ?? Deno.env.get('SUPABASE_ANON_KEY')!
  const service = firstKey('SUPABASE_SECRET_KEYS') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const auth = req.headers.get('Authorization') ?? ''

  // Who is asking, using their own login (row-level security applies).
  const asUser = createClient(url, anon, { global: { headers: { Authorization: auth } } })
  const { data: userData } = await asUser.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  const user = userData?.user
  if (!user) return reply({ error: 'Please sign in again.' }, 401)
  const { data: membership } = await asUser.from('memberships').select('org_id, organizations(name)').eq('user_id', user.id).maybeSingle()
  if (!membership) return reply({ error: 'You are not on a team.' }, 403)
  const org = membership.org_id as string
  const company = (membership.organizations as unknown as { name: string } | null)?.name ?? 'Your company'

  let body: { kind?: string; inviteId?: string; appUrl?: string }
  try { body = await req.json() } catch { return reply({ error: 'Bad request' }, 400) }

  // The server key reads the password and writes the record. Nothing else uses it.
  const admin = createClient(url, service, { auth: { persistSession: false } })
  const { data: account } = await admin.from('email_accounts').select('*').eq('org_id', org).maybeSingle()
  const { data: secret } = await admin.from('email_secrets').select('password').eq('org_id', org).maybeSingle()
  if (!account || !secret) return reply({ error: 'Connect your company email first: Settings > Email.' }, 400)

  let to: string, subject: string, text: string, inviteId: string | null = null
  if (body.kind === 'test') {
    const { data: ok } = await asUser.rpc('can', { org, perm: 'settings' })
    if (!ok) return reply({ error: 'Only owners and admins can send a test email.' }, 403)
    to = account.from_email
    subject = 'SimpleCRM test email'
    text = `This is a test from SimpleCRM. Emails to your team and customers will come from ${account.from_email}.`
  } else if (body.kind === 'invite') {
    const { data: ok } = await asUser.rpc('can', { org, perm: 'team' })
    if (!ok) return reply({ error: 'Only owners and admins can send invites.' }, 403)
    const { data: invite } = await admin.from('invites').select('*').eq('id', body.inviteId ?? '').eq('org_id', org).maybeSingle()
    if (!invite || invite.accepted_at || invite.revoked_at || new Date(invite.expires_at) < new Date())
      return reply({ error: 'That invite is no longer open. Create a new one.' }, 400)
    const base = (Deno.env.get('APP_URL') ?? body.appUrl ?? '').replace(/[#?].*$/, '').replace(/\/+$/, '')
    if (!/^https?:\/\//.test(base)) return reply({ error: 'Missing app address' }, 400)
    const link = `${base}/#/invite/${invite.token}`
    to = invite.email
    inviteId = invite.id
    subject = `Join ${company} on SimpleCRM`
    text = [
      `Hi,`,
      ``,
      `${account.from_name} invited you to join ${company} on SimpleCRM as ${ROLE_LABELS[invite.role] ?? invite.role}.`,
      ``,
      `Tap this link and create your account with this email address (${invite.email}):`,
      link,
      ``,
      `The link works once and expires on ${new Date(invite.expires_at).toLocaleDateString('en-US', { dateStyle: 'long' })}.`,
      ``,
      `${account.from_name}`,
    ].join('\n')
  } else {
    return reply({ error: 'Unknown email type' }, 400)
  }

  let status: 'sent' | 'failed' = 'sent', error: string | null = null
  try {
    const transport = nodemailer.createTransport({
      host: account.smtp_host, port: account.smtp_port, secure: account.smtp_port === 465,
      auth: { user: account.from_email, pass: secret.password },
    })
    await transport.sendMail({ from: { name: account.from_name, address: account.from_email }, to, subject, text })
  } catch (e) {
    status = 'failed'
    error = friendly(e)
  }

  await admin.from('messages').insert({
    org_id: org, channel: 'email', kind: body.kind, from_address: account.from_email, to_address: to,
    to_email: to.toLowerCase(), invite_id: inviteId, subject, body: text, status, error,
    sent_by: user.id, sent_by_email: user.email,
  })
  await admin.from('email_accounts').update(status === 'sent'
    ? { last_error: null, last_error_at: null }
    : { last_error: error, last_error_at: new Date().toISOString() }).eq('org_id', org)

  return status === 'sent' ? reply({ ok: true, to }) : reply({ error }, 502)
})
