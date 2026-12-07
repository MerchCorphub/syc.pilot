// My Banana: Banana Coach for stores (sign-in required). A store sees only its own store.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, PHOTO_BUCKET, STAGES, EATING } from './config.js';
import { readSource, peelProfile } from './reader.js';
import { classify, effectiveRefs } from './classify.js';
import { concernForm, sentList } from './concerns.js';
import { teachCard } from './teach.js';
import { couponsTab } from './coupons-store.js';

const db = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
const view = $('view');
const sum = (o) => Object.values(o || {}).reduce((t, n) => t + Number(n || 0), 0);
const share = (o, k) => { const t = sum(o); return t ? Number((o || {})[k] || 0) / t : 0; };
const pct = (x) => Math.round(x * 100) + '%';
const localDay = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const sameDay = (iso) => new Date(iso).toDateString() === new Date().toDateString();
let toastTimer = null;
function toast(msg, good) {
  const t = $('toast');
  t.textContent = msg; t.className = 'toast note ' + (good ? 'ok' : 'err'); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}
const ISSUES = { looks_great: 'Looks great', bruising: 'Bruising or soft spots', too_many_spots: 'Too many brown spots', split_peel: 'Split or broken peel', color_off: 'Color looks uneven or off', stem_damage: 'Damaged stems', other: 'Something else' };
const ACTIONS = [['rotated', 'Rotated riper fruit to the front'], ['pulled', 'Pulled fruit for bakery or markdown'], ['single_layer', 'Kept bunches in a single layer']];

// ---------- sign in ----------
let stores = [], store = null, tab = 'today', dash = null;
function authMsg(text) { $('auth-msg').textContent = text; $('auth-msg').hidden = !text; }
function showSignin(msg) { $('signin').hidden = false; $('store-tabs').hidden = true; view.hidden = true; $('store-name').textContent = ''; authMsg(msg); }
async function boot() {
  const { data } = await db.auth.getSession();
  if (!data.session) return showSignin('');
  const { data: list, error } = await db.rpc('my_stores');
  stores = error ? [] : (list || []);
  if (!stores.length) {
    await db.auth.signOut();
    return showSignin('This email is not linked to a store yet, or the email is not confirmed. Ask My Banana to add it to your store.');
  }
  const pick = $('store-pick'); pick.textContent = '';
  stores.forEach((s) => pick.append(el('option', { value: s.id, textContent: s.name })));
  pick.hidden = stores.length < 2;
  const saved = localStorage.getItem('mb.store');
  store = stores.find((s) => s.id === saved) || stores[0];
  pick.value = store.id;
  $('signin').hidden = true; $('store-tabs').hidden = false; view.hidden = false;
  openStore();
}
$('do-signin').addEventListener('click', async () => {
  authMsg('');
  const { error } = await db.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
  if (error) return authMsg(/confirm/i.test(error.message) ? 'Confirm your email first: open the message we sent and press the link.' : 'Sign in failed. Check the email and password.');
  boot();
});
$('do-signup').addEventListener('click', async () => {
  authMsg('');
  if ($('password').value.length < 8) return authMsg('Choose a password with 8 or more characters.');
  const { data, error } = await db.auth.signUp({ email: $('email').value.trim(), password: $('password').value, options: { emailRedirectTo: location.href.split('#')[0] } });
  if (error) return authMsg('Could not create the account: ' + error.message);
  if (data.session) return boot();
  authMsg('Account created. Open the confirmation email, press the link, then come back and sign in.');
});
$('sign-out').addEventListener('click', async () => { stopCamera(); await db.auth.signOut(); showSignin(''); });
$('store-pick').addEventListener('change', () => { store = stores.find((s) => s.id === $('store-pick').value); localStorage.setItem('mb.store', store.id); openStore(); });
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));

