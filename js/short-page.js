// Share page for one Short: mybanana.app/s/?id=<short id>. Counts a view after 2 seconds of play, a complete at the
// end, and a click when the viewer taps the button into the app. No sign-in; uses the app's phone id if this phone has one.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
const $ = (id) => document.getElementById(id);
const id = new URLSearchParams(location.search).get('id') || '';
let device = null, store = null;
try { const s = JSON.parse(localStorage.getItem('syc.pilot.v1') || '{}'); device = s.deviceId || null; store = (s.store && s.store.id) || null; } catch (e) { /* no app data on this phone */ }
const count = (ev) => db.rpc('short_event', { p_short: id, p_device: device, p_store: store, p_event: ev }).then(() => {}, () => {});
const GO = { scan: 'scan', ask: 'ask', news: 'news', coupons: 'coupons', home: '' };

async function boot() {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail();
  const { data: s, error } = await db.rpc('short_get', { p_id: id });
  if (error || !s) return fail();
  document.title = s.title + ' · My Banana';
  const v = $('v');
  v.src = db.storage.from('shorts').getPublicUrl(s.video).data.publicUrl;
  if (s.poster) v.poster = db.storage.from('shorts').getPublicUrl(s.poster).data.publicUrl;
  $('title').textContent = s.title;
  $('caption').textContent = s.caption || '';
  if (s.sponsor) { $('sponsor').textContent = 'Sponsored · ' + s.sponsor; $('sponsor').hidden = false; }
  const cta = $('cta');
  cta.textContent = s.cta_label;
  if (s.cta_target === 'link' && s.cta_url) { cta.href = s.cta_url; cta.target = '_blank'; cta.rel = 'noopener'; }
  else cta.href = '../' + (GO[s.cta_target] ? '?go=' + GO[s.cta_target] : '');
  cta.addEventListener('click', (e) => {
    if (cta.target === '_blank') { count('click'); return; }
    e.preventDefault();   // send the count before leaving the page, then open the app (at most 1.5 seconds' wait)
    Promise.race([count('click'), new Promise((r) => setTimeout(r, 1500))]).then(() => { location.href = cta.href; });
  });
  $('msg').hidden = true; v.hidden = false; $('info').hidden = false;
  let viewed = false, done = false;
  v.addEventListener('timeupdate', () => {
    if (!viewed && v.currentTime >= 2) { viewed = true; count('view'); }
    if (!done && v.duration && v.currentTime >= v.duration - 0.5) { done = true; count('complete'); }
  });
  v.addEventListener('ended', () => { if (!done) { done = true; count('complete'); } });
  v.muted = true; v.play().catch(() => { /* viewer taps play */ }); // starts muted (phones block sound until a tap)
}
function fail() {
  $('msg').innerHTML = '';
  $('msg').append('This video is no longer available. ', Object.assign(document.createElement('a'), { href: '../', textContent: 'Open My Banana' }));
}
boot();
