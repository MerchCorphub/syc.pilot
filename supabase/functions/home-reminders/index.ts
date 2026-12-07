// Home Mode reminders. Run every 30 minutes by the database job (pg_cron), with the job key in x-job-key.
// Takes the due reminders (home_take_due decides which, keeps 8 a.m.-8 p.m. local time and one per bunch),
// then sends each one as a phone notification (web push) or an email. Every reminder carries a one-tap off link.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const APP = 'https://mybanana.app/';
const STAGE = ['', 'Green', 'Firm Ready', 'Ripe Ready', 'Spotty'];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Due = { reminder: string; bunch: string; channel: 'push' | 'email'; email: string | null; subs: { endpoint: string; p256dh: string; auth: string }[];
  stage_start: number; last_stage: number; days: number; store: string | null };

function words(d: Due) {
  const title = 'Time to check your bananas';
  const body = d.days < 1
    ? `Your ${STAGE[d.stage_start]} bunch${d.store ? ' from ' + d.store : ''}: take a quick look at home.`
    : `Day ${d.days}: how is your bunch${d.store ? ' from ' + d.store : ''} ripening? A quick scan shows the stage.`;
  return { title, body };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: keys } = await db.rpc('home_job_keys');
  if (!keys || !keys.job_key || req.headers.get('x-job-key') !== keys.job_key) return json({ error: 'not allowed' }, 401);
  webpush.setVapidDetails('mailto:support@mybanana.app', keys.vapid_public, keys.vapid_private);

  const { data: due, error } = await db.rpc('home_take_due');
  if (error) return json({ error: error.message }, 500);
  const list = (due || []) as Due[];
  let sent = 0;
  for (const d of list) {
    const open = `${APP}?home=${d.bunch}&r=${d.reminder}`;
    const off = `${APP}?home=${d.bunch}&off=${d.channel}`;
    const { title, body } = words(d);
    let ok = false; const dead: string[] = [];
    if (d.channel === 'push') {
      for (const s of d.subs) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title, body, url: open, off, tag: 'home-' + d.bunch }), { TTL: 6 * 3600 });
          ok = true;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) dead.push(s.endpoint);
        }
      }
    } else if (d.channel === 'email' && d.email) {
      const key = Deno.env.get('RESEND_API_KEY');
      if (key) {
        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: Deno.env.get('NOTIFY_FROM') ?? 'My Banana <notification@mybanana.app>', reply_to: Deno.env.get('NOTIFY_REPLY_TO') ?? 'support@mybanana.app',
            to: [d.email], subject: title,
            text: [body, '', `Check them now: ${open}`, '',
              'You asked My Banana to remind you about this bunch. Reminders stop when you close the bunch, after 7 days, or after two reminders with no check-in.',
              `Stop these reminders: ${off}`, '', 'My Banana · mybanana.app'].join('\n') }),
        });
        ok = r.ok;
      }
    }
    await db.rpc('home_reminder_result', { p_reminder: d.reminder, p_delivered: ok, p_dead_endpoints: dead.length ? dead : null });
    if (ok) sent++;
  }
  return json({ due: list.length, sent });
});