function openStore() {
  $('store-name').textContent = '· ' + store.name + (store.brand_name ? ' · ' + store.brand_name + ' bananas' : '');
  $('tab-offers').hidden = store.offers_mode === 'off';
  if (tab === 'offers' && store.offers_mode === 'off') tab = 'today';
  $('tab-coupons').hidden = !store.coupons_on;
  if (tab === 'coupons' && !store.coupons_on) tab = 'today';
  openTab(tab);
}
function openTab(t) {
  tab = t; stopCamera();
  document.querySelectorAll('[data-tab]').forEach((b) => { if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  view.textContent = '';
  ({ today: todayTab, report: reportTab, offers: offersTab, teach: teachTab, coupons: () => couponsTab(db, store, view, toast, () => openTab('coupons')) })[t]();
}
function teachTab() {
  view.append(teachCard(db, store, toast));
}
async function loadDash(days) {
  const { data, error } = await db.rpc('store_dashboard', { p_store: store.id, p_days: days });
  if (error) throw error;
  dash = data; return data;
}

// ---------- coach messages: simple rules from today's check and this week's shopper answers ----------
function coachMessages(d) {
  const out = [];
  const check = (d.checks || []).find((c) => sameDay(c.at));
  const plans = d.eating || {};
  const soon = share(plans, 'today') + share(plans, 'tomorrow');
  if (!check) out.push(['Do today\'s display check.', 'Scan the display for 5 seconds so the coach can read your fruit.']);
  else {
    const n = check.readings || sum(check.counts);
    const s4 = n ? Number(check.counts['4'] || 0) / n : 0, s1 = n ? Number(check.counts['1'] || 0) / n : 0;
    if (s4 >= 0.4) out.push(['Your display is turning Stage 4.', 'Move riper fruit to the front, or set it aside for markdown or the bakery.' + (store.offers_mode !== 'off' ? ' A markdown offer helps shoppers who bake find it.' : '')]);
    else if (s1 >= 0.5 && soon >= 0.5) out.push(['Your display is mostly green, but most shoppers plan to eat theirs within a day.', 'Put the ripest bunches in front, and see the Color Request Guide in your store report.']);
  }
  const f = d.fit_7 || {};
  if (sum(f) >= 5) {
    if (share(f, 'too_green') >= 0.3) out.push(['Shoppers this week found the fruit too green (' + pct(share(f, 'too_green')) + ').', 'Ask your supplier for a riper color. The Color Request Guide shows what to say.']);
    if (share(f, 'too_ripe') >= 0.3) out.push(['Shoppers this week found the fruit too ripe (' + pct(share(f, 'too_ripe')) + ').', 'Rotate faster, and ask your supplier for a greener color. The Color Request Guide shows what to say.']);
  }
  const r7 = d.ratings_7 || {};
  if (Number(r7.n_display || 0) >= 5 && Number(r7.display) < 3.5) out.push(['Shoppers rated your banana display ' + Number(r7.display).toFixed(1) + ' of 5 this week.', 'Keep the stand full and tidy, rotate older fruit forward, and remove damaged bunches.']);
  if (Number(r7.n_banana || 0) >= 5 && Number(r7.banana) >= 4.5) out.push(['Shoppers rated your bananas ' + Number(r7.banana).toFixed(1) + ' of 5 this week.', 'Stores rated this well can appear in My Banana\'s "Great bananas near you" list.']);
  const h = d.home_7 || {};
  if (Number(h.no_condition || 0) >= 3) out.push([h.no_condition + ' shoppers walked away because of the fruit\'s condition this week.', 'Check the photos in your store report, and check handling and stacking.']);
  const iss = d.issues_7 || {};
  if (Number(iss.bruising || 0) >= 3) out.push(['Bruising was reported ' + iss.bruising + ' times this week.', 'Keep bunches in a single layer and restock before your busiest hours.']);
  if (!out.length || (out.length === 1 && !check)) {
    if (check) out.push(['Your display matched shoppers well.', 'Keep it up.']);
  }
  return out;
}

// star ratings (1 to 5) from shoppers
function ratingFig(v) { return v == null ? '–' : '★ ' + Number(v).toFixed(1); }
function ratingLine(r, before, key) {
  const n = Number((r || {})['n_' + key] || 0);
  if (!n) return 'No ratings yet';
  const b = (before || {})[key];
  return n + ' rating' + (n === 1 ? '' : 's') + (b != null ? ' · was ' + Number(b).toFixed(1) : '');
}

// ---------- Today: the daily display check ----------
let stream = null, video = null;
function stopCamera() {
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  if (video) { try { video.pause(); } catch (e) { /* ignore */ } video.srcObject = null; }
  if (camControls) camControls();
}
let camControls = null;   // set by the Today tab so its buttons follow the camera state
// Never leave the camera running in the background.
document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });
window.addEventListener('pagehide', () => stopCamera());
let lib = null;
async function loadLibrary() {
  if (lib) return lib;
  try {
    const { data } = await db.rpc('get_reference_library');
    const samples = ((data && data.samples) || []).map((x) => ({
      stage: (STAGES.find((s) => s.num === Number(x.stage)) || {}).key,
      hue: +x.hue || 0, spot: +x.spot || 0, L: +x.L || 0, chroma: +x.chroma || 0, cct: +x.cct || 0, src: x.src || 'staff',
    })).filter((x) => x.stage);
    const settings = (data && data.settings) || {};
    lib = { samples, settings, eff: effectiveRefs(samples, settings) };
  } catch (e) { lib = { samples: [], settings: {}, eff: effectiveRefs([], {}) }; }
  return lib;
}
function stageTiles(counts, total) {
  return el('div', { className: 'stagebar' }, STAGES.map((s) => {
    const n = Number((counts || {})[s.num] || 0);
    return el('div', { style: s.num === 4 && total && n / total >= 0.4 ? 'background:var(--brass-soft)' : '' }, [
      el('div', { className: 'fig', textContent: total ? pct(n / total) : '–' }), el('div', { textContent: s.name })]);
  }));
}
async function todayTab() {
  view.append(el('div', { className: 'head' }, [el('h1', { textContent: 'Daily display check' }),
    el('span', { className: 'muted', textContent: new Date().toLocaleDateString([], { dateStyle: 'full' }) })]));
  const camCard = el('div', { className: 'card stack' });
  video = el('video', { playsInline: true, muted: true, autoplay: true });
  video.setAttribute('playsinline', '');
  const msg = el('div', { className: 'msg', textContent: 'Tap Start camera, then sweep the phone slowly across the whole display.' });
  const meter = el('div');
  const start = el('button', { className: 'btn', textContent: 'Start camera' });
  const scan = el('button', { className: 'btn primary', textContent: 'Scan the display (5 seconds)', disabled: true });
  const off = el('button', { className: 'btn', textContent: 'Turn camera off', hidden: true });
  off.addEventListener('click', () => { stopCamera(); msg.textContent = 'Camera is off.'; });
  camControls = () => { start.hidden = !!stream; start.textContent = 'Start camera'; off.hidden = !stream; if (!stream) scan.disabled = true; };
  const result = el('div', { className: 'stack' });
  camCard.append(el('div', { className: 'cam short' }, [video, el('div', { className: 'frame', ariaHidden: 'true' }), msg]),
    el('div', { className: 'meter', ariaHidden: 'true' }, [meter]), el('div', { className: 'opts two' }, [start, off, scan]), result);
  view.append(camCard);
  const coachBox = el('div', { className: 'stack' }, [el('p', { className: 'muted', textContent: 'Loading the coach…' })]);
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Coach says' }), coachBox]));
  const doneBox = el('fieldset', { className: 'card' }, [el('legend', { textContent: 'Done today' })]);
  view.append(doneBox);

  start.addEventListener('click', async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      video.srcObject = stream; await video.play();
      msg.textContent = 'Camera ready. Tap Scan, then sweep slowly across the display.'; scan.disabled = false; camControls();
    } catch (e) { msg.textContent = 'The camera could not start. Allow the camera for this page and try again.'; }
  });
  scan.addEventListener('click', async () => {
    if (!stream || !video.videoWidth) return;
    scan.disabled = true; result.textContent = '';
    const L = await loadLibrary();
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 }; let readings = 0; const hues = [];
    const t0 = performance.now();
    await new Promise((done) => {
      const tick = () => {
        const gone = performance.now() - t0;
        meter.style.width = Math.min(100, Math.round(gone / 50)) + '%';
        try {
          const r = readSource(video, video.videoWidth, video.videoHeight, true);
          if (r && r.ok) {
            let prof = null; try { prof = peelProfile(video, video.videoWidth, video.videoHeight, false); } catch (e) { /* skip */ }
            const m = classify(r, prof, L);
            const st = STAGES.find((s) => s.key === m.key);
            if (st) { counts[st.num]++; readings++; hues.push(r.hue); }
            msg.textContent = 'Reading… keep sweeping slowly';
          } else msg.textContent = r && r.light && r.light.klass === 'too dark' ? 'Too dark. Turn on more light.' : 'Point at the bananas';
        } catch (e) { /* skip this frame */ }
        if (gone >= 5000) return done();
        setTimeout(tick, 150);
      };
      tick();
    });
    scan.disabled = false;
    if (readings < 5) { msg.textContent = 'Not enough of the display was read. Move closer, add light and try again.'; return; }
    const leading = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const { error } = await db.from('store_checks').insert({
      store_id: store.id, leading_stage: Number(leading), stage_counts: counts, readings,
      color_values: { hue_min: Math.round(Math.min(...hues) * 10) / 10, hue_max: Math.round(Math.max(...hues) * 10) / 10 },
      phone_time: new Date().toISOString(), phone_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    });
    if (error) { toast('Could not save the check. Check your connection and try again.'); return; }
    stopCamera();
    msg.textContent = 'Check saved. The camera is off. Tap Start camera to scan again.';
    result.append(el('div', { className: 'label', textContent: 'Today\'s display' }), stageTiles(counts, readings));
    toast('Check saved.', true);
    drawCoach();
  });

  async function drawCoach() {
    try { await loadDash(30); } catch (e) { coachBox.textContent = 'Could not load the coach right now.'; return; }
    coachBox.textContent = '';
    const today = (dash.checks || []).find((c) => sameDay(c.at));
    if (today && !result.childNodes.length) result.append(el('div', { className: 'label', textContent: 'Today\'s display (last check)' }), stageTiles(today.counts, today.readings || sum(today.counts)));
    coachMessages(dash).forEach(([head, line]) => coachBox.append(el('div', { className: 'coach' }, [el('strong', { textContent: head }), el('span', { textContent: line })])));
    doneBox.querySelectorAll('label').forEach((x) => x.remove());
    const { data: doneRows } = await db.from('store_check_actions').select('action').eq('store_id', store.id).eq('done_on', localDay());
    const doneNow = (doneRows || []).map((x) => x.action);
    ACTIONS.forEach(([key, label]) => {
      const box = el('input', { type: 'checkbox', checked: doneNow.includes(key) });
      box.addEventListener('change', async () => {
        const q = box.checked
          ? db.from('store_check_actions').insert({ store_id: store.id, action: key, done_on: localDay() })
          : db.from('store_check_actions').delete().eq('store_id', store.id).eq('action', key).eq('done_on', localDay());
        const { error } = await q;
        if (error && !/duplicate|unique/i.test(error.message || '')) { box.checked = !box.checked; toast('Could not save. Try again.'); }
      });
      doneBox.append(el('label', { className: 'opt', style: 'margin-top:8px' }, [box, el('span', { textContent: label })]));
    });
  }
  drawCoach();
}

