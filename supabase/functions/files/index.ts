// SimpleCRM files: lets a customer open a document attached to their proposal (a color chart,
// a product sheet...) from their proposal link, without an account.
// Deploy: Supabase dashboard > Edge Functions > Deploy a new function > Via editor, name it files,
// paste this whole file, Deploy. Then turn OFF "Verify JWT" for it (customers aren't signed in).
// It only opens documents attached to a proposal the customer's link can already see, and each
// link it hands out works for 10 minutes.
//
// GET /functions/v1/files/proposal/<proposal link token>/<document id>
import { createClient } from 'npm:@supabase/supabase-js@2'

function firstKey(name: string): string | undefined {
  try {
    const map = JSON.parse(Deno.env.get(name) ?? '{}') as Record<string, string>
    return map.default ?? Object.values(map)[0]
  } catch { return undefined }
}
const admin = createClient(Deno.env.get('SUPABASE_URL')!, firstKey('SUPABASE_SECRET_KEYS') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } })

const page = (text: string, status: number) =>
  new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' } })

Deno.serve(async (req) => {
  if (req.method !== 'GET') return page('Use GET', 405)
  const m = new URL(req.url).pathname.match(/\/proposal\/([\w-]{20,100})\/([0-9a-f-]{36})$/)
  if (!m) return page('Not found', 404)
  const { data, error } = await admin.rpc('public_attachment_path', { token: m[1], document_id: m[2] })
  const doc = (data as { storage_path: string; name: string }[] | null)?.[0]
  if (error || !doc) return page('This document is no longer available. Ask the company for a new link.', 404)
  const { data: signed, error: signError } = await admin.storage.from('company-files')
    .createSignedUrl(doc.storage_path, 600, { download: false })
  if (signError || !signed) return page('Could not open the document. Try again in a minute.', 500)
  return Response.redirect(signed.signedUrl, 302)
})
