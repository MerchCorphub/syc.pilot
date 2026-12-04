// Optional sign-in to keep My Banana points: the shopper gives an email, we send a 6-digit code, and a correct code
// links this phone to one points account (all linked phones share one balance).
//   {action:'send',   email, device}        -> emails a code (15 minutes; 3 per email an hour, 5 per phone an hour)
//   {action:'verify', email, device, code}  -> links the phone; 5 tries per code
// Called without a sign-in (shoppers have none), so it checks the phone exists and does its own limits.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function sha(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let body: { action?: string; email?: string; device?: string; code?: string };
  try { body = await req.json(); } catch { return json({ ok: false, message: 'Bad request.' }, 400); }
  const email = String(body.email || '').trim().toLowerCase();
  const device = String(body.device || '');
  if (!EMAIL.test(email) || email.length > 160) return json({ ok: false, message: 'Check the email address.' });
  if (!UUID.test(device)) return json({ ok: false, message: 'Open My Banana again and try once more.' });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: dev } = await db.from('devices').select('id').eq('id', device).maybeSingle();
  if (!dev) return json({ ok: false, message: 'Open My Banana again and try once more.' });
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();

  if (body.action === 'send') {
    const [{ count: byEmail }, { count: byDevice }] = await Promise.all([
      db.from('points_codes').select('id', { count: 'exact', head: true }).eq('email', email).gte('created_at', hourAgo),
      db.from('points_codes').select('id', { count: 'exact', head: true }).eq('device_id', device).gte('created_at', hourAgo)]);
    if ((byEmail ?? 0) >= 3 || (byDevice ?? 0) >= 5) return json({ ok: false, message: 'Too many codes asked for. Try again in an hour.' });
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    const { error } = await db.from('points_codes').insert({ email, device_id: device, code_hash: await sha(email + ':' + device + ':' + code),
      expires_at: new Date(Date.now() + 15 * 60_000).toISOString() });
    if (error) return json({ ok: false, message: 'Could not send a code right now.' });
    const key = Deno.env.get('RESEND_API_KEY');
    if (!key) return json({ ok: false, message: 'Email is not set up yet.' });
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: Deno.env.get('NOTIFY_FROM') ?? 'My Banana <notification@mybanana.app>', reply_to: Deno.env.get('NOTIFY_REPLY_TO') ?? 'support@mybanana.app',
        to: [email], subject: `Your My Banana code: ${code}`,
        text: [`Your My Banana code is ${code}`, '', 'Enter it in the app within 15 minutes to keep your points on this phone and any other phone you sign in on.',
          '', 'If you did not ask for this code, you can ignore this email.', '', 'My Banana · mybanana.app'].join('\n') }),
    });
    if (!r.ok) return json({ ok: false, message: 'Could not send the email right now. Try again later.' });
    return json({ ok: true });
  }

  if (body.action === 'verify') {
    const code = String(body.code || '').replace(/\D/g, '');
    if (code.length !== 6) return json({ ok: false, message: 'Enter the 6-digit code from the email.' });
    const { data: row } = await db.from('points_codes').select('*').eq('email', email).eq('device_id', device).is('used_at', null)
      .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!row) return json({ ok: false, message: 'That code has expired. Ask for a new one.' });
    if (row.tries >= 5) return json({ ok: false, message: 'Too many tries. Ask for a new code.' });
    if (row.code_hash !== await sha(email + ':' + device + ':' + code)) {
      await db.from('points_codes').update({ tries: row.tries + 1 }).eq('id', row.id);
      return json({ ok: false, message: 'That code is not right. Check the email and try again.' });
    }
    await db.from('points_codes').update({ used_at: new Date().toISOString() }).eq('id', row.id);
    const { data: acct, error: e1 } = await db.from('points_accounts').upsert({ email }, { onConflict: 'email' }).select('id').single();
    if (e1 || !acct) return json({ ok: false, message: 'Could not save your account right now.' });
    const { error: e2 } = await db.from('device_accounts').upsert({ device_id: device, account_id: acct.id, linked_at: new Date().toISOString() }, { onConflict: 'device_id' });
    if (e2) return json({ ok: false, message: 'Could not save your account right now.' });
    return json({ ok: true });
  }
  return json({ ok: false, message: 'Bad request.' }, 400);
});
