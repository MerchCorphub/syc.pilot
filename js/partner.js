// My Banana: Banana Coach for chain buyers, store specialists and producer quality teams (sign-in required).
// A chain login sees its chain's stores (or one region). A producer login sees its own brand's fruit only,
// with stores unnamed unless the store gave permission.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, PHOTO_BUCKET, STAGES, EATING } from './config.js';
import { concernForm, sentList, producerInbox, qaInbox } from './concerns.js';
import { mysteryManage } from './mystery-manage.js';
import { askChain, askBrand } from './ask-insights.js';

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
let toastTimer = null;
function toast(msg, good) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast note ' + (good ? 'ok' : 'err'); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}
const ISSUES = { looks_great: 'Looks great', bruising: 'Bruising or soft spots', too_many_spots: 'Too many brown spots', split_peel: 'Split or broken peel', color_off: 'Color looks uneven or off', stem_damage: 'Damaged stems', other: 'Something else' };
const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const PLAN_LABEL = Object.fromEntries(EATING.options.map((o) => [o.key, o.label]));
const tile = (label, fig, line) => el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: label }), el('span', { className: 'fig', textContent: fig }), el('span', { className: 'small muted', textContent: line || '' })]);
const chip = (text, kind) => el('span', { className: 'chip ' + (kind || ''), textContent: text });
function photoBox(path, caption) {
  const pic = el('div', { className: 'ph', textContent: path ? 'Loading photo…' : 'No photo' });
  if (path) db.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600).then(({ data }) => {
    if (data && data.signedUrl) pic.replaceWith(el('img', { src: data.signedUrl, alt: 'Scan photo: ' + caption, loading: 'lazy' }));
    else pic.textContent = 'Photo not available';
  });
  return el('div', { className: 'stack', style: 'gap:6px' }, [pic, el('span', { className: 'small', textContent: caption })]);
}