// ---------- Store report and the Color Request Guide ----------
const PLAN_LABEL = Object.fromEntries(EATING.options.map((o) => [o.key, o.label]));
function colorGuide(d) {
  const f = d.fit || {}, n = sum(f);
  if (n < 5) return { ready: false, text: 'Not enough shopper answers yet. The guide needs at least 5.' };
  const tg = share(f, 'too_green'), tr = share(f, 'too_ripe');
  const plans = d.eating || {};
  const topPlan = Object.keys(plans).sort((a, b) => plans[b] - plans[a])[0];
  const lastCheck = (d.checks || [])[0];
  const cur = lastCheck ? Number(lastCheck.leading) : null;
  const good = EATING.good[topPlan] || [2, 3];
  let dir = 'keep', target = cur;
  if (tg >= 0.2 && tg >= tr) { dir = 'riper'; target = cur ? Math.min(4, cur + 1) : Math.max(...good); }
  else if (tr >= 0.2) { dir = 'greener'; target = cur ? Math.max(1, cur - 1) : Math.min(...good); }
  const chart = d.chart || {};
  const tColor = target ? chart[String(target)] : null, cColor = cur ? chart[String(cur)] : null;
  const needed = 'Most shoppers plan to eat theirs ' + (PLAN_LABEL[topPlan] || 'soon').toLowerCase() + '. ' +
    (dir === 'riper' ? pct(tg) + ' said the fruit was too green.' : dir === 'greener' ? pct(tr) + ' said the fruit was too ripe.' : 'Most found bananas that fit.');
  let ask, say;
  if (dir === 'keep') { ask = 'Keep the color you get now.'; say = 'No change needed this period.'; }
  else if (tColor) {
    ask = 'Color ' + tColor + ' on your supplier\'s color chart' + (cColor && cColor !== tColor ? ', instead of color ' + cColor : '') + '.';
    say = '"Please send color ' + tColor + (cColor && cColor !== tColor ? ' instead of color ' + cColor : '') + ' on our next delivery."';
  } else {
    ask = 'A ' + dir + ' color than you get now (about one stage ' + dir + ').';
    say = '"Please send ' + dir + ' bananas, about one color stage ' + dir + ', on our next delivery."';
  }
  const check = dir === 'riper' ? 'Next period, "too green" answers should drop.' : dir === 'greener' ? 'Next period, "too ripe" answers should drop.' : 'Keep doing the daily check.';
  return { ready: true, needed, ask, say, check, noChart: dir !== 'keep' && !tColor };
}
async function reportTab() {
  const days = Number(localStorage.getItem('mb.days') || 30);
  const sel = el('select', { ariaLabel: 'Period', style: 'width:auto' }, [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(([v, t]) => el('option', { value: v, textContent: t, selected: v === days })));
  sel.addEventListener('change', () => { localStorage.setItem('mb.days', sel.value); openTab('report'); });
  const print = el('button', { className: 'btn no-print', textContent: 'Print or save as PDF' });
  print.addEventListener('click', () => window.print());
  view.append(el('div', { className: 'head' }, [el('div', { className: 'stack' }, [el('span', { className: 'eyebrow', textContent: store.name + (store.brand_name ? ' · ' + store.brand_name + ' bananas' : '') }), el('h1', { textContent: 'Your banana display' })]),
    el('div', { className: 'tools no-print' }, [sel, print])]));
  let d;
  try { d = await loadDash(days); } catch (e) { view.append(el('div', { className: 'note err', textContent: 'Could not load the report.' })); return; }
  const f = d.fit || {}, fb = d.fit_before || {}, h = d.take_home || {};
  const matched = sum(f) ? (Number(f.match || 0) + Number(f.close || 0)) / sum(f) : null;
  const before = sum(fb) ? (Number(fb.match || 0) + Number(fb.close || 0)) / sum(fb) : null;
  const tile = (label, fig, line) => el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: label }), el('span', { className: 'fig', textContent: fig }), el('span', { className: 'small muted', textContent: line })]);
  view.append(el('div', { className: 'tiles' }, [
    tile('Display matched shoppers', matched === null ? '–' : pct(matched), before === null ? 'Found a match or close enough' : 'vs ' + pct(before) + ' the period before'),
    tile('Said too green', sum(f) ? pct(share(f, 'too_green')) : '–', sum(f) + ' answers'),
    tile('Said too ripe', sum(f) ? pct(share(f, 'too_ripe')) : '–', sum(f) + ' answers'),
    tile('Walked away', String(Number(h.no_ripeness || 0) + Number(h.no_condition || 0)), (h.no_ripeness || 0) + ' ripeness · ' + (h.no_condition || 0) + ' condition'),
    tile('Shopper scans', String(d.scans), 'in this period'),
    tile('Banana rating', ratingFig((d.ratings || {}).banana), ratingLine(d.ratings, d.ratings_before, 'banana')),
    tile('Display rating', ratingFig((d.ratings || {}).display), ratingLine(d.ratings, d.ratings_before, 'display')),
  ].concat(store.offers_mode !== 'off' ? [tile('Store offers shown', String(d.offers_shown || 0), 'to shoppers at the result')] : [])));

  const g = colorGuide(d);
  const guide = el('div', { className: 'card stack' }, [el('div', { className: 'q-head' }, [el('h2', { textContent: 'Color Request Guide' }), el('span', { className: 'chip brass', textContent: 'For your next order' })])]);
  if (!g.ready) guide.append(el('p', { className: 'muted', textContent: g.text }));
  else {
    const step = (n, t, body, cls) => el('div', { className: 'stack' }, [el('span', { className: 'eyebrow', textContent: n + ' · ' + t }), el('p', { className: cls || '', textContent: body })]);
    guide.append(el('div', { className: 'guide' }, [step(1, 'What shoppers needed', g.needed), step(2, 'Color to ask for', g.ask), step(3, 'What to say', g.say, 'say'), step(4, 'How to check', g.check)]));
    if (g.noChart) guide.append(el('p', { className: 'small muted', textContent: 'Your supplier\'s color chart numbers are not set up in My Banana yet, so the guide gives the direction instead of a number.' }));
  }
  view.append(guide);

  const bars = (title, obj, labels) => {
    const t = sum(obj); const b = el('div', { className: 'bars' });
    Object.keys(labels).forEach((k) => { const n = Number(obj[k] || 0); b.append(el('div', { textContent: labels[k] }), el('div', { className: 'track' }, [el('div', { style: 'width:' + (t ? Math.round(n / t * 100) : 0) + '%' })]), el('div', { className: 'val', textContent: n + (t ? ' · ' + pct(n / t) : '') })); });
    return el('div', { className: 'card stack' }, [el('h2', { textContent: title }), t ? b : el('p', { className: 'muted', textContent: 'No answers yet.' })]);
  };
  view.append(el('div', { className: 'cols' }, [
    bars('When shoppers plan to eat them', d.eating || {}, PLAN_LABEL),
    bars('Did shoppers find bananas that fit?', f, { match: 'Found my match', close: 'Close enough', too_green: 'Too green', too_ripe: 'Too ripe' }),
  ]));

  const seen = el('div', { className: 'card stack' }, [el('h2', { textContent: 'What shoppers saw' })]);
  const iss = d.issues || {};
  if (sum(iss)) seen.append(el('p', { textContent: Object.keys(ISSUES).filter((k) => iss[k]).map((k) => ISSUES[k] + ': ' + iss[k]).join(' · ') }));
  const grid = el('div', { className: 'photos' });
  (d.reports || []).forEach((r) => {
    const pic = el('div', { className: 'ph', textContent: r.photo ? 'Loading photo…' : 'No photo' });
    const cap = el('span', { className: 'small', textContent: (r.issues || []).map((i) => ISSUES[i] || i).join(', ') + (r.stage ? ' · Stage ' + r.stage : '') });
    grid.append(el('div', { className: 'stack', style: 'gap:6px' }, [pic, cap, el('span', { className: 'small muted', textContent: new Date(r.at).toLocaleDateString() })]));
    if (r.photo) db.storage.from(PHOTO_BUCKET).createSignedUrl(r.photo, 3600).then(({ data }) => {
      if (data && data.signedUrl) pic.replaceWith(el('img', { src: data.signedUrl, alt: 'Shopper scan photo: ' + cap.textContent, loading: 'lazy' }));
      else pic.textContent = 'Photo not available';
    });
  });
  seen.append((d.reports || []).length ? grid : el('p', { className: 'muted', textContent: 'No shopper reports in this period.' }),
    el('p', { className: 'small muted', textContent: 'Shopper reports are opinions with photos, not inspections. They do not say who caused a problem.' }));
  view.append(seen);

  // quality concerns to the brand this store carries
  const concernsBox = el('div', { className: 'stack no-print' });
  view.append(concernsBox);
  const drawConcerns = async () => {
    concernsBox.textContent = '';
    if (store.brand_name || store.retailer) concernsBox.append(concernForm(db, { id: store.id, name: store.name, brand_name: store.brand_name, retailer: store.retailer }, toast, drawConcerns, { evidence: 'optional' }));
    else concernsBox.append(el('div', { className: 'card muted', textContent: 'To send quality concerns, My Banana first sets your store\'s chain and the banana brand it carries.' }));
    concernsBox.append(await sentList(db, { store_id: store.id }, 'Quality concerns sent from this store'));
  };
  drawConcerns();

  const checks = d.checks || [];
  const ct = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Daily checks, last 7 days' })]);
  if (!checks.length) ct.append(el('p', { className: 'muted', textContent: 'No daily checks yet. Use the Today tab.' }));
  else {
    const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['When', 'Mostly', 'Green', 'Firm', 'Ripe', 'Spotty'].map((x) => el('th', { textContent: x })))])]);
    const b = el('tbody'); t.append(b);
    checks.forEach((c) => { const n = c.readings || sum(c.counts); b.append(el('tr', {}, [new Date(c.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), 'Stage ' + c.leading].concat([1, 2, 3, 4].map((s) => n ? pct(Number(c.counts[s] || 0) / n) : '–')).map((x) => el('td', { textContent: x })))); });
    ct.append(el('div', { className: 'scroll' }, [t]));
  }
  view.append(ct);
  // BananaNews: results of this store's own promotions
  const { data: promos } = await db.rpc('news_store_report', { p_store: store.id, p_days: days });
  if (Array.isArray(promos) && promos.length) {
    const pb = el('tbody');
    promos.forEach((x) => pb.append(el('tr', {}, [x.title, x.status, String(x.views), String(x.done), String(x.taps)].map((v) => el('td', { textContent: v })))));
    view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Your BananaNews promotions' }),
      el('p', { className: 'small muted', textContent: 'How many shoppers at this store saw, finished or tapped your promotions in BananaNews.' }),
      el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Promotion', 'Status', 'Views', 'Finished', 'Taps'].map((v) => el('th', { textContent: v })))]), pb])])]));
  }
}

