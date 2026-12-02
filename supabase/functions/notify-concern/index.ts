// Emails about quality concerns.
//   event "new":   a FieldSpec, buyer or store sent a concern -> the brand's quality team (producer logins for that brand)
//                  and the retailer's QA team (retailer_qa_settings.qa_emails + chain logins with role 'quality'), copying cc_emails
//   event "qa":    retailer QA recorded DC findings            -> the sender, copying cc_emails
//   event "reply": the brand answered                          -> the person who sent the concern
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
const ISSUES: Record<string, string> = { over_ripe: 'Over-ripe', under_ripe: 'Under-ripe (too green)', scarring: 'Shoulder or neck scarring', bruising: 'Bruising or soft spots', too_many_spots: 'Too many brown spots', split_peel: 'Split or broken peel', color_off: 'Color looks uneven or off', stem_damage: 'Damaged stems', other: 'Something else' };
const STATUS: Record<string, string> = { new: 'New', looking: 'Looking into it', resolved: 'Resolved' };
const QA_STATUS: Record<string, string> = { new: 'New at QA', checking: 'QA checking at the DC', done: 'QA finished' };
const SENDER: Record<string, string> = { store: 'store manager', chain: 'chain buyer', fieldspec: 'FieldSpec', admin: 'My Banana' };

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
  if (!concern_id || (event !== 'new' && event !== 'reply' && event !== 'qa')) return json({ error: 'bad request' }, 400);
  const { data: c, error } = await asCaller.from('quality_concerns').select('*').eq('id', concern_id).maybeSingle();
  if (error || !c) return json({ error: 'not allowed' }, 403);
  // Only right after the concern was sent or answered, so the button can't be used to send mail again later.
  const fresh = (t?: string | null) => !!t && Date.now() - new Date(t).getTime() < 15 * 60 * 1000;
  let qa: { status: string; findings: string | null; updated_at: string } | null = null;
  if (event === 'qa') {
    const { data: q } = await asCaller.from('concern_qa').select('status,findings,updated_at').eq('concern_id', concern_id).maybeSingle();
    const { data: mine } = await asCaller.rpc('am_i_qa_for', { p_retailer: c.retailer ?? '' });
    if (!q || mine !== true) return json({ error: 'not allowed' }, 403);
    qa = q;
  }
  const stamp = event === 'new' ? c.created_at : event === 'qa' ? qa?.updated_at : c.updated_at;
  if (!fresh(stamp)) return json({ sent: false, reason: 'Too late to send this notice.' });

  if (!(gUser && gPass) && !key) return json({ sent: false, reason: 'Email is not set up yet.' });

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: brand } = c.brand_id ? await admin.from('brands').select('name').eq('id', c.brand_id).maybeSingle() : { data: null };
  const brandName = brand?.name ?? 'the brand';
  const { data: set } = c.retailer ? await admin.from('retailer_qa_settings').select('*').eq('retailer', String(c.retailer).toLowerCase()).maybeSingle() : { data: null };
  const prefix = set?.subject_prefix || 'Bananas – Quality Concern';
  const cc: string[] = set?.cc_emails ?? [];
  const problems = (c.issues as string[]).map((i) => ISSUES[i] ?? i).join(', ');
  const staffPhotos = (c.barcode_path ? 1 : 0) + ((c.evidence_paths ?? []) as string[]).length;
  const sentDay = new Date(c.created_at).toISOString().slice(0, 10);
  const facts = [`Store: ${c.store_name}${c.retailer ? ' · ' + c.retailer : ''}`, `Problem: ${problems}`, `Dates: ${c.date_from} to ${c.date_to}`,
    `Sent by: ${SENDER[c.sender_kind] ?? 'My Banana'} ${c.sender_email ?? ''}`.trim(), c.note ? `Note: ${c.note}` : '',
    `Staff photos (case barcode and hands out of the box): ${staffPhotos}`, `Shopper photos: ${(c.photo_paths ?? []).length}`].filter(Boolean);
  const done: string[] = [];
  const failed: string[] = [];
  const send = async (label: string, to: string[], copy: string[], subject: string, text: string) => {
    to = [...new Set(to.map((x) => x.toLowerCase()))]; copy = [...new Set(copy.map((x) => x.toLowerCase()))].filter((x) => !to.includes(x));
    if (!to.length) return;
    const r = await deliver(gUser, gPass, key, to, subject, text, copy);
    (r.sent ? done : failed).push(label + (r.sent ? '' : ': ' + r.reason));
  };
  if (event === 'new') {
    if (c.brand_id) {
      const { data: team } = await admin.from('partner_users').select('email').eq('kind', 'producer').eq('brand_id', c.brand_id);
      await send(brandName + ' quality', (team ?? []).map((t: { email: string }) => t.email), [],
        `My Banana quality concern: ${c.store_name}${c.retailer ? ' (' + c.retailer + ')' : ''}`,
        [`A quality concern was sent about ${brandName} bananas.`, '', ...facts, '', 'Open it and reply at https://mybanana.app/partner/', '', 'Shopper reports are opinions with photos, not inspections.'].join('\n'));
    }
    if (c.retailer) {
      const { data: qaTeam } = await admin.from('partner_users').select('email').eq('kind', 'chain').eq('role', 'quality').ilike('retailer', c.retailer);
      await send(c.retailer + ' QA', [...(set?.qa_emails ?? []), ...(qaTeam ?? []).map((t: { email: string }) => t.email)], cc,
        `${prefix} – ${c.store_name} – ${sentDay}`,
        [`A banana quality concern from ${c.store_name} is waiting for QA.`, '', ...facts, '', `Please check the product at the DC and record your findings within ${set?.response_hours ?? 48} hours:`,
          'https://mybanana.app/partner/', '', 'The photos open in the app. Shopper reports are opinions with photos, not inspections.'].join('\n'));
    }
  } else if (event === 'qa') {
    await send('the sender', c.sender_email ? [c.sender_email] : [], cc, `${prefix} – QA findings – ${c.store_name}`,
      [`${c.retailer} QA updated the concern about ${c.store_name}.`, '', `Status: ${QA_STATUS[qa!.status] ?? qa!.status}`, qa!.findings ? `DC findings: ${qa!.findings}` : '', '',
        `Concern: ${problems} · ${c.date_from} to ${c.date_to}`, '', 'See it in the app: https://mybanana.app/' + (c.sender_kind === 'store' ? 'store/' : c.sender_kind === 'fieldspec' ? 'fieldspec/' : 'partner/')].join('\n'));
  } else {
    await send('the sender', c.sender_email ? [c.sender_email] : [], [], `${brandName} replied to your banana quality concern`,
      [`${brandName} updated your concern about ${c.store_name}.`, '', `Status: ${STATUS[c.status] ?? c.status}`, c.reply ? `Reply: ${c.reply}` : '', '',
        'See it in the app: https://mybanana.app/' + (c.sender_kind === 'store' ? 'store/' : c.sender_kind === 'fieldspec' ? 'fieldspec/' : 'partner/')].join('\n'));
  }
  if (!done.length && !failed.length) return json({ sent: false, reason: 'No one to email yet.' });
  return json({ sent: done.length > 0, summary: (done.length ? 'Emailed ' + done.join(' and ') + '.' : '') + (failed.length ? ' Not sent to ' + failed.join('; ') + '.' : ''), reason: failed.join('; ') });
});

async function deliver(gUser: string | undefined, gPass: string | undefined, key: string | undefined, to: string[], subject: string, text: string, cc: string[] = []) {
  if (key) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: Deno.env.get('NOTIFY_FROM') ?? 'My Banana <notification@mybanana.app>', reply_to: Deno.env.get('NOTIFY_REPLY_TO') ?? 'support@mybanana.app', to, ...(cc.length ? { cc } : {}), subject, text }),
    });
    if (!r.ok) return { sent: false, via: 'resend', reason: 'Resend refused the message (' + r.status + '). Check that mybanana.app is verified in Resend and the key has sending access.' };
    return { sent: true, via: 'resend', count: to.length };
  }
  if (gUser && gPass) {
    try {
      const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: gUser, pass: gPass } });
      await mail.sendMail({ from: `My Banana <${gUser}>`, to: to.join(', '), ...(cc.length ? { cc: cc.join(', ') } : {}), subject, text });
      return { sent: true, via: 'gmail', count: to.length };
    } catch (_e) {
      return { sent: false, reason: 'Gmail refused the message. Check the app password.' };
    }
  }
  return { sent: false, reason: 'Email is not set up yet.' };
}