// ---------- sign in ----------
let access = null, current = null;
function authMsg(text) { $('auth-msg').textContent = text; $('auth-msg').hidden = !text; }
function showSignin(msg) { $('signin').hidden = false; $('store-tabs').hidden = true; view.hidden = true; $('store-name').textContent = ''; authMsg(msg); }
async function boot() {
  const { data } = await db.auth.getSession();
  if (!data.session) return showSignin('');
  const { data: a, error } = await db.rpc('my_partner_access');
  access = error ? null : a;
  const views = [];
  if (access) {
    (access.chains || []).forEach((c) => views.push({ kind: 'chain', key: 'c:' + c.retailer + ':' + (c.region || ''), label: c.retailer + (c.region ? ' · ' + c.region : '') + (c.role === 'quality' ? ' · QA' : c.role === 'specialist' ? ' · FieldSpec' : ''), retailer: c.retailer, region: c.region, role: c.role }));
    (access.brands || []).forEach((b) => views.push({ kind: 'brand', key: 'b:' + b.id, label: b.name, brand: b }));
  }
  if (!views.length) {
    await db.auth.signOut();
    return showSignin('This email is not linked to a chain or a brand yet, or the email is not confirmed. Ask My Banana to add it.');
  }
  const box = $('views'); box.textContent = '';
  views.forEach((v) => { const b = el('button', { className: 'btn', textContent: (v.kind === 'chain' ? 'Chain: ' : 'Brand: ') + v.label }); b.addEventListener('click', () => open(v, b)); box.append(b); v.btn = b; });
  $('signin').hidden = true; $('store-tabs').hidden = false; view.hidden = false;
  const saved = localStorage.getItem('mb.partner');
  const first = views.find((v) => v.key === saved) || views[0];
  open(first, first.btn);
}
function open(v, btn) {
  current = v; localStorage.setItem('mb.partner', v.key);
  document.querySelectorAll('#views .btn').forEach((b) => b.removeAttribute('aria-current')); btn.setAttribute('aria-current', 'page');
  $('store-name').textContent = '· ' + (v.kind === 'chain' ? (v.role === 'quality' ? 'Retailer QA' : v.role === 'specialist' ? 'FieldSpec' : 'Chain buyer') : 'Brand quality');
  view.textContent = '';
  if (v.kind === 'chain') chainView(v); else brandView(v);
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
$('sign-out').addEventListener('click', async () => { await db.auth.signOut(); showSignin(''); });

// shopper star ratings (1 to 5)
const stars = (v) => '★ ' + Number(v).toFixed(1);
const rateCell = (r, key) => { const n = Number((r || {})['n_' + key] || 0); return n && r[key] != null ? stars(r[key]) + ' (' + n + ')' : '–'; };

// ---------- chain buyer view ----------
// What the coach suggests for one store, from its shopper answers and last daily check.
function suggestion(s) {
  const f = s.fit || {}, n = sum(f);
  const cond = Number((s.home || {}).no_condition || 0) + Number((s.issues || {}).bruising || 0);
  if (n < 5) return { text: 'Not enough answers', kind: '' };
  if (share(f, 'too_green') >= 0.3 && share(f, 'too_green') >= share(f, 'too_ripe')) return { text: 'Riper color', kind: 'brass', dir: 1 };
  if (share(f, 'too_ripe') >= 0.3) return { text: 'Greener color', kind: 'navy', dir: -1 };
  if (cond >= 3) return { text: 'Check handling', kind: 'brass', dir: 0 };
  return { text: 'Keep as is', kind: 'ok', dir: 0 };
}
// The stage most of a store's shoppers need, from their eating plans.
function neededStage(s) {
  const e = s.eating || {}; if (!sum(e)) return null;
  const top = Object.keys(e).sort((a, b) => e[b] - e[a])[0];
  const good = EATING.good[top] || [2, 3];
  return { plan: top, stage: good[0] };
}
// Lead-time guide: fruit arrives at the ordered stage and moves about one stage every N days on the display.
// To have the needed stage on the shelf through the middle of the store's order cycle, order that many stages greener.
function leadTime(s, settings) {
  const need = neededStage(s); if (!need) return null;
  const dps = Number((settings || {}).days_per_stage || 2);
  const cycle = Number(s.order_every_days || 2);
  const back = Math.round((cycle / 2) / dps);
  const order = Math.max(1, need.stage - back);
  return { need, order, cycle, dps, ripening: Number(s.ripening_days || 5) };
}
const nextDelivery = (days) => {
  if (!days || !days.length) return null;
  const order = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const today = new Date().getDay();
  for (let i = 1; i <= 7; i++) { const d = order[(today + i) % 7]; if (days.includes(d)) return DAYS.find((x) => x[0] === d)[1]; }
  return null;
};

async function chainView(v) {
  const days = Number(localStorage.getItem('mb.cdays') || 7);
  const sel = el('select', { ariaLabel: 'Period', style: 'width:auto' }, [[7, 'This week (7 days)'], [30, 'Last 30 days']].map(([d, t]) => el('option', { value: d, textContent: t, selected: d === days })));
  sel.addEventListener('change', () => { localStorage.setItem('mb.cdays', sel.value); view.textContent = ''; chainView(v); });
  const regionSel = el('select', { ariaLabel: 'Region', style: 'width:auto' }, [el('option', { value: '', textContent: 'All regions' })]);
  view.append(el('div', { className: 'head' }, [el('div', { className: 'stack' }, [el('span', { className: 'eyebrow', textContent: v.label }), el('h1', { textContent: 'Weekly demand: what shoppers needed vs what arrived' })]),
    el('div', { className: 'tools no-print' }, [regionSel, sel, (() => { const b = el('button', { className: 'btn', textContent: 'Print or save as PDF' }); b.addEventListener('click', () => window.print()); return b; })()])]));
  const { data, error } = await db.rpc('chain_dashboard', { p_retailer: v.retailer, p_days: days });
  if (error || !data) { view.append(el('div', { className: 'note err', textContent: 'Could not load the chain.' })); return; }
  const all = data.stores || [];
  const regions = [...new Set(all.map((s) => s.region).filter(Boolean))].sort();
  regions.forEach((r) => regionSel.append(el('option', { value: r, textContent: r })));
  const chart = data.chart || {};
  const color = (st) => (st && chart[String(st)] ? 'color ' + chart[String(st)] : null);
  const formBox = el('div', { className: 'stack no-print' });
  const body = el('div', { className: 'stack' });
  view.append(formBox, body);
  if (v.role === 'quality' || access.admin) { const qaBox = el('div', { className: 'stack no-print' }); view.insertBefore(qaBox, formBox); qaInbox(db, v.retailer, toast).then((c) => qaBox.append(c)); }
  if (v.role === 'specialist') formBox.append(el('div', { className: 'note', textContent: 'FieldSpec: use mybanana.app/fieldspec/ in the store to send a concern with the case barcode and hand photos.' }));
  const sentBox = el('div', { className: 'stack no-print' });
  const drawSent = async () => { sentBox.textContent = ''; sentBox.append(await sentList(db, { retailer: v.retailer }, 'Quality concerns sent from ' + v.retailer + ' stores')); };
  const sendBtn = (s) => {
    const b = el('button', { className: 'btn small', textContent: 'Send quality concern' });
    b.addEventListener('click', () => {
      formBox.textContent = '';
      const close = el('button', { className: 'btn small', textContent: 'Close', style: 'align-self:flex-start' });
      close.addEventListener('click', () => { formBox.textContent = ''; });
      formBox.append(concernForm(db, { id: s.id, name: s.name, brand_name: s.brand, retailer: v.retailer }, toast, () => { formBox.textContent = ''; drawSent(); }), close);
      formBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return b;
  };
  const draw = () => {
    body.textContent = '';
    const list = all.filter((s) => !regionSel.value || s.region === regionSel.value);
    if (!list.length) { body.append(el('div', { className: 'card muted', textContent: 'No stores yet for this chain. Stores are linked to a chain by the "Retailer or chain" name in their setup.' })); return; }
    // totals
    const tf = {}, th = {}; let scans = 0;
    list.forEach((s) => { scans += Number(s.scans || 0); Object.entries(s.fit || {}).forEach(([k, n]) => { tf[k] = (tf[k] || 0) + n; }); Object.entries(s.home || {}).forEach(([k, n]) => { th[k] = (th[k] || 0) + n; }); });
    const wavg = (key) => { let t = 0, n = 0; list.forEach((s) => { const r = s.rating || {}, c = Number(r['n_' + key] || 0); if (c && r[key] != null) { t += Number(r[key]) * c; n += c; } }); return n ? { v: t / n, n } : null; };
    const rb = wavg('banana'), rd = wavg('display');
    body.append(el('div', { className: 'tiles' }, [
      tile('Stores', String(list.length), regionSel.value || 'All regions'),
      tile('Shopper scans', String(scans), ''),
      tile('Found a match', sum(tf) ? pct((Number(tf.match || 0) + Number(tf.close || 0)) / sum(tf)) : '–', 'match or close enough'),
      tile('Said too green', sum(tf) ? pct(share(tf, 'too_green')) : '–', ''),
      tile('Said too ripe', sum(tf) ? pct(share(tf, 'too_ripe')) : '–', ''),
      tile('Walked away', String(Number(th.no_ripeness || 0) + Number(th.no_condition || 0)), (th.no_ripeness || 0) + ' ripeness · ' + (th.no_condition || 0) + ' condition'),
      tile('Banana rating', rb ? stars(rb.v) : '–', rb ? rb.n + ' shopper ratings' : 'No ratings yet'),
      tile('Display rating', rd ? stars(rd.v) : '–', rd ? rd.n + ' shopper ratings' : 'No ratings yet'),
    ]));
    // account summary
    const t = el('table', { style: 'min-width:1180px' }, [el('thead', {}, [el('tr', {}, ['Store', 'Region', 'Scans', 'Banana rating', 'Display rating', 'Found a match', 'Too green', 'Too ripe', 'Walked away', 'Shoppers needed', 'Last check showed', 'Coach suggests', ''].map((x) => el('th', { textContent: x })))])]);
    const tb = el('tbody'); t.append(tb);
    list.forEach((s) => {
      const f = s.fit || {}, h = s.home || {}, sug = suggestion(s), need = neededStage(s);
      const last = s.last_check ? 'Stage ' + s.last_check.leading + (color(s.last_check.leading) ? ' (' + color(s.last_check.leading) + ')' : '') : 'No check yet';
      tb.append(el('tr', {}, [
        el('td', {}, [el('strong', { textContent: s.name }), s.brand ? el('div', { className: 'small muted', textContent: s.brand }) : '']), el('td', { textContent: s.region || '' }), el('td', { textContent: String(s.scans) }),
        el('td', { textContent: rateCell(s.rating, 'banana') }), el('td', { textContent: rateCell(s.rating, 'display') }),
        el('td', { textContent: sum(f) ? pct((Number(f.match || 0) + Number(f.close || 0)) / sum(f)) : '–' }), el('td', { textContent: sum(f) ? pct(share(f, 'too_green')) : '–' }), el('td', { textContent: sum(f) ? pct(share(f, 'too_ripe')) : '–' }),
        el('td', { textContent: String(Number(h.no_ripeness || 0) + Number(h.no_condition || 0)) }),
        el('td', { textContent: need ? 'Stage ' + need.stage + (color(need.stage) ? ' (' + color(need.stage) + ')' : '') + ' · ' + (PLAN_LABEL[need.plan] || '') : '–' }),
        el('td', { textContent: last }), el('td', {}, [chip(sug.text, sug.kind)]), el('td', { className: 'no-print' }, [sendBtn(s)])]));
    });
    body.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Account summary' }), el('div', { className: 'scroll' }, [t]),
      el('p', { className: 'small muted', textContent: '"Shoppers needed" is the stage that fits most shoppers\' eating plans. "Last check showed" is the stage the store\'s daily display check read most. Coach suggestions need at least 5 shopper answers.' })]));
    // lead-time guide
    const lt = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Ripening lead-time guide' }),
      el('p', { className: 'small muted', textContent: 'Starting example: on the display, bananas move about one stage every ' + Number((data.settings || {}).days_per_stage || 2) + ' days. Each store\'s delivery days, order cycle and ripening cycle come from its setup and can be changed by My Banana.' })]);
    const lr = el('tbody');
    list.forEach((s) => {
      const g = leadTime(s, data.settings);
      const when = nextDelivery(s.delivery_days);
      const sched = (s.delivery_days && s.delivery_days.length ? s.delivery_days.map((d) => (DAYS.find((x) => x[0] === d) || [])[1]).join(', ') : 'Days not set') + ' · every ' + s.order_every_days + ' day' + (s.order_every_days === 1 ? '' : 's');
      const advice = g ? 'Order Stage ' + g.order + (color(g.order) ? ' (' + color(g.order) + ')' : '') + (when ? ' for the ' + when + ' delivery' : '') + ' so the display shows Stage ' + g.need.stage + ' through the order cycle.' : 'Not enough shopper answers yet.';
      lr.append(el('tr', {}, [el('td', { textContent: s.name }), el('td', { textContent: sched }), el('td', { textContent: s.supplier || 'Not set' }), el('td', { textContent: s.ripening_days + ' days' }), el('td', { textContent: advice })]));
    });
    lt.append(el('div', { className: 'scroll' }, [el('table', { style: 'min-width:760px' }, [el('thead', {}, [el('tr', {}, ['Store', 'Deliveries', 'Supplier or DC', 'Ripening cycle', 'What to order'].map((x) => el('th', { textContent: x })))]), lr])]),
      el('p', { className: 'small muted', textContent: 'A guide, not a promise: real ripening depends on temperature and handling. When the supplier ripens to order, place the order at least one ripening cycle ahead.' }));
    body.append(lt);
  };
  regionSel.addEventListener('change', draw);
  draw();
  view.append(sentBox); drawSent();
  const askBox = el('div', { className: 'stack' }); view.append(askBox); askChain(db, v.retailer, askBox, toast, days);
  // photo guide
  const pg = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Photo guide: stages and problems' }),
    el('p', { className: 'small muted', textContent: 'Real shopper scan photos from your stores, labeled by stage and by what the shopper reported. Use it to learn what each stage and problem looks like.' })]);
  view.append(pg);
  const { data: guide } = await db.rpc('photo_guide', { p_retailer: v.retailer });
  const reps = (guide && guide.reports) || [];
  if (!reps.length) { pg.append(el('p', { className: 'muted', textContent: 'No photos yet.' })); return; }
  STAGES.forEach((st) => {
    const mine = reps.filter((r) => r.stage === st.num).slice(0, 6);
    if (!mine.length) return;
    pg.append(el('h3', { textContent: 'Stage ' + st.num + ': ' + st.name, style: 'margin:8px 0 0;font-size:15px' }),
      el('div', { className: 'photos' }, mine.map((r) => photoBox(r.photo, (r.issues || []).map((i) => ISSUES[i] || i).join(', ')))));
  });
}

