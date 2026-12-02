// Emails about quality concerns.
//   event "new":   a buyer or store sent a concern  -> the brand's quality team (producer logins for that brand)
//   event "reply": the brand answered               -> the person who sent the concern
// The caller's own sign-in must be able to see the concern, so nobody can trigger mail about a concern they can't see.
// Sends through Resend when RESEND_API_KEY is set: from notification@mybanana.app, replies to support@mybanana.app
// (override with NOTIFY_FROM and NOTIFY_REPLY_TO). Falls back to Gmail when GMAIL_USER and GMAIL_APP_PASSWORD are set
// (Gmail's secure port 465; Supabase blocks ports 25 and 587).
// Without either it does nothing and says so; the concern itself is already saved.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const ISSUES: Record<string, string> = { bruising: 'Bruising or soft spots', too_many_spots: 'Too many brown spots', split_peel: 'Split or broken peel', color_off: 'Color looks uneven or off', stem_damage: 'Damaged stems', other: 'Something else' };
const STATUS: Record<string, string> = { new: 'New', looking: 'Looking into it', resolved: 'Resolved' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let body: { concern_id?: string; event?: string };
  try { body = await req.json(); } catch { return json({ error: 'bad request' }, 400); }
  const { concern_id, event } = body;
  const url = Deno.env.get('SUPABASE_URL')!;
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const gUser = Deno.env.get('GMAIL_USER'), gPass = Deno.env.get('GMAIL_APP_PASSWORD');
  const key = Deno.env.get('RESEND_API_KEY');

  // Admin test: sends one email to the signed-in admin.
  if (event === 'test') {
    const { data: ok } = await asCaller.rpc('am_i_admin');
    const { data: me } = await asCaller.auth.getUser();
    if (ok !== true || !me?.user?.email) return json({ error: 'not allowed' }, 403);
    return json(await deliver(gUser, gPass, key, [me.user.email], 'My Banana test email',
      'This is a test of My Banana quality-concern emails. If you can read this, email notices are working.'));
  }
  if (!concern_id || (event !== 'new' && event !== 'reply')) return json({ error: 'bad request' }, 400);
  const { data: c, error } = await asCaller.from('quality_concerns').select('*').eq('id', concern_id).maybeSingle();
  if (error || !c) return json({ error: 'not allowed' }, 403);
  // Only right after the concern was sent or answered, so the button can't be used to send mail again later.
  const fresh = (t?: string | null) => !!t && Date.now() - new Date(t).getTime() < 15 * 60 * 1000;
  if (event === 'new' ? !fresh(c.created_at) : !fresh(c.updated_at)) return json({ sent: false, reason: 'Too late to send this notice.' });

  if (!(gUser && gPass) && !key) return json({ sent: false, reason: 'Email is not set up yet.' });

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: brand } = await admin.from('brands').select('name').eq('id', c.brand_id).maybeSingle();
  const brandName = brand?.name ?? 'your brand';
  let to: string[] = [];
  let subject = '', text = '';
  const problems = (c.issues as string[]).map((i) => ISSUES[i] ?? i).join(', ');
  if (event === 'new') {
    const { data: team } = await admin.from('partner_users').select('email').eq('kind', 'producer').eq('brand_id', c.brand_id);
    to = [...new Set((team ?? []).map((t: { email: string }) => t.email))];
    subject = `My Banana quality concern: ${c.store_name}${c.retailer ? ' (' + c.retailer + ')' : ''}`;
    text = [`A ${c.sender_kind === 'store' ? 'store manager' : 'chain buyer'} sent a quality concern about ${brandName} bananas.`, '',
      `Store: ${c.store_name}${c.retailer ? ' · ' + c.retailer : ''}`, `Problem: ${problems}`, `Dates: ${c.date_from} to ${c.date_to}`,
      c.note ? `Note: ${c.note}` : '', `Photos attached in the app: ${(c.photo_paths ?? []).length}`, '',
      'Open it and reply at https://mybanana.app/partner/', '', 'Shopper reports are opinions with photos, not inspections.'].filter((l) => l !== null).join('\n');
  } else {
    if (c.sender_email) to = [c.sender_email];
    subject = `${brandName} replied to your banana quality concern`;
    text = [`${brandName} updated your concern about ${c.store_name}.`, '', `Status: ${STATUS[c.status] ?? c.status}`, c.reply ? `Reply: ${c.reply}` : '', '',
      'See it in the app: https://mybanana.app/' + (c.sender_kind === 'store' ? 'store/' : 'partner/')].join('\n');
  }
  if (!to.length) return json({ sent: false, reason: 'No one to email yet.' });
  return json(await deliver(gUser, gPass, key, to, subject, text));
});

async function deliver(gUser: string | undefined, gPass: string | undefined, key: string | undefined, to: string[], subject: string, text: string) {
  if (key) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: Deno.env.get('NOTIFY_FROM') ?? 'My Banana <notification@mybanana.app>', reply_to: Deno.env.get('NOTIFY_REPLY_TO') ?? 'support@mybanana.app', to, subject, text }),
    });
    if (!r.ok) return { sent: false, via: 'resend', reason: 'Resend refused the message (' + r.status + '). Check that mybanana.app is verified in Resend and the key has sending access.' };
    return { sent: true, via: 'resend', count: to.length };
  }
  if (gUser && gPass) {
    try {
      const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: gUser, pass: gPass } });
      await mail.sendMail({ from: `My Banana <${gUser}>`, to: to.join(', '), subject, text });
      return { sent: true, via: 'gmail', count: to.length };
    } catch (_e) {
      return { sent: false, reason: 'Gmail refused the message. Check the app password.' };
    }
  }
  return { sent: false, reason: 'Email is not set up yet.' };
}