// ---------- Store offers ----------
const STAGE_SHORT = { 1: 'Stage 1 Green', 2: 'Stage 2 Firm Ready', 3: 'Stage 3 Ripe Ready', 4: 'Stage 4 Spotty' };
async function offersTab() {
  view.append(el('div', { className: 'stack' }, [el('h1', { textContent: 'Store offers' }),
    el('p', { className: 'muted', textContent: 'Sales and markdowns shoppers see on their result as a "Store offer". You set the wording and price; My Banana shows it as you wrote it. Pick stages so a markdown on spotty bananas reaches shoppers who scan spotty fruit. Offers never change the ripeness reading.' }),
    el('span', { className: 'chip navy', textContent: store.offers_mode === 'paid' ? 'Paid add-on' : 'Included in your plan' })]));
  const { data, error } = await db.from('store_offers').select('*').eq('store_id', store.id).order('created_at', { ascending: false });
  if (error) { view.append(el('div', { className: 'note err', textContent: 'Could not load your offers.' })); return; }
  const f = {
    title: el('input', { type: 'text', id: 'o-title', maxLength: 80, placeholder: 'e.g. Baking bananas' }),
    price: el('input', { type: 'text', id: 'o-price', maxLength: 40, placeholder: 'e.g. 29¢ / lb' }),
    details: el('textarea', { id: 'o-details', rows: 2, maxLength: 240, placeholder: 'e.g. Spotty bananas in the markdown bin, great for banana bread.' }),
    starts: el('input', { type: 'date', id: 'o-start' }), ends: el('input', { type: 'date', id: 'o-end' }),
  };
  const stageBoxes = [1, 2, 3, 4].map((n) => el('input', { type: 'checkbox', value: n }));
  let editing = null;
  const fld = (label, input) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input]);
  const save = el('button', { className: 'btn primary', textContent: 'Add offer' });
  const cancel = el('button', { className: 'btn', textContent: 'Cancel edit', hidden: true });
  const reset = () => { editing = null; Object.values(f).forEach((i) => { i.value = ''; }); stageBoxes.forEach((b) => { b.checked = false; }); save.textContent = 'Add offer'; cancel.hidden = true; };
  cancel.addEventListener('click', reset);
  save.addEventListener('click', async () => {
    const title = f.title.value.trim();
    if (!title) return toast('The offer needs a title.');
    if (f.starts.value && f.ends.value && f.ends.value < f.starts.value) return toast('The end date is before the start date.');
    const stages = stageBoxes.filter((b) => b.checked).map((b) => Number(b.value));
    const row = { store_id: store.id, title, price_text: f.price.value.trim() || null, details: f.details.value.trim() || null, stages: stages.length ? stages : null,
      starts_on: f.starts.value || null, ends_on: f.ends.value || null, updated_at: new Date().toISOString() };
    const { error: e } = editing ? await db.from('store_offers').update(row).eq('id', editing) : await db.from('store_offers').insert(row);
    if (e) return toast('Could not save the offer.');
    toast('Offer saved.', true); openTab('offers');
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Add or edit an offer' }),
    el('div', { className: 'grid-form' }, [fld('Title', f.title), fld('Price (as you want it shown)', f.price), fld('Starts (optional)', f.starts), fld('Ends (optional)', f.ends)]),
    fld('Details (optional)', f.details),
    el('fieldset', {}, [el('legend', { className: 'label', textContent: 'Show to shoppers who scan (none ticked = everyone)' }),
      el('div', { className: 'checks' }, stageBoxes.map((b, i) => el('label', {}, [b, el('span', { textContent: STAGE_SHORT[i + 1] })])))]),
    el('div', { className: 'acts' }, [save, cancel])]));
  const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Offer', 'Price', 'Shown for', 'Dates', 'On', ''].map((x) => el('th', { textContent: x })))])]);
  const b = el('tbody'); t.append(b);
  (data || []).forEach((o) => {
    const on = el('input', { type: 'checkbox', checked: o.active, ariaLabel: 'Show ' + o.title + ' to shoppers' });
    on.addEventListener('change', async () => { const { error: e } = await db.from('store_offers').update({ active: on.checked, updated_at: new Date().toISOString() }).eq('id', o.id); if (e) { on.checked = !on.checked; toast('Could not change the offer.'); } });
    const ed = el('button', { className: 'btn small', textContent: 'Edit' });
    ed.addEventListener('click', () => {
      editing = o.id; f.title.value = o.title; f.price.value = o.price_text || ''; f.details.value = o.details || ''; f.starts.value = o.starts_on || ''; f.ends.value = o.ends_on || '';
      stageBoxes.forEach((x) => { x.checked = !!o.stages && o.stages.includes(Number(x.value)); });
      save.textContent = 'Save changes'; cancel.hidden = false; window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    const del = el('button', { className: 'btn danger small', textContent: 'Delete' });
    del.addEventListener('click', async () => { if (!window.confirm('Delete the offer "' + o.title + '"?')) return; const { error: e } = await db.from('store_offers').delete().eq('id', o.id); if (e) return toast('Could not delete.'); openTab('offers'); });
    const dates = [o.starts_on, o.ends_on].some(Boolean) ? (o.starts_on || 'now') + ' to ' + (o.ends_on || 'no end') : 'No end date';
    b.append(el('tr', {}, [el('td', {}, [el('strong', { textContent: o.title }), o.details ? el('div', { className: 'small muted', textContent: o.details }) : '']), el('td', { textContent: o.price_text || '' }),
      el('td', { textContent: o.stages && o.stages.length ? o.stages.map((s) => 'Stage ' + s).join(', ') : 'Everyone' }), el('td', { textContent: dates }), el('td', {}, [on]), el('td', {}, [el('div', { className: 'acts' }, [ed, del])])]));
  });
  if (!(data || []).length) b.append(el('tr', {}, [el('td', { colSpan: 6, className: 'muted', textContent: 'No offers yet.' })]));
  view.append(el('div', { className: 'card' }, [el('div', { className: 'scroll' }, [t])]));
}

boot();