// ---------- producer view: brand shelf feedback ----------
async function brandView(v) {
  const days = Number(localStorage.getItem('mb.bdays') || 30);
  const sel = el('select', { ariaLabel: 'Period', style: 'width:auto' }, [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(([d, t]) => el('option', { value: d, textContent: t, selected: d === days })));
  sel.addEventListener('change', () => { localStorage.setItem('mb.bdays', sel.value); view.textContent = ''; brandView(v); });
  view.append(el('div', { className: 'head' }, [el('div', { className: 'stack' }, [el('span', { className: 'eyebrow', textContent: v.brand.name + ' · brand shelf feedback' }), el('h1', { textContent: 'Your fruit through your shoppers\' eyes' })]),
    el('div', { className: 'tools no-print' }, [sel, (() => { const b = el('button', { className: 'btn', textContent: 'Print or save as PDF' }); b.addEventListener('click', () => window.print()); return b; })()])]));
  view.append(await producerInbox(db, v.brand.id, v.brand.name, toast));
  const mystery = el('div', { className: 'stack' }); view.append(mystery); mysteryManage(db, v.brand, mystery, toast);
  const askBox = el('div', { className: 'stack' }); view.append(askBox); askBrand(db, v.brand, askBox, toast, days);
  const { data: d, error } = await db.rpc('producer_dashboard', { p_brand: v.brand.id, p_days: days });
  if (error || !d) { view.append(el('div', { className: 'note err', textContent: 'Could not load brand shelf feedback.' })); return; }
  if (d.off) { view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Brand shelf feedback is not switched on' }), el('p', { className: 'muted', textContent: 'Brand shelf feedback is a paid option. Contact My Banana to switch it on for ' + v.brand.name + '. You can still write your brand messages below.' })])); return brandMessages(v); }
  const per100 = d.scans ? Math.round((d.problem_reports / d.scans) * 1000) / 10 : 0;
  view.append(el('div', { className: 'tiles' }, [
    tile('Said "looks great"', d.reports ? pct(d.looks_great / d.reports) : '–', 'of ' + d.reports + ' shopper reports'),
    tile('Problem reports per 100 scans', d.scans ? String(per100) : '–', d.scans + ' scans of ' + v.brand.name),
    tile('Walked away: condition', String((d.home || {}).no_condition || 0), 'shoppers who put the fruit back'),
    tile('Said too green', sum(d.fit) ? pct(share(d.fit, 'too_green')) : '–', ''),
    tile('Said too ripe', sum(d.fit) ? pct(share(d.fit, 'too_ripe')) : '–', ''),
    tile('Banana rating', (d.ratings || {}).banana != null ? stars(d.ratings.banana) : '–', Number((d.ratings || {}).n_banana || 0) ? d.ratings.n_banana + ' shopper ratings' : 'No ratings yet'),
    tile('Store display rating', (d.ratings || {}).display != null ? stars(d.ratings.display) : '–', Number((d.ratings || {}).n_display || 0) ? d.ratings.n_display + ' shopper ratings' : 'No ratings yet'),
  ]));
  const iss = d.issues || {};
  const bars = el('div', { className: 'bars' });
  Object.keys(ISSUES).filter((k) => k !== 'looks_great').forEach((k) => { const n = Number(iss[k] || 0); const t = Math.max(1, d.reports); bars.append(el('div', { textContent: ISSUES[k] }), el('div', { className: 'track' }, [el('div', { style: 'width:' + Math.round(n / t * 100) + '%' })]), el('div', { className: 'val', textContent: String(n) })); });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'What shoppers reported' }), d.reports ? bars : el('p', { className: 'muted', textContent: 'No shopper reports yet.' })]));
  // supply or store
  const groups = d.groups || [];
  const bySup = {};
  groups.forEach((g) => { (bySup[g.supplier] = bySup[g.supplier] || []).push(g); });
  const tb = el('tbody');
  Object.keys(bySup).sort().forEach((sup) => {
    const gs = bySup[sup];
    const rate = (g) => (g.scans ? g.problems / g.scans : 0);
    const allHigh = gs.length > 1 && gs.every((g) => g.scans >= 5 && rate(g) >= 0.1);
    gs.forEach((g) => {
      const others = gs.filter((x) => x !== g);
      const othersRate = others.length ? others.reduce((t, x) => t + rate(x), 0) / others.length : 0;
      let sig = chip('Normal', 'ok');
      if (allHigh) sig = chip('All stores: check upstream', 'bad');
      else if (others.length && g.problems >= 3 && rate(g) >= 0.1 && rate(g) >= othersRate * 2) sig = chip('This store only: after delivery', 'brass');
      else if (g.problems >= 3 && rate(g) >= 0.1) sig = chip('Watch', 'brass');
      tb.append(el('tr', {}, [el('td', { textContent: sup }), el('td', { textContent: g.store }), el('td', { textContent: g.rating && g.rating.n ? stars(g.rating.banana) + ' · ' + (g.rating.display != null ? stars(g.rating.display) : '–') : '–' }), el('td', { textContent: g.top_issue ? ISSUES[g.top_issue] || g.top_issue : 'None' }),
        el('td', { textContent: g.scans ? String(Math.round(rate(g) * 1000) / 10) : '–' }), el('td', {}, [sig])]));
    });
  });
  if (!groups.length) tb.append(el('tr', {}, [el('td', { colSpan: 6, className: 'muted', textContent: 'No store scans of this brand yet.' })]));
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Supply or store?' }),
    el('p', { className: 'small muted', textContent: 'Stores grouped by supplier or distribution center. One store rising alone points after delivery; all stores in a group rising together points upstream. A clue, not proof.' }),
    el('div', { className: 'scroll' }, [el('table', { style: 'min-width:640px' }, [el('thead', {}, [el('tr', {}, ['Supplier or DC', 'Store', 'Bananas · display', 'Top problem', 'Problems per 100 scans', 'Signal'].map((x) => el('th', { textContent: x })))]), tb])]),
    el('p', { className: 'small muted', textContent: 'Stores show as "Store A", "Store B" unless the store gave permission to be named. Shopper reports are opinions with photos, not inspections.' })]));
  const ph = (d.photos || []).filter((p) => p.photo);
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Latest shopper photos' }),
    ph.length ? el('div', { className: 'photos' }, ph.map((p) => photoBox(p.photo, (p.issues || []).map((i) => ISSUES[i] || i).join(', ') + (p.stage ? ' · Stage ' + p.stage : '')))) : el('p', { className: 'muted', textContent: 'No photos yet.' })]));
  await storeToHome(v, days);
  brandMessages(v);
}

// Brand self-service: the producer writes its thank-you message and tips; My Banana approves before shoppers see them.
const KIND = { thank_you: 'Thank-you message', ripeness: 'Ripeness tip', storage: 'Storage tip' };
const STATUS = { draft: 'Draft', pending_review: 'Waiting for My Banana approval', approved: 'Approved', published: 'Live for shoppers', archived: 'Archived' };
async function brandMessages(v) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Your brand messages' }),
    el('p', { className: 'small muted', textContent: 'Write the thank-you message shoppers see after they answer, and short tips. My Banana reviews each one before shoppers see it. Your messages show at stores that carry ' + v.brand.name + ' while your education agreement is active.' })]);
  view.append(card);
  const { data, error } = await db.from('brand_content').select('id,kind,title,body,approval_status,updated_at').eq('brand_id', v.brand.id).in('kind', Object.keys(KIND)).order('updated_at', { ascending: false });
  if (error) { card.append(el('div', { className: 'note err', textContent: 'Could not load your messages.' })); return; }
  const kind = el('select', { id: 'bm-kind' }, Object.entries(KIND).map(([k, t]) => el('option', { value: k, textContent: t })));
  const title = el('input', { type: 'text', id: 'bm-title', maxLength: 120, placeholder: 'e.g. Thank you from ' + v.brand.name });
  const body = el('textarea', { id: 'bm-body', rows: 3, maxLength: 600 });
  let editing = null;
  const send = el('button', { className: 'btn primary', textContent: 'Send for approval' });
  send.addEventListener('click', async () => {
    if (!title.value.trim()) return toast('Add a title.');
    const row = { brand_id: v.brand.id, kind: kind.value, title: title.value.trim(), body: body.value.trim() || null, approval_status: 'pending_review', sponsored_disclosure: true, updated_at: new Date().toISOString() };
    const { error: e } = editing ? await db.from('brand_content').update(row).eq('id', editing) : await db.from('brand_content').insert(row);
    if (e) return toast('Could not send. Only drafts and messages waiting for approval can be changed.');
    toast('Sent to My Banana for approval.', true); view.textContent = ''; brandView(v);
  });
  const fld = (label, input) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input]);
  card.append(el('div', { className: 'grid-form' }, [fld('Type', kind), fld('Title', title)]), fld('Message', body), el('div', { className: 'acts' }, [send]));
  const tb = el('tbody');
  (data || []).forEach((c) => {
    const ed = el('button', { className: 'btn small', textContent: 'Edit', disabled: !['draft', 'pending_review'].includes(c.approval_status) });
    ed.addEventListener('click', () => { editing = c.id; kind.value = c.kind; title.value = c.title || ''; body.value = c.body || ''; send.textContent = 'Send changes for approval'; title.focus(); });
    tb.append(el('tr', {}, [el('td', { textContent: KIND[c.kind] }), el('td', {}, [el('strong', { textContent: c.title }), c.body ? el('div', { className: 'small muted', textContent: c.body }) : '']), el('td', { textContent: STATUS[c.approval_status] || c.approval_status }), el('td', {}, [ed])]));
  });
  if (!(data || []).length) tb.append(el('tr', {}, [el('td', { colSpan: 4, className: 'muted', textContent: 'No messages yet.' })]));
  card.append(el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Type', 'Message', 'Status', ''].map((x) => el('th', { textContent: x })))]), tb])]));
}

boot();

// Home Mode: what happens to the fruit after purchase. Combined figures only; opens once the brand has enough followed bunches.
const HOME_OUT = { as_planned: 'Eaten as planned', too_fast: 'Ripened too fast', too_slow: 'Ripened too slowly', problem: 'Problem inside the peel' };
async function storeToHome(v, days) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'From store to home' }),
    el('p', { className: 'small muted', textContent: 'Shoppers who take a bunch home can follow it and scan it again in their kitchen. These are shopper observations, not inspections; home temperatures vary.' })]);
  view.append(card);
  const { data: r, error } = await db.rpc('home_report', { p_brand: v.brand.id, p_days: Math.max(days, 30) });
  if (error || !r) { card.append(el('div', { className: 'note err', textContent: 'Could not load store-to-home results.' })); return; }
  if (r.locked) { card.append(el('p', { textContent: r.followed + ' of ' + r.needed + ' followed bunches so far. Results show here once ' + v.brand.name + ' reaches ' + r.needed + ', so early numbers don\'t mislead.' })); return; }
  const o = r.outcomes || {}, ans = r.closed_with_answer || 0, dtr = r.days_to_ripe || {};
  card.append(el('div', { className: 'tiles' }, [
    tile('Bunches followed home', String(r.bunches), 'in this period'),
    tile('"Eaten as planned"', ans ? pct((o.as_planned || 0) / ans) : '–', ans + ' answers'),
    tile('Stage 2 to Ripe Ready', dtr[2] ? dtr[2].days + ' days' : '–', dtr[2] ? dtr[2].n + ' bunches' : ''),
    tile('Stage 1 to Ripe Ready', dtr[1] ? dtr[1].days + ' days' : '–', dtr[1] ? dtr[1].n + ' bunches' : ''),
    tile('Problems found at home', String(o.problem || 0), '')]));
  const tb = el('tbody');
  (r.stores || []).forEach((s) => tb.append(el('tr', {}, [s.store, String(s.bunches), String(s.answered), s.answered ? pct(s.as_planned / s.answered) : '–', String(s.problems), s.days_to_ripe == null ? '–' : s.days_to_ripe + ' days'].map((x) => el('td', { textContent: x })))));
  if (!(r.stores || []).length) tb.append(el('tr', {}, [el('td', { colSpan: 6, className: 'muted', textContent: 'No followed bunches in this period.' })]));
  card.append(el('div', { className: 'scroll' }, [el('table', { style: 'min-width:600px' }, [el('thead', {}, [el('tr', {}, ['Store', 'Bunches', 'Answered', 'Eaten as planned', 'Problems', 'Avg days to Ripe Ready'].map((x) => el('th', { textContent: x })))]), tb])]),
    el('p', { className: 'small muted', textContent: Object.keys(HOME_OUT).map((k) => HOME_OUT[k] + ': ' + (o[k] || 0)).join(' · ') + '. Stores show as "Store A", "Store B" unless the store gave permission to be named.' }));
  const probs = (r.problems || []).filter((p) => p.photo || p.note);
  if (probs.length) {
    const grid = el('div', { className: 'photos' });
    probs.forEach((p) => {
      const box = el('figure', { style: 'margin:0', className: 'stack' }, [el('figcaption', { className: 'small', textContent: [p.store, 'bought at Stage ' + p.stage_start, p.note].filter(Boolean).join(' · ') })]);
      if (p.photo) db.storage.from('home-photos').createSignedUrl(p.photo, 3600).then(({ data: u }) => { if (u && u.signedUrl) box.prepend(el('img', { src: u.signedUrl, alt: 'Problem found at home', style: 'width:100%;height:160px;object-fit:cover;border-radius:6px' })); });
      grid.append(box);
    });
    card.append(el('h3', { textContent: 'Problems found at home' }), grid);
  }
}
