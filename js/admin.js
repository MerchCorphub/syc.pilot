// Scan Your Color pilot: admin pages (sign-in required)
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, PHOTO_BUCKET, STAGES, SCAN, READER, EATING } from './config.js';
import { readSource, REFS } from './reader.js';
import { effectiveRefs } from './classify.js';
import { couponsAdminTab } from './coupons-admin.js';
import { homeAdminTab, newsAdminTab } from './home-admin.js';
import { mysteryManage } from './mystery-manage.js';
import { askAdminTab } from './ask-admin.js';
import { shortsAdminTab } from './shorts-admin.js';
import { socialAdminTab } from './social-admin.js';

const db = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
const view = $('view');
const stageName = (n) => { const s = STAGES.find((x) => x.num === n); return s ? 'Stage ' + n + ': ' + s.name : ''; };
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '0%');
const fmt = (iso, tz) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', timeZone: tz || undefined }); }
  catch (e) { return new Date(iso).toLocaleString(); }
};
let toastTimer = null;
function toast(msg, good) {
  const t = $('toast');
  t.textContent = msg; t.className = 'toast note ' + (good ? 'ok' : 'err'); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

// ---------- sign in ----------
function authMsg(text) { const m = $('auth-msg'); m.textContent = text; m.hidden = !text; }
async function boot() {
  const { data } = await db.auth.getSession();
  if (!data.session) return showSignin('');
  const { data: ok, error } = await db.rpc('am_i_admin');
  if (error || ok !== true) {
    await db.auth.signOut();
    return showSignin('This account is not on the admin list, or its email is not confirmed yet.');
  }
  $('signin').hidden = true; $('tabs').hidden = false; view.hidden = false;
  openTab('data');
  refreshSignupCount();
}
function showSignin(msg) { $('signin').hidden = false; $('tabs').hidden = true; view.hidden = true; authMsg(msg); }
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
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));
function openTab(tab) {
  document.querySelectorAll('[data-tab]').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  view.textContent = '';
  ({ data: dataTab, survey: surveyTab, library: libraryTab, stores: storesTab, signups: signupsTab, quality: qualityTab, audio: audioTab, coupons: () => couponsAdminTab(db, view, toast), rewards: rewardsTab, home: () => homeAdminTab(db, view, toast), news: () => newsAdminTab(db, view, toast), mystery: mysteryTab, ask: () => askAdminTab(db, view, toast), shorts: () => shortsAdminTab(db, view, toast), social: () => socialAdminTab(db, view, toast) })[tab]();
}

// ---------- pilot data ----------
const filters = { range: 'all', store: 'all', log: 'all' };
let cache = null;

async function loadData() {
  let from = null;
  if (filters.range === '7') from = new Date(Date.now() - 7 * 86400000);
  if (filters.range === 'today') { from = new Date(); from.setHours(0, 0, 0, 0); }
  let q = db.from('scan_attempts').select(
    'id,created_at,phone_time,phone_timezone,result,failure_reason,try_anyway,device_id,shopper_id,store_id,store_name_typed,session_id,eating_time,brand_id,' +
    'devices(phone_model,os,browser),stores(name),brands(name),' +
    'scans(id,stage,saved,shopper_match,shopper_stage,reader_version,color_values,eating_time,match_category,fit_answer,take_home,scan_photos(id,storage_path,photo_deleted_at))'
  ).order('created_at', { ascending: false }).limit(5000);
  let a = db.from('survey_answers').select('id,question_id,question_text_asked,answer,scan_id,created_at').order('created_at', { ascending: false }).limit(10000);
  if (from) { q = q.gte('created_at', from.toISOString()); a = a.gte('created_at', from.toISOString()); }
  let qr = db.from('quality_reports').select('id,scan_id,store_id,store_name_typed,brand_id,stage,issues,note,phone_time,phone_timezone,created_at,is_sample').order('created_at', { ascending: false }).limit(5000);
  if (from) qr = qr.gte('created_at', from.toISOString());
  let ev = db.from('engagement_events').select('event,brand_id,sponsored,created_at').order('created_at', { ascending: false }).limit(20000);
  if (from) ev = ev.gte('created_at', from.toISOString());
  const [att, ans, shop, shopScans, stores, weak, events, quality, brandList] = await Promise.all([
    q, a,
    db.from('shoppers').select('id,first_name,contact,contact_ok,created_at').order('created_at', { ascending: false }).limit(5000),
    db.from('scan_attempts').select('shopper_id,result').not('shopper_id', 'is', null).limit(20000),
    db.from('stores').select('id,name,retailer,brands_may_see').order('name'),
    db.from('weak_camera_phones').select('phone_model'),
    ev, qr,
    db.from('brands').select('id,name'),
  ]);
  if (att.error) throw att.error;
  const rows = (att.data || []).map((r) => Object.assign(r, {
    scan: Array.isArray(r.scans) ? r.scans[0] || null : r.scans || null,
    storeLabel: (r.stores && r.stores.name) || r.store_name_typed || 'Not given',
  }));
  cache = { rows, events: events.data || [], answers: ans.data || [], shoppers: (shop.data || []).length, shopperList: shop.data || [], shopperScans: shopScans.data || [], stores: stores.data || [], weak: (weak.data || []).map((x) => x.phone_model),
    quality: quality.error ? null : quality.data || [], brandNames: Object.fromEntries((brandList.data || []).map((b) => [b.id, b.name])) };
}

async function dataTab() {
  view.append(el('p', { className: 'muted', textContent: 'Loading pilot data…' }));
  try { await loadData(); } catch (e) { view.textContent = ''; view.append(el('div', { className: 'note err', textContent: 'Could not load pilot data: ' + (e.message || e) })); return; }
  drawData();
}

function filteredRows() {
  return cache.rows.filter((r) => filters.store === 'all' || (filters.store === 'typed' ? !r.store_id && r.store_name_typed : r.store_id === filters.store));
}

function drawData() {
  view.textContent = '';
  const rows = filteredRows();
  const scanIds = new Set(rows.filter((r) => r.scan).map((r) => r.scan.id));
  const answers = filters.store === 'all' ? cache.answers : cache.answers.filter((a) => scanIds.has(a.scan_id));
  const ok = rows.filter((r) => r.result === 'success');
  const savedRows = rows.filter((r) => r.scan && r.scan.saved);

  // header + filters
  const range = el('select', { id: 'f-range' }, [['all', 'Whole pilot'], ['7', 'Last 7 days'], ['today', 'Today']].map(([v, t]) => el('option', { value: v, textContent: t, selected: filters.range === v })));
  range.addEventListener('change', () => { filters.range = range.value; view.textContent = ''; dataTab(); });
  const store = el('select', { id: 'f-store' }, [el('option', { value: 'all', textContent: 'All stores' })]
    .concat(cache.stores.map((s) => el('option', { value: s.id, textContent: s.name, selected: filters.store === s.id })))
    .concat([el('option', { value: 'typed', textContent: 'Typed by shopper', selected: filters.store === 'typed' })]));
  store.addEventListener('change', () => { filters.store = store.value; drawData(); });
  const exportAll = el('button', { className: 'btn primary small', textContent: 'Export scan log (CSV)' });
  exportAll.addEventListener('click', () => exportCsv(logRows(rows)));
  view.append(el('div', { className: 'head' }, [
    el('div', { className: 'stack', style: 'flex:1 1 420px' }, [el('h1', { textContent: 'Pilot data' }),
      el('p', { className: 'muted', textContent: 'Scan attempts, saved scans, phone details, registrations and survey answers stored in Supabase.' })]),
    el('div', { className: 'tools' }, [el('label', { className: 'small muted', htmlFor: 'f-range', textContent: 'Date range' }), range,
      el('label', { className: 'small muted', htmlFor: 'f-store', textContent: 'Store' }), store, exportAll])]));

  // totals
  const tile = (label, value) => el('div', { className: 'tile' }, [el('div', { className: 'label', textContent: label }), el('div', { className: 'fig', textContent: String(value) })]);
  view.append(el('div', { className: 'tiles' }, [
    tile('Scan attempts', rows.length), tile('Successful scans', ok.length), tile('Saved scans', savedRows.length),
    tile('Registered shoppers', cache.shoppers), tile('Surveys completed', new Set(answers.map((a) => a.scan_id || a.id)).size)]));

  // usage
  const perPhone = {}; const days = new Set();
  rows.forEach((r) => { perPhone[r.device_id] = (perPhone[r.device_id] || 0) + 1; days.add((r.phone_time || r.created_at).slice(0, 10)); });
  const phones = Object.values(perPhone);
  const mini = (label, value) => el('div', { className: 'tile', style: 'padding:12px' }, [el('div', { className: 'small muted', textContent: label }), el('div', { className: 'fig', textContent: String(value) })]);
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'How often shoppers use it' }), el('div', { className: 'tiles' }, [
    mini('Scans per active day', days.size ? (rows.length / days.size).toFixed(1) : '0'),
    mini('Phones that scanned once', phones.filter((n) => n === 1).length),
    mini('Phones that came back', phones.filter((n) => n > 1).length),
    mini('Average scans per phone', phones.length ? (rows.length / phones.length).toFixed(1) : '0')])]));

  // Ready When You Are: eating plans and how the scans matched them
  const planLabel = (k) => { const o = EATING.options.find((x) => x.key === k); return o ? o.label : 'Not chosen'; };
  const planned = ok.filter((r) => r.scan && r.scan.eating_time);
  const planBars = el('div', { className: 'bars' });
  EATING.options.forEach((o) => {
    const n = planned.filter((r) => r.scan.eating_time === o.key).length;
    planBars.append(el('div', { textContent: o.label }), el('div', { className: 'track' }, [el('div', { style: 'width:' + pct(n, planned.length) })]), el('div', { className: 'val', textContent: n + ' · ' + pct(n, planned.length) }));
  });
  const top = EATING.options.map((o) => [o.label, planned.filter((r) => r.scan.eating_time === o.key).length]).sort((a, b) => b[1] - a[1])[0];
  const good = planned.filter((r) => r.scan.match_category === 'good_match').length;
  const sess = {}; rows.forEach((r) => { if (r.session_id) sess[r.session_id] = (sess[r.session_id] || 0) + 1; });
  const sessCounts = Object.values(sess);
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'When shoppers want to eat their bananas' }),
    el('div', { className: 'tiles' }, [
      mini('Most chosen timeframe', planned.length && top[1] ? top[0] : 'None yet'),
      mini('Scans that were a Good Match', planned.length ? pct(good, planned.length) : 'None yet'),
      mini('May Be Ready Earlier', planned.filter((r) => r.scan.match_category === 'ready_earlier').length),
      mini('May Need More Time', planned.filter((r) => r.scan.match_category === 'needs_more_time').length),
      mini('Scans per shopping session', sessCounts.length ? (sessCounts.reduce((t, n) => t + n, 0) / sessCounts.length).toFixed(1) : 'None yet')]),
    planBars]));

  // brands picked and brand education engagement
  const brandCounts = {};
  rows.forEach((r) => { const n = (r.brands && r.brands.name) || 'No brand chosen'; brandCounts[n] = (brandCounts[n] || 0) + 1; });
  const brandBars = el('div', { className: 'bars' });
  Object.keys(brandCounts).sort((x, y) => brandCounts[y] - brandCounts[x]).forEach((n) => brandBars.append(el('div', { textContent: n }), el('div', { className: 'track' }, [el('div', { style: 'width:' + pct(brandCounts[n], rows.length) })]), el('div', { className: 'val', textContent: brandCounts[n] + ' · ' + pct(brandCounts[n], rows.length) })));
  const evCount = (name) => cache.events.filter((e) => e.event === name).length;
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Brands and brand education' }),
    el('div', { className: 'tiles' }, [mini('Brand picked', evCount('brand_selected')), mini('Brand step skipped', evCount('brand_skipped')), mini('Tips shown on results', evCount('education_shown')), mini('Learn More opened', evCount('learn_more_opened')), mini('Brand website opened', evCount('website_opened'))]),
    el('p', { className: 'small muted', textContent: 'Scan attempts by brand' + (filters.store === 'all' ? '' : ' for this store') + '. The five counts above are anonymous events for all stores in the date range.' }),
    rows.length ? brandBars : el('p', { className: 'muted', textContent: 'No scans yet.' })]));

  // stage spread + phones
  const bars = el('div', { className: 'bars' });
  STAGES.forEach((s) => {
    const n = ok.filter((r) => r.scan && r.scan.stage === s.num).length;
    bars.append(el('div', { textContent: 'Stage ' + s.num }), el('div', { className: 'track' }, [el('div', { style: 'width:' + pct(n, ok.length) })]), el('div', { className: 'val', textContent: n + ' · ' + pct(n, ok.length) }));
  });
  const checked = ok.filter((r) => r.scan && r.scan.shopper_match !== null);
  const agreed = checked.filter((r) => r.scan.shopper_match).length;
  const stageCard = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Color stages scanned' }), bars,
    el('p', { className: 'small muted', textContent: checked.length ? 'Shoppers agreed with the result on ' + agreed + ' of ' + checked.length + ' checked scans (' + pct(agreed, checked.length) + ').' : 'No shopper checks yet.' })]);

  const groups = {};
  rows.forEach((r) => {
    const d = r.devices || {}; const k = [d.phone_model || 'Unknown', d.os || '', d.browser || ''].join('|');
    groups[k] = groups[k] || { model: d.phone_model || 'Unknown', sys: [d.os, d.browser].filter(Boolean).join(' · '), n: 0, ok: 0 };
    groups[k].n++; if (r.result === 'success') groups[k].ok++;
  });
  const ptable = el('table', {}, [el('thead', {}, [el('tr', {}, ['Phone model', 'System · browser', 'Attempts', 'Succeeded', 'Camera warning'].map((t) => el('th', { textContent: t })))])]);
  const pbody = el('tbody'); ptable.append(pbody);
  Object.values(groups).sort((a, b) => b.n - a.n).forEach((g) => {
    const on = cache.weak.includes(g.model);
    const b = el('button', { className: 'btn small', textContent: on ? 'Stop warning' : 'Warn shoppers' });
    b.addEventListener('click', async () => {
      const res = on ? await db.from('weak_camera_phones').delete().eq('phone_model', g.model) : await db.from('weak_camera_phones').insert({ phone_model: g.model });
      if (res.error) return toast('Could not change the warning.');
      cache.weak = on ? cache.weak.filter((m) => m !== g.model) : cache.weak.concat(g.model); drawData();
    });
    pbody.append(el('tr', {}, [el('td', { textContent: g.model }), el('td', { textContent: g.sys }), el('td', { textContent: g.n }), el('td', { textContent: pct(g.ok, g.n) }), el('td', {}, [b])]));
  });
  if (!rows.length) pbody.append(el('tr', {}, [el('td', { colSpan: 5, className: 'muted', textContent: 'No scans yet.' })]));
  view.append(el('div', { className: 'cols' }, [stageCard, el('div', { className: 'card stack' }, [el('h2', { textContent: 'Phones: which ones scan well' }), el('div', { className: 'scroll' }, [ptable])])]));

  // scan log
  const logFilter = (v, t) => { const b = el('button', { className: 'btn small', textContent: t }); if (filters.log === v) b.style.cssText = 'background:var(--navy-tint);border-color:var(--navy)'; b.addEventListener('click', () => { filters.log = v; drawData(); }); return b; };
  const shown = logRows(rows);
  const exp = el('button', { className: 'btn primary small', textContent: 'Export scan log (CSV)' }); exp.addEventListener('click', () => exportCsv(shown));
  const del = el('button', { className: 'btn danger small', textContent: 'Delete selected' }); del.addEventListener('click', () => deleteSelected());
  const table = el('table', { style: 'min-width:1400px' }, [el('thead', {}, [el('tr', {}, ['Select', 'Phone date · time', 'Store', 'Result', 'Stage', 'Brand', 'Eating plan', 'Plan match', 'Photo', 'Shopper check', 'Phone', 'Shopper', 'Saved', 'Survey'].map((t) => el('th', { textContent: t })))])]);
  const body = el('tbody'); table.append(body);
  const answered = new Set(cache.answers.map((a) => a.scan_id));
  shown.slice(0, 500).forEach((r) => {
    const s = r.scan; const d = r.devices || {};
    const photos = s ? (s.scan_photos || []).filter((p) => !p.photo_deleted_at) : [];
    const photoCell = el('td');
    if (photos.length) photos.forEach((p, i) => { const b = el('button', { className: 'btn link', style: 'min-height:24px;padding:0 6px 0 0', textContent: 'View ' + (i + 1) }); b.addEventListener('click', () => openPhoto(p.storage_path)); photoCell.append(b); });
    else photoCell.textContent = s && (s.scan_photos || []).length ? 'Deleted' : 'None';
    body.append(el('tr', {}, [
      el('td', {}, [el('input', { type: 'checkbox', className: 'pick', value: r.id, ariaLabel: 'Select this scan' })]),
      el('td', { textContent: fmt(r.phone_time || r.created_at, r.phone_timezone) }),
      el('td', { textContent: r.storeLabel }),
      el('td', {}, [el('span', { className: 'chip ' + (r.result === 'success' ? 'ok' : 'bad'), textContent: r.result === 'success' ? 'Success' : 'Failed' }), r.failure_reason ? el('div', { className: 'small muted', textContent: r.failure_reason }) : '']),
      el('td', { textContent: s ? stageName(s.stage) : 'None' }),
      el('td', { textContent: (r.brands && r.brands.name) || 'None' }),
      el('td', { textContent: planLabel((s && s.eating_time) || r.eating_time) }),
      el('td', { textContent: s && s.match_category ? EATING.categories[s.match_category] : 'None' }),
      photoCell,
      el('td', { textContent: !s || s.shopper_match === null ? 'None' : s.shopper_match ? 'Agreed' : 'Said stage ' + (s.shopper_stage || '?') }),
      el('td', { textContent: [d.phone_model, d.os, d.browser].filter(Boolean).join(' · ') }),
      el('td', { textContent: r.shopper_id ? 'Registered' : 'Not registered' }),
      el('td', { textContent: s && s.saved ? 'Yes' : 'No' }),
      el('td', { textContent: s && answered.has(s.id) ? 'Done' : 'None' })]));
  });
  if (!shown.length) body.append(el('tr', {}, [el('td', { colSpan: 14, className: 'muted', textContent: 'No scans match.' })]));
  view.append(el('div', { className: 'card stack' }, [
    el('div', { className: 'q-head' }, [el('h2', { textContent: 'Scan log' }), el('div', { className: 'tools' }, [logFilter('all', 'All attempts'), logFilter('saved', 'Saved only'), logFilter('failed', 'Failed only'), exp, del])]),
    el('p', { className: 'small muted', textContent: 'Photos are deleted automatically after 120 to 150 days. Records stay until you delete them here.' + (shown.length > 500 ? ' Showing the newest 500 of ' + shown.length + '; the export has all of them.' : '') }),
    el('div', { className: 'scroll' }, [table])]));

  // registered shoppers (all dates; admins only)
  const scansBy = {};
  cache.shopperScans.forEach((x) => { const c = (scansBy[x.shopper_id] = scansBy[x.shopper_id] || { n: 0, ok: 0 }); c.n++; if (x.result === 'success') c.ok++; });
  const sList = cache.shopperList;
  const sExp = el('button', { className: 'btn primary small', textContent: 'Export registered shoppers (CSV)' }); sExp.addEventListener('click', () => exportShoppers(sList, scansBy));
  const sTable = el('table', { style: 'min-width:720px' }, [el('thead', {}, [el('tr', {}, ['Registered', 'First name', 'Email or mobile', 'May contact', 'Scan attempts', 'Successful scans'].map((t) => el('th', { textContent: t })))])]);
  const sBody = el('tbody'); sTable.append(sBody);
  sList.slice(0, 500).forEach((p) => { const c = scansBy[p.id] || { n: 0, ok: 0 };
    sBody.append(el('tr', {}, [fmt(p.created_at), p.first_name || 'Not given', p.contact || 'Not given', p.contact_ok ? 'Yes' : 'No', c.n, c.ok].map((t) => el('td', { textContent: String(t) })))); });
  if (!sList.length) sBody.append(el('tr', {}, [el('td', { colSpan: 6, className: 'muted', textContent: 'No one has registered yet.' })]));
  view.append(el('div', { className: 'card stack' }, [el('div', { className: 'head' }, [el('h2', { textContent: 'Registered shoppers' }), el('div', { className: 'tools' }, [sExp])]),
    el('p', { className: 'small muted', textContent: 'Everyone who registered, for all dates. Contact someone only when May contact says Yes. This is personal information: keep exports private.' + (sList.length > 500 ? ' Showing the newest 500 of ' + sList.length + '; the export has all of them.' : '') }),
    el('div', { className: 'scroll' }, [sTable])]));

  // survey answers
  const byQ = {};
  answers.forEach((a) => { (byQ[a.question_text_asked] = byQ[a.question_text_asked] || []).push(a.answer); });
  const qCards = Object.keys(byQ).map((text) => {
    const list = byQ[text]; const counts = {}; const typed = [];
    list.forEach((v) => (Array.isArray(v) ? v : [v]).forEach((x) => { const s = String(x); if (s.length > 40) typed.push(s); else counts[s] = (counts[s] || 0) + 1; }));
    const b = el('div', { className: 'bars' });
    Object.keys(counts).sort((x, y) => counts[y] - counts[x]).forEach((k) => b.append(el('div', { textContent: k }), el('div', { className: 'track' }, [el('div', { style: 'width:' + pct(counts[k], list.length) })]), el('div', { className: 'val', textContent: counts[k] + ' · ' + pct(counts[k], list.length) })));
    const card = el('div', { className: 'card stack' }, [el('strong', { textContent: text }), el('div', { className: 'small muted', textContent: list.length + ' answers' }), b]);
    typed.slice(0, 8).forEach((t) => card.append(el('p', { className: 'small', textContent: '“' + t + '”' })));
    return card;
  });
  view.append(el('div', { className: 'stack' }, [el('h2', { textContent: 'Survey answers by question' }),
    qCards.length ? el('div', { className: 'cols' }, qCards) : el('p', { className: 'muted', textContent: 'No survey answers yet.' })]));
}

function logRows(rows) {
  return rows.filter((r) => filters.log === 'all' || (filters.log === 'failed' ? r.result === 'failed' : r.scan && r.scan.saved));
}

async function openPhoto(path) {
  const w = window.open('about:blank');
  const { data, error } = await db.storage.from(PHOTO_BUCKET).createSignedUrl(path, 300);
  if (error || !data) { if (w) w.close(); return toast('Could not open the photo.'); }
  if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
}

function exportCsv(rows) {
  const answered = new Set(cache.answers.map((a) => a.scan_id));
  const head = ['phone_date_time', 'phone_timezone', 'server_time_utc', 'attempt_id', 'scan_id', 'store', 'result', 'failure_reason', 'stage', 'stage_name',
    'brand', 'eating_plan', 'plan_match', 'found_fit', 'taking_home', 'session_id', 'saved', 'shopper_check', 'shopper_stage', 'confidence', 'hue', 'phone_model', 'system', 'browser', 'registered', 'try_anyway', 'survey_done', 'photo_paths'];
  const cell = (v) => { let s = v === null || v === undefined ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const lines = [head.join(',')].concat(rows.map((r) => {
    const s = r.scan || {}; const d = r.devices || {}; const cv = s.color_values || {};
    const st = STAGES.find((x) => x.num === s.stage);
    return [fmt(r.phone_time || r.created_at, r.phone_timezone), r.phone_timezone, r.created_at, r.id, s.id, r.storeLabel, r.result, r.failure_reason, s.stage, st ? st.name : '',
      r.brands ? r.brands.name : '', s.eating_time || r.eating_time, s.match_category, s.fit_answer, s.take_home, r.session_id,
      s.id ? (s.saved ? 'yes' : 'no') : '', s.shopper_match === null || s.shopper_match === undefined ? '' : s.shopper_match ? 'agreed' : 'disagreed', s.shopper_stage, cv.confidence, cv.hue,
      d.phone_model, d.os, d.browser, r.shopper_id ? 'yes' : 'no', r.try_anyway ? 'yes' : 'no', s.id && answered.has(s.id) ? 'yes' : 'no',
      (s.scan_photos || []).filter((p) => !p.photo_deleted_at).map((p) => p.storage_path).join(' ')].map(cell).join(',');
  }));
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv' }));
  const a = el('a', { href: url, download: 'syc-scan-log-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const QUALITY = { looks_great: 'Looks great', bruising: 'Bruising or soft spots', too_many_spots: 'Too many brown spots', split_peel: 'Split or broken peel', color_off: 'Color looks uneven or off', stem_damage: 'Damaged stems', other: 'Something else' };
function qualityRows() {
  const storeName = Object.fromEntries(cache.stores.map((s) => [s.id, s.name]));
  const photosBy = {};
  cache.rows.forEach((r) => { if (r.scan) photosBy[r.scan.id] = (r.scan.scan_photos || []).filter((p) => !p.photo_deleted_at); });
  return (cache.quality || [])
    .filter((q) => filters.store === 'all' || (filters.store === 'typed' ? !q.store_id && q.store_name_typed : q.store_id === filters.store))
    .map((q) => Object.assign({}, q, { storeLabel: storeName[q.store_id] || q.store_name_typed || 'Not given', brandLabel: cache.brandNames[q.brand_id] || 'Not picked', photos: photosBy[q.scan_id] || [] }));
}
async function qualityTab() {
  view.append(el('p', { className: 'muted', textContent: 'Loading quality reports…' }));
  try { await loadData(); } catch (e) { view.textContent = ''; view.append(el('div', { className: 'note err', textContent: 'Could not load quality reports: ' + (e.message || e) })); return; }
  drawQualityPage();
}
function drawQualityPage() {
  view.textContent = '';
  const range = el('select', { id: 'q-range' }, [['all', 'Whole pilot'], ['7', 'Last 7 days'], ['today', 'Today']].map(([v, t]) => el('option', { value: v, textContent: t, selected: filters.range === v })));
  range.addEventListener('change', () => { filters.range = range.value; view.textContent = ''; qualityTab(); });
  const store = el('select', { id: 'q-store' }, [el('option', { value: 'all', textContent: 'All stores' })]
    .concat(cache.stores.map((s) => el('option', { value: s.id, textContent: s.name, selected: filters.store === s.id })))
    .concat([el('option', { value: 'typed', textContent: 'Typed by shopper', selected: filters.store === 'typed' })]));
  store.addEventListener('change', () => { filters.store = store.value; drawQualityPage(); });
  view.append(el('div', { className: 'head' }, [el('div', { className: 'stack', style: 'flex:1 1 420px' }, [el('h1', { textContent: 'Quality reports' }),
    el('p', { className: 'muted', textContent: 'What shoppers said they saw on the bananas they scanned, from the "See a problem with these bananas?" card on the result screen.' })]),
    el('div', { className: 'tools' }, [range, store])]));
  drawReportBuilder();
  drawQuality();
}
function drawQuality() {
  const card = el('div', { className: 'card stack', id: 'quality-card' });
  view.append(card);
  if (cache.quality === null) { card.append(el('h2', { textContent: 'Quality reports' }), el('div', { className: 'note err', textContent: 'Could not load quality reports.' })); return; }
  const list = qualityRows();
  const exp = el('button', { className: 'btn primary small', textContent: 'Export quality reports (CSV)' });
  exp.addEventListener('click', () => exportQuality(list));
  card.append(el('div', { className: 'head' }, [el('h2', { textContent: 'Quality reports' }), el('div', { className: 'tools' }, [exp])]),
    el('p', { className: 'small muted', textContent: 'What shoppers said they saw, for the date range and store picked above. These are shopper opinions with a photo, not inspections, and they do not show who caused a problem. Only admins can see them.' }));
  const samples = list.filter((q) => q.is_sample).length;
  if (samples) {
    const clear = el('button', { className: 'btn small danger', textContent: 'Delete all sample reports' });
    clear.addEventListener('click', async () => {
      if (!window.confirm('Delete all ' + samples + ' sample quality reports? Real shopper reports are kept.')) return;
      const { error } = await db.from('quality_reports').delete().eq('is_sample', true);
      if (error) return toast('Could not delete: ' + error.message);
      cache.quality = cache.quality.filter((x) => !x.is_sample); drawQualityPage();
    });
    card.append(el('div', { className: 'note', style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, [el('span', { textContent: samples + ' of these ' + list.length + ' reports are sample data added for demonstration, marked Sample below. They are not real shopper reports.' }), clear]));
  }
  if (!list.length) { card.append(el('p', { className: 'muted', textContent: 'No quality reports yet.' })); return; }
  const count = (keyOf) => { const m = {}; list.forEach((q) => { [].concat(keyOf(q)).forEach((k) => { m[k] = (m[k] || 0) + 1; }); }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const small = (title, pairs) => el('div', { className: 'stack' }, [el('div', { className: 'label', textContent: title }),
    el('table', {}, [el('tbody', {}, pairs.map(([k, n]) => el('tr', {}, [el('td', { textContent: k }), el('td', { textContent: n + ' · ' + pct(n, list.length) })])))])]);
  card.append(el('div', { className: 'cols' }, [
    small('By issue (' + list.length + ' reports; a report can list more than one)', count((q) => q.issues.map((i) => QUALITY[i] || i))),
    small('By store', count((q) => q.storeLabel)),
    small('By brand picked', count((q) => q.brandLabel))]));
  const t = el('table', { style: 'min-width:860px' }, [el('thead', {}, [el('tr', {}, ['When (phone time)', 'Store', 'Brand', 'Stage', 'What they saw', 'Note', 'Photos', ''].map((h) => el('th', { textContent: h })))])]);
  const body = el('tbody'); t.append(body);
  list.slice(0, 300).forEach((q) => {
    const photoCell = el('td');
    if (q.photos.length) q.photos.forEach((p, i) => { const b = el('button', { className: 'btn link', style: 'min-height:24px;padding:0 6px 0 0', textContent: 'View ' + (i + 1) }); b.addEventListener('click', () => openPhoto(p.storage_path)); photoCell.append(b); });
    else photoCell.textContent = 'None';
    const del = el('button', { className: 'btn small danger', textContent: 'Delete' });
    del.addEventListener('click', async () => {
      if (!window.confirm('Delete this quality report? The scan itself is kept.')) return;
      const { error } = await db.from('quality_reports').delete().eq('id', q.id);
      if (error) return toast('Could not delete: ' + error.message);
      cache.quality = cache.quality.filter((x) => x.id !== q.id); drawQualityPage();
    });
    body.append(el('tr', {}, [el('td', {}, [el('div', { textContent: fmt(q.phone_time || q.created_at, q.phone_timezone) }), q.is_sample ? el('span', { className: 'chip brass', textContent: 'Sample' }) : '']), el('td', { textContent: q.storeLabel }), el('td', { textContent: q.brandLabel }),
      el('td', { textContent: q.stage ? 'Stage ' + q.stage : '' }), el('td', { textContent: q.issues.map((i) => QUALITY[i] || i).join(', ') }), el('td', { textContent: q.note || '' }), photoCell, el('td', {}, [del])]));
  });
  card.append(el('div', { className: 'scroll' }, [t]));
  if (list.length > 300) card.append(el('p', { className: 'small muted', textContent: 'Showing the newest 300 of ' + list.length + '. The export has all of them.' }));
}
function exportQuality(list) {
  const cell = (v) => { let s = v === null || v === undefined ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const head = ['sample', 'phone_date_time', 'phone_timezone', 'server_time_utc', 'scan_id', 'store', 'brand', 'stage'].concat(Object.keys(QUALITY)).concat(['note', 'photo_paths']);
  const lines = [head.join(',')].concat(list.map((q) => [fmt(q.phone_time || q.created_at, q.phone_timezone), q.phone_timezone, q.created_at, q.scan_id, q.storeLabel, q.brandLabel, q.stage]
    .concat(Object.keys(QUALITY).map((k) => (q.issues.includes(k) ? 'yes' : '')))
    .concat([q.note, q.photos.map((p) => p.storage_path).join(' ')]).map(cell).join(',')));
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }));
  const a = el('a', { href: url, download: 'syc-quality-reports-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- quality report builder: retailer version and producer version, as PDF (print) or Excel ----------
const report = { type: 'retailer', target: '' };
const lc = (t) => String(t || '').trim().toLowerCase();
function storeInfo(storeId) { return cache.stores.find((s) => s.id === storeId) || null; }
function inRetailer(storeId, typed, target) {
  const t = lc(target); if (!t) return false;
  const s = storeInfo(storeId);
  if (s) return lc(s.retailer) === t || lc(s.name).includes(t);
  return lc(typed).includes(t);
}
function retailerChoices() {
  const set = new Set(cache.stores.map((s) => s.retailer).filter(Boolean));
  cache.rows.forEach((r) => { if (!r.store_id && r.store_name_typed) { const w = r.store_name_typed.trim().split(/\s+/)[0]; if (w && /[a-z]/i.test(w) && w.length > 2) set.add(w); } });
  return [...set].sort((a, b) => a.localeCompare(b));
}
function weekStart(iso) { const d = new Date(iso); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toISOString().slice(0, 10); }
function buildReport() {
  const type = report.type, target = report.target;
  const isRet = type === 'retailer';
  const brandId = isRet ? null : target;
  const brandName = isRet ? null : cache.brandNames[target];
  const okAttempts = cache.rows.filter((r) => r.result === 'success' && r.scan && (isRet ? inRetailer(r.store_id, r.store_name_typed, target) : r.brand_id === brandId));
  const qs = (cache.quality || []).filter((q) => (isRet ? inRetailer(q.store_id, q.store_name_typed, target) : q.brand_id === brandId));
  const storeLabel = (storeId, typed) => {
    const s = storeInfo(storeId);
    if (isRet) return (s && s.name) || typed || 'Not given';
    return s && s.brands_may_see ? s.name : 'Stores not named (no permission)';
  };
  const count = (list, keyOf) => { const m = {}; list.forEach((x) => [].concat(keyOf(x)).forEach((k) => { m[k] = (m[k] || 0) + 1; })); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const scansBy = {}; okAttempts.forEach((r) => { const k = storeLabel(r.store_id, r.store_name_typed); scansBy[k] = (scansBy[k] || 0) + 1; });
  const byStore = count(qs, (q) => storeLabel(q.store_id, q.store_name_typed)).map(([k, n]) => [k, n, scansBy[k] || 0]);
  Object.keys(scansBy).forEach((k) => { if (!byStore.some((x) => x[0] === k)) byStore.push([k, 0, scansBy[k]]); });
  const weeks = {}; qs.forEach((q) => { const w = weekStart(q.phone_time || q.created_at); weeks[w] = (weeks[w] || 0) + 1; });
  const rangeLabel = { all: 'Whole pilot', 7: 'Last 7 days', today: 'Today' }[filters.range] || 'Whole pilot';
  return {
    type, isRet, title: isRet ? target + ' store quality report' : (brandName || 'Brand') + ' brand quality report',
    scope: isRet ? 'All ' + target + ' stores in the pilot' : 'Scans where the shopper picked ' + (brandName || 'this brand') + ', across all pilot stores',
    rangeLabel, scans: okAttempts.length, reports: qs.length, samples: qs.filter((q) => q.is_sample).length,
    byIssue: count(qs, (q) => q.issues.map((i) => QUALITY[i] || i)),
    byStage: STAGES.map((s) => ['Stage ' + s.num + ': ' + s.name, qs.filter((q) => q.stage === s.num).length]),
    byWeek: Object.keys(weeks).sort().map((w) => [w, weeks[w]]),
    byStore: byStore.sort((a, b) => b[1] - a[1]),
    byBrand: isRet ? count(qs, (q) => cache.brandNames[q.brand_id] || 'Not picked') : null,
    rows: qs.map((q) => ({ when: fmt(q.phone_time || q.created_at, q.phone_timezone), store: storeLabel(q.store_id, q.store_name_typed), brand: cache.brandNames[q.brand_id] || 'Not picked',
      stage: q.stage ? 'Stage ' + q.stage : '', issues: q.issues.map((i) => QUALITY[i] || i).join(', '), note: isRet ? q.note || '' : '', sample: q.is_sample ? 'Sample' : '' })),
  };
}
const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs, text) { const n = document.createElementNS(SVGNS, tag); Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v)); if (text !== undefined) n.textContent = text; return n; }
function barChart(title, pairs, unit) {
  const W = 680, rowH = 30, left = 230, top = 34, max = Math.max(1, ...pairs.map((p) => p[1]));
  const svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + (top + pairs.length * rowH + 14), role: 'img', 'aria-label': title, width: '100%' });
  svg.append(svgEl('text', { x: 0, y: 18, 'font-size': 15, 'font-weight': 700, fill: '#1b2a4e' }, title));
  if (!pairs.length) svg.append(svgEl('text', { x: 0, y: top + 16, 'font-size': 13, fill: '#566172' }, 'No reports in this period.'));
  pairs.forEach(([label, n], i) => {
    const y = top + i * rowH, w = Math.round((W - left - 60) * n / max);
    svg.append(svgEl('text', { x: left - 10, y: y + 17, 'font-size': 13, 'text-anchor': 'end', fill: '#232c3a' }, label.length > 34 ? label.slice(0, 33) + '…' : label));
    svg.append(svgEl('rect', { x: left, y: y + 4, width: Math.max(w, n ? 3 : 0), height: 18, rx: 3, fill: i === 0 && n ? '#c99a12' : '#8d99b3' }));
    svg.append(svgEl('text', { x: left + w + 8, y: y + 17, 'font-size': 13, 'font-weight': 700, fill: '#1b2a4e' }, String(n) + (unit || '')));
  });
  return svg;
}
function reportView(R) {
  const wrap = el('div', { className: 'stack report-doc' });
  wrap.append(el('div', {}, [el('h2', { textContent: R.title, style: 'margin:0' }),
    el('p', { className: 'small muted', textContent: R.scope + ' · ' + R.rangeLabel + ' · Prepared ' + new Date().toLocaleDateString([], { dateStyle: 'medium' }) + ' by My Banana' })]));
  if (R.samples) wrap.append(el('div', { className: 'note', textContent: R.samples + ' of the ' + R.reports + ' reports below are sample data for demonstration, not real shopper reports.' }));
  wrap.append(el('div', { className: 'tiles' }, [['Successful scans', R.scans], ['Quality reports', R.reports], ['Reports per 100 scans', R.scans ? (R.reports / R.scans * 100).toFixed(1) : 'Not available']].map(([l, v]) => el('div', { className: 'tile' }, [el('div', { className: 'label', textContent: l }), el('div', { className: 'fig', textContent: String(v) })]))));
  const charts = el('div', { className: 'report-charts' });
  charts.append(barChart('What shoppers reported', R.byIssue), barChart('Ripeness stage of reported bunches', R.byStage),
    barChart(R.isRet ? 'Reports by store' : 'Reports by store (named only with the store\'s permission)', R.byStore.map(([k, n]) => [k, n])),
    R.isRet ? barChart('Reports by brand the shopper picked', R.byBrand) : barChart('Reports by week (week starting)', R.byWeek.map(([w, n]) => [new Date(w + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }), n])));
  if (R.isRet) charts.append(barChart('Reports by week (week starting)', R.byWeek.map(([w, n]) => [new Date(w + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }), n])));
  wrap.append(charts);
  const heads = ['When', 'Store', R.isRet ? 'Brand' : null, 'Stage', 'What they saw', R.isRet ? 'Note' : null, ''].filter((h) => h !== null);
  const t = el('table', {}, [el('thead', {}, [el('tr', {}, heads.map((h) => el('th', { textContent: h })))])]);
  const b = el('tbody'); t.append(b);
  R.rows.forEach((r) => b.append(el('tr', {}, [r.when, r.store, R.isRet ? r.brand : null, r.stage, r.issues, R.isRet ? r.note : null, r.sample].filter((c) => c !== null).map((c) => el('td', { textContent: c })))));
  if (!R.rows.length) b.append(el('tr', {}, [el('td', { colSpan: heads.length, className: 'muted', textContent: 'No quality reports for this selection.' })]));
  wrap.append(el('div', { className: 'scroll' }, [t]));
  wrap.append(el('p', { className: 'small muted', textContent: 'Shopper reports are opinions with photos, not inspections, and do not show who caused a problem. ' + (R.isRet ? 'This report covers ' + R.scope.replace('All ', '') + ' only.' : 'Store names appear only for stores that have given permission; all other stores are combined. Shopper notes are left out.') + ' Patent pending, U.S. App. No. 19/836,387.' }));
  return wrap;
}
function drawReportBuilder() {
  const card = el('div', { className: 'card stack no-print', id: 'report-builder' });
  const type = el('select', { id: 'rb-type' }, [['retailer', 'Retailer report (stores)'], ['producer', 'Producer report (brand)']].map(([v, t]) => el('option', { value: v, textContent: t, selected: report.type === v })));
  const retailers = retailerChoices();
  const listId = 'rb-retailers';
  const retInput = el('input', { type: 'text', id: 'rb-retailer', placeholder: 'e.g. Kroger', value: report.type === 'retailer' ? report.target : '', maxLength: 80 });
  retInput.setAttribute('list', listId);
  const dl = el('datalist', { id: listId }, retailers.map((r) => el('option', { value: r })));
  const brandSel = el('select', { id: 'rb-brand' }, Object.entries(cache.brandNames).map(([id, n]) => el('option', { value: id, textContent: n, selected: report.target === id })));
  const pickRet = el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'rb-retailer', textContent: 'Retailer' }), retInput, dl]);
  const pickBrand = el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'rb-brand', textContent: 'Brand' }), brandSel]);
  const preview = el('div', { id: 'report-preview' });
  const sync = () => { pickRet.hidden = type.value !== 'retailer'; pickBrand.hidden = type.value !== 'producer'; };
  type.addEventListener('change', () => { report.type = type.value; preview.textContent = ''; sync(); });
  sync();
  const current = () => {
    report.type = type.value; report.target = type.value === 'retailer' ? retInput.value.trim() : brandSel.value;
    if (!report.target) { toast(type.value === 'retailer' ? 'Type or pick a retailer.' : 'Pick a brand.'); return null; }
    return buildReport();
  };
  const show = el('button', { className: 'btn', textContent: 'Preview' });
  show.addEventListener('click', () => { const R = current(); if (!R) return; preview.textContent = ''; preview.append(reportView(R)); });
  const pdf = el('button', { className: 'btn primary', textContent: 'Download PDF' });
  pdf.addEventListener('click', () => { const R = current(); if (!R) return; const w = openPrintWindow(); printReport(R, w); });
  const xls = el('button', { className: 'btn primary', textContent: 'Download Excel' });
  xls.addEventListener('click', async () => { const R = current(); if (!R) return; xls.disabled = true; try { await excelReport(R); } catch (e) { toast('Could not build the Excel file: ' + (e.message || e)); } xls.disabled = false; });
  card.append(el('h2', { textContent: 'Build a report' }),
    el('p', { className: 'small muted', textContent: 'Retailer reports cover one retailer\'s stores. Producer reports cover one brand across all stores and name a store only if it has given permission (set on the Stores tab). Uses the date range picked above. PDF opens your print window: choose "Save as PDF".' }),
    el('div', { className: 'grid-form' }, [el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'rb-type', textContent: 'Report' }), type]), pickRet, pickBrand]),
    el('div', { className: 'acts' }, [show, pdf, xls]), preview);
  view.append(card);
}
// Print one piece of content in its own window, so only that content prints (works on phones, where
// printing the admin page itself would capture the whole screen). The window is opened during the tap.
function openPrintWindow() {
  const w = window.open('', '_blank');
  if (w) { w.document.write('<!doctype html><title>Preparing…</title><p style="font-family:sans-serif;padding:24px">Preparing your print…</p>'); }
  return w;
}
function printInWindow(w, title, node, opts = {}) {
  if (!w || w.closed) { toast('Your browser blocked the print window. Allow pop-ups for this site and try again.'); return; }
  const page = opts.page || 'size: letter; margin: 0.4in;';
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + title.replace(/[<>&"]/g, '') + '</title>' +
    (opts.css ? '<style>' + opts.css + '</style>' : '') +
    '<style>@page { ' + page + ' } body { margin: 0; padding: 16px; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; } ' +
    '.print-bar { display: flex; gap: 10px; justify-content: center; margin: 0 0 16px; font-family: sans-serif; } .print-bar button { font-size: 16px; padding: 10px 18px; border-radius: 8px; border: 1px solid #1b2a4e; background: #1b2a4e; color: #fff; } .print-bar button.alt { background: #fff; color: #1b2a4e; } ' +
    '@media print { .print-bar { display: none !important; } body { padding: 0; } }</style></head><body>' +
    '<div class="print-bar"><button id="p">Print or save as PDF</button><button class="alt" id="c">Close</button></div>' +
    '<div id="content"></div></body></html>';
  w.document.open(); w.document.write(html); w.document.close();
  w.document.getElementById('content').append(w.document.importNode(node, true));
  w.document.getElementById('p').addEventListener('click', () => w.print());
  w.document.getElementById('c').addEventListener('click', () => w.close());
  const go = () => setTimeout(() => { try { w.focus(); w.print(); } catch (e) { /* the button stays available */ } }, 400);
  const imgs = [...w.document.images];
  Promise.all(imgs.map((im) => (im.complete ? 1 : new Promise((r) => { im.onload = im.onerror = r; })))).then(go);
}
const REPORT_PRINT_CSS = 'body{font-family:"Segoe UI",Roboto,Arial,sans-serif;color:#232c3a;font-size:13px} h2{color:#1b2a4e;font-size:22px} .small{font-size:12px} .muted{color:#566172} ' +
  '.stack>*+*{margin-top:12px} .note{background:#e6eaf2;color:#1b2a4e;border-radius:6px;padding:8px 12px} ' +
  '.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px} .tile{border:1px solid #d9dee8;border-radius:6px;padding:10px} .tile .label{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#566172} .tile .fig{font-size:22px;font-weight:700;color:#1b2a4e} ' +
  '.report-charts{display:grid;grid-template-columns:1fr;gap:8px} .report-charts svg{max-width:6.8in;break-inside:avoid} ' +
  'table{width:100%;border-collapse:collapse;font-size:11px} th{text-align:left;background:#f2eee5;padding:6px;font-size:10px;text-transform:uppercase} td{border-top:1px solid #e2dccf;padding:6px;vertical-align:top} tr{break-inside:avoid}';
function printReport(R, w) {
  const wrap = el('div', {}, [el('div', { className: 'print-brand', textContent: 'My Banana · Scan Your Color', style: 'font-weight:700;color:#1b2a4e;border-bottom:3px solid #e0b324;padding-bottom:6px;margin-bottom:10px' }), reportView(R)]);
  printInWindow(w, R.title + ' ' + new Date().toISOString().slice(0, 10), wrap, { css: REPORT_PRINT_CSS });
}
async function excelReport(R) {
  const XLSX = await import('./vendor/xlsx.mjs');
  const wb = XLSX.utils.book_new();
  const add = (name, rows, widths) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = widths.map((w) => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, name); };
  add('Summary', [[R.title], [R.scope], ['Period', R.rangeLabel], ['Prepared', new Date().toLocaleDateString()], [],
    ['Successful scans', R.scans], ['Quality reports', R.reports], ['Reports per 100 scans', R.scans ? Number((R.reports / R.scans * 100).toFixed(1)) : 'Not available'],
    ['Sample reports included', R.samples], [], ['Shopper reports are opinions with photos, not inspections, and do not show who caused a problem.'],
    [R.isRet ? 'Covers this retailer\'s stores only.' : 'Stores are named only with their permission; all other stores are combined. Shopper notes are left out.']], [34, 40]);
  add('By issue', [['What shoppers reported', 'Reports']].concat(R.byIssue), [34, 10]);
  add('By stage', [['Ripeness stage', 'Reports']].concat(R.byStage), [28, 10]);
  add('By store', [['Store', 'Quality reports', 'Successful scans', 'Reports per 100 scans']].concat(R.byStore.map(([k, n, s]) => [k, n, s, s ? Number((n / s * 100).toFixed(1)) : ''])), [40, 16, 16, 20]);
  if (R.isRet) add('By brand', [['Brand the shopper picked', 'Reports']].concat(R.byBrand), [28, 10]);
  add('By week', [['Week starting', 'Reports']].concat(R.byWeek), [16, 10]);
  const heads = ['When', 'Store'].concat(R.isRet ? ['Brand'] : []).concat(['Stage', 'What they saw']).concat(R.isRet ? ['Note'] : []).concat(['Sample']);
  add('Reports', [heads].concat(R.rows.map((r) => [r.when, r.store].concat(R.isRet ? [r.brand] : []).concat([r.stage, r.issues]).concat(R.isRet ? [r.note] : []).concat([r.sample]))), [22, 30, 14, 10, 40, 40, 10]);
  XLSX.writeFile(wb, R.title.replace(/[^\w -]/g, '').replace(/\s+/g, '-') + '-' + new Date().toISOString().slice(0, 10) + '.xlsx');
}

// ---------- talking QR codes (audio guides at mybanana.app/listen/?g=<slug>) ----------
const LISTEN_BASE = 'https://mybanana.app/listen/?g=';
let qrLib = null;
async function qrCanvas(text, px) {
  if (!qrLib) qrLib = (await import('./vendor/qrcode.mjs')).default;
  const q = qrLib(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), quiet = 4, scale = Math.max(4, Math.floor(px / (n + quiet * 2)));
  const c = document.createElement('canvas'); c.width = c.height = (n + quiet * 2) * scale;
  const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000000';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (q.isDark(r, col)) g.fillRect((col + quiet) * scale, (r + quiet) * scale, scale, scale);
  return c;
}
// Talking QR sign: matches the in-store Scan Your Color display (4 x 9 in), with "Scan Here to Listen".
const SIGN_NAVY = '#1b2a4e', SIGN_GOLD = '#f5c400';
function signBanana(x, y, rot, s) {
  return '<g transform="translate(' + x + ' ' + y + ') rotate(' + rot + ') scale(' + s + ')">' +
    '<path d="M2 20 C34 52 112 52 150 10 C156 6 160 10 157 15 C134 70 40 86 0 30 C-3 25 -2 18 2 20 Z" fill="url(#sg)" stroke="#c99a00" stroke-width="2.2"/>' +
    '<path d="M30 44 C70 62 118 52 146 22" fill="none" stroke="#e6a800" stroke-width="2" opacity=".55"/>' +
    '<path d="M150 10 l9 -9 l5 4 l-8 10 z" fill="#6b4a1e"/><ellipse cx="2" cy="26" rx="4" ry="4.5" fill="#4a3415"/></g>';
}
const SIGN_GRAD = '<defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe24a"/><stop offset="1" stop-color="#f2b705"/></linearGradient></defs>';
function signSvg(markup) { const t = document.createElement('template'); t.innerHTML = markup.trim(); return t.content.firstChild; }
function printSign(guide, dataUrl, storeName, w) {
  const store = (storeName || '').trim() || 'Your Store';
  const st = (css) => ({ style: css });
  const logo = signSvg('<svg viewBox="0 0 160 120" width="1.15in" aria-hidden="true">' + SIGN_GRAD +
    '<g fill="none" stroke="' + SIGN_NAVY + '" stroke-width="9" stroke-linecap="round"><path d="M8 34 V12 Q8 6 14 6 H38"/><path d="M122 6 H146 Q152 6 152 12 V34"/><path d="M8 86 V108 Q8 114 14 114 H38"/><path d="M122 114 H146 Q152 114 152 108 V86"/></g>' +
    signBanana(6, 30, -6, 0.92) + '</svg>');
  const bunch = signSvg('<svg viewBox="0 0 230 170" width="1.75in" aria-hidden="true">' + SIGN_GRAD +
    signBanana(4, 52, 22, 1.12) + signBanana(10, 34, 10, 1.15) + signBanana(18, 16, -2, 1.15) +
    '<path d="M176 4 l24 -2 l5 15 l-22 7 z" fill="#7a5426" stroke="#5a3c18" stroke-width="1.5"/></svg>');
  const swoosh = signSvg('<svg viewBox="0 0 200 10" width="2.1in" height="8" style="display:block;margin:3px auto 0" aria-hidden="true"><path d="M2 7 Q100 -2 198 7 Q100 3 2 7Z" fill="' + SIGN_GOLD + '"/></svg>');
  const wave = signSvg('<svg viewBox="0 0 384 200" preserveAspectRatio="none" style="position:absolute;left:0;bottom:0;width:4in;height:1.9in" aria-hidden="true"><path d="M0 46 Q192 -8 384 46 V200 H0 Z" fill="' + SIGN_GOLD + '"/></svg>');
  const line = () => el('span', st('width:.45in;height:1px;background:#bbb;display:inline-block'));
  const signNode = (el('div', st('width:4in;height:9in;background:#fff;position:relative;overflow:hidden;color:' + SIGN_NAVY + ';text-align:center;box-sizing:border-box;padding-top:.28in;margin:0 auto;border:1px dashed #bbb;font-family:Poppins,"Segoe UI",Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact'), [
    logo,
    el('div', st('font-weight:700;font-size:30px;line-height:1.02;margin-top:4px'), ['Scan', el('br'), 'Your Color', el('sup', { textContent: 'TM', style: 'font-size:12px' })]),
    el('div', st('font-weight:500;font-size:13.5px;color:#1f1f1f;margin-top:4px'), 'Know Today. Enjoy Tomorrow.'), swoosh,
    el('div', st('display:flex;align-items:center;gap:10px;justify-content:center;margin-top:12px;font-size:13px;color:#333'), [line(), 'Brought to you by', line()]),
    el('div', st('font-weight:700;font-size:26px;margin-top:2px'), store),
    el('img', { src: dataUrl, alt: 'QR code', style: 'width:2.35in;height:2.35in;display:block;margin:8px auto 0;image-rendering:pixelated' }),
    el('div', st('font-weight:700;font-size:25px;line-height:1.08;margin-top:8px'), ['Scan Here', el('br'), 'to Listen']),
    el('div', st('font-weight:500;font-size:13px;margin-top:4px;color:#333'), guide.title),
    el('div', st('font-weight:500;font-size:11px;margin-top:8px;color:#555'), 'Point your phone camera at the code, then tap Play.'),
    wave,
    el('div', st('position:absolute;left:.08in;bottom:.18in'), [bunch]),
    el('div', st('position:absolute;right:.18in;bottom:.42in;text-align:right'), [el('div', st('font-weight:700;font-size:20px'), store), el('div', st('font-weight:500;font-size:13px;color:#1f1f1f'), 'mybanana.app')]),
    el('div', st('position:absolute;left:0;right:0;bottom:.06in;font-size:7px;color:#5a4a00'), 'Patent pending, U.S. App. No. 19/836,387')]));
  printInWindow(w, 'My Banana sign - ' + guide.title, signNode, { page: 'size: letter portrait; margin: 0.5in;' });
}
async function audioTab() {
  view.append(el('p', { className: 'muted', textContent: 'Loading talking QR codes…' }));
  const [g, p] = await Promise.all([db.from('audio_guides').select('*').order('sort'), db.from('audio_plays').select('guide_id,mode').limit(50000)]);
  view.textContent = '';
  if (g.error) { view.append(el('div', { className: 'note err', textContent: 'Could not load the audio guides.' })); return; }
  const guides = g.data || [], plays = p.data || [];
  view.append(el('div', { className: 'stack' }, [el('h1', { textContent: 'Talking QR codes' }),
    el('p', { className: 'muted', textContent: 'Each guide has its own QR code. A shopper scans it, taps Play, and hears the guide. If you upload a recording, it plays; if not, the shopper\'s phone reads the script aloud in a computer voice. Phones need one tap before any sound can play.' })]));
  let savedStore = ''; try { savedStore = localStorage.getItem('syc-sign-store') || ''; } catch (e) { /* storage unavailable */ }
  const signStore = el('input', { type: 'text', id: 'ag-store', maxLength: 40, value: savedStore, placeholder: 'Your Store' });
  signStore.addEventListener('change', () => { try { localStorage.setItem('syc-sign-store', signStore.value.trim()); } catch (e) { /* ignore */ } });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Signs' }),
    el('p', { className: 'small muted', textContent: 'Printed signs match the in-store Scan Your Color display (4 x 9 inches). Type the store name to print on them, or leave it blank for "Your Store". Print sign opens the sign by itself in a new window; if your browser asks, allow pop-ups for this site. In the print window, turn on background graphics so the yellow prints.' }),
    el('div', { className: 'field', style: 'max-width:320px' }, [el('label', { className: 'label', htmlFor: 'ag-store', textContent: 'Store name on signs' }), signStore])]));
  const f = { title: el('input', { type: 'text', id: 'ag-title', maxLength: 120 }), slug: el('input', { type: 'text', id: 'ag-slug', maxLength: 50, placeholder: 'e.g. baking-bananas' }), script: el('textarea', { id: 'ag-script', rows: 5, maxLength: 4000 }) };
  f.title.addEventListener('input', () => { if (!f.slug.dataset.touched) f.slug.value = f.title.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48); });
  f.slug.addEventListener('input', () => { f.slug.dataset.touched = '1'; });
  const add = el('button', { className: 'btn primary', textContent: 'Add guide' });
  add.addEventListener('click', async () => {
    const row = { title: f.title.value.trim(), slug: f.slug.value.trim().toLowerCase(), script: f.script.value.trim(), sort: guides.length + 1 };
    if (row.title.length < 2) return toast('The guide needs a title.');
    if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(row.slug)) return toast('The link name can use only lowercase letters, numbers and dashes.');
    if (row.script.length < 10) return toast('Write the script the guide will say.');
    const { error } = await db.from('audio_guides').insert(row);
    if (error) return toast(/duplicate|unique/i.test(error.message) ? 'That link name is already used.' : 'Could not add the guide.');
    view.textContent = ''; audioTab();
  });
  const fld = (label, input) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input]);
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Add a guide' }),
    el('div', { className: 'grid-form' }, [fld('Title', f.title), fld('Link name', f.slug)]), fld('Script (what the guide says, about 1 minute = 150 words)', f.script), add]));
  for (const gd of guides) {
    const n = plays.filter((x) => x.guide_id === gd.id), rec = n.filter((x) => x.mode === 'recording').length;
    const link = LISTEN_BASE + encodeURIComponent(gd.slug);
    const canvas = await qrCanvas(link, 220);
    canvas.style.cssText = 'width:160px;height:160px;image-rendering:pixelated;border:1px solid #d9dee8;border-radius:6px';
    const title = el('input', { type: 'text', value: gd.title, maxLength: 120, ariaLabel: 'Title' });
    const script = el('textarea', { rows: 5, maxLength: 4000, value: gd.script, ariaLabel: 'Script for ' + gd.title });
    const words = el('div', { className: 'small muted' });
    const countWords = () => { const w = script.value.trim().split(/\s+/).filter(Boolean).length; words.textContent = w + ' words · about ' + Math.max(1, Math.round(w / 150 * 60)) + ' seconds when read aloud'; };
    script.addEventListener('input', countWords); countWords();
    const save = el('button', { className: 'btn primary small', textContent: 'Save text' });
    save.addEventListener('click', async () => {
      if (title.value.trim().length < 2 || script.value.trim().length < 10) return toast('Title and script are needed.');
      const { error } = await db.from('audio_guides').update({ title: title.value.trim(), script: script.value.trim(), updated_at: new Date().toISOString() }).eq('id', gd.id);
      toast(error ? 'Could not save.' : 'Saved.' + (gd.audio_path ? ' Remember the recording does not change; upload a new one if the words changed.' : ''));
    });
    const on = el('input', { type: 'checkbox', checked: gd.active });
    on.addEventListener('change', async () => { const { error } = await db.from('audio_guides').update({ active: on.checked }).eq('id', gd.id); if (error) { on.checked = !on.checked; toast('Could not change it.'); } });
    const file = el('input', { type: 'file', accept: 'audio/*', style: 'max-width:240px' });
    file.addEventListener('change', async () => {
      const fl = file.files && file.files[0]; if (!fl) return;
      if (fl.size > 10 * 1024 * 1024) { file.value = ''; return toast('The recording must be under 10 MB.'); }
      const ext = (fl.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp3';
      const path = gd.slug + '/' + Date.now() + '.' + ext;
      toast('Uploading…');
      const up = await db.storage.from('audio-guides').upload(path, fl, { contentType: fl.type || 'audio/mpeg', upsert: false });
      if (up.error) return toast('Upload failed: ' + up.error.message);
      const { error } = await db.from('audio_guides').update({ audio_path: path, updated_at: new Date().toISOString() }).eq('id', gd.id);
      if (error) return toast('Saved the file but could not link it.');
      if (gd.audio_path) await db.storage.from('audio-guides').remove([gd.audio_path]);
      view.textContent = ''; audioTab();
    });
    const recBits = [];
    if (gd.audio_path) {
      recBits.push(el('audio', { controls: true, preload: 'none', src: SUPABASE_URL + '/storage/v1/object/public/audio-guides/' + gd.audio_path.split('/').map(encodeURIComponent).join('/'), style: 'max-width:260px' }));
      const rm = el('button', { className: 'btn small danger', textContent: 'Remove recording' });
      rm.addEventListener('click', async () => {
        if (!window.confirm('Remove the recording? The phone will read the script aloud instead.')) return;
        await db.storage.from('audio-guides').remove([gd.audio_path]);
        const { error } = await db.from('audio_guides').update({ audio_path: null }).eq('id', gd.id);
        if (error) return toast('Could not remove it.');
        view.textContent = ''; audioTab();
      });
      recBits.push(rm);
    }
    const dl = el('button', { className: 'btn small', textContent: 'Download QR (PNG)' });
    dl.addEventListener('click', async () => { const big = await qrCanvas(link, 1200); const a = el('a', { href: big.toDataURL('image/png'), download: 'mybanana-qr-' + gd.slug + '.png' }); document.body.append(a); a.click(); a.remove(); });
    const sign = el('button', { className: 'btn small', textContent: 'Print sign' });
    sign.addEventListener('click', async () => { const w = openPrintWindow(); const big = await qrCanvas(link, 900); printSign({ title: title.value.trim() || gd.title }, big.toDataURL('image/png'), $('ag-store') ? $('ag-store').value : '', w); });
    const copy = el('button', { className: 'btn small', textContent: 'Copy link' });
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch (e) { window.prompt('Copy this link:', link); } });
    const del = el('button', { className: 'btn small danger', textContent: 'Delete guide' });
    del.addEventListener('click', async () => {
      if (!window.confirm('Delete "' + gd.title + '"? Printed QR codes for it will stop working.')) return;
      if (gd.audio_path) await db.storage.from('audio-guides').remove([gd.audio_path]);
      const { error } = await db.from('audio_guides').delete().eq('id', gd.id);
      if (error) return toast('Could not delete.');
      view.textContent = ''; audioTab();
    });
    view.append(el('div', { className: 'card stack' }, [
      el('div', { style: 'display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start' }, [
        el('div', { className: 'stack', style: 'align-items:center' }, [canvas, el('a', { href: link, target: '_blank', rel: 'noopener', className: 'small', textContent: '/listen/?g=' + gd.slug })]),
        el('div', { className: 'stack', style: 'flex:1 1 320px' }, [
          el('div', { className: 'field' }, [el('span', { className: 'label', textContent: 'Title' }), title]),
          el('div', { className: 'field' }, [el('span', { className: 'label', textContent: 'Script' }), script, words]),
          el('div', { className: 'small' , textContent: 'Plays: ' + n.length + (n.length ? ' (' + rec + ' recording, ' + (n.length - rec) + ' phone voice)' : '') }),
          el('label', { className: 'opt' }, [on, el('span', { textContent: 'Live: shoppers can open this guide' })]),
          el('div', { className: 'stack' }, [el('span', { className: 'label', textContent: gd.audio_path ? 'Recording (plays instead of the phone voice)' : 'Recording: none yet, the phone voice reads the script' }),
            el('div', { className: 'acts' }, recBits.concat([el('label', { className: 'small' }, ['Upload a recording (MP3 or M4A, under 10 MB): ', file])]))]),
          el('div', { className: 'acts' }, [save, dl, sign, copy, del])])])]));
  }
  if (!guides.length) view.append(el('p', { className: 'muted', textContent: 'No guides yet.' }));
}

function exportShoppers(list, scansBy) {
  const cell = (v) => { let s = v === null || v === undefined ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const lines = ['registered,first_name,contact,may_contact,scan_attempts,successful_scans'].concat(list.map((p) => { const c = scansBy[p.id] || { n: 0, ok: 0 };
    return [fmt(p.created_at), p.first_name, p.contact, p.contact_ok ? 'yes' : 'no', c.n, c.ok].map(cell).join(','); }));
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }));
  const a = el('a', { href: url, download: 'syc-registered-shoppers-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function deleteSelected() {
  const ids = [...document.querySelectorAll('.pick:checked')].map((c) => c.value);
  if (!ids.length) return toast('Tick the scans you want to delete first.');
  if (!window.confirm('Delete ' + ids.length + ' scan record' + (ids.length > 1 ? 's' : '') + ', with their photos and survey answers? This cannot be undone.')) return;
  const picked = cache.rows.filter((r) => ids.includes(r.id));
  const scanIds = picked.filter((r) => r.scan).map((r) => r.scan.id);
  const paths = picked.flatMap((r) => (r.scan ? (r.scan.scan_photos || []).filter((p) => !p.photo_deleted_at).map((p) => p.storage_path) : []));
  if (paths.length) { const rm = await db.storage.from(PHOTO_BUCKET).remove(paths); if (rm.error) return toast('Could not delete the photos, so nothing was deleted.'); }
  if (scanIds.length) { const a = await db.from('survey_answers').delete().in('scan_id', scanIds); if (a.error) return toast('Could not delete the survey answers.'); }
  const d = await db.from('scan_attempts').delete().in('id', ids);
  if (d.error) return toast('Could not delete the scan records.');
  toast(ids.length + ' deleted.', true);
  view.textContent = ''; dataTab();
}

// ---------- survey builder ----------
const TYPES = [['pick_one', 'Pick one'], ['pick_many', 'Pick many'], ['yes_no', 'Yes / No'], ['rating', 'Rating 1 to 5'], ['text', 'Typed answer']];
let qs = [], qsOriginal = '', removed = [];
const snapshot = () => JSON.stringify(qs.map((q) => [q.id, q.question_text, q.answer_type, q.choices, q.required, q.active]));

async function surveyTab() {
  view.append(el('p', { className: 'muted', textContent: 'Loading questions…' }));
  const { data, error } = await db.from('survey_questions').select('*').order('position');
  if (error) { view.textContent = ''; view.append(el('div', { className: 'note err', textContent: 'Could not load the questions.' })); return; }
  qs = data || []; removed = []; qsOriginal = snapshot();
  drawSurvey();
}
function drawSurvey() {
  view.textContent = '';
  const dirty = snapshot() !== qsOriginal || removed.length > 0;
  const publish = el('button', { className: 'btn brass small', textContent: 'Publish changes', disabled: !dirty });
  publish.addEventListener('click', publishSurvey);
  view.append(el('div', { className: 'head' }, [
    el('div', { className: 'stack', style: 'flex:1 1 420px' }, [el('h1', { textContent: 'Survey questions' }),
      el('p', { className: 'muted', textContent: 'Add, change, reorder or turn off questions. Shoppers see the published set right after they save a scan. Answers already collected keep the wording they were asked.' })]),
    el('div', { className: 'tools' }, [dirty ? el('span', { className: 'chip brass', textContent: 'Unpublished changes' }) : el('span', { className: 'chip ok', textContent: 'Published' }), publish])]));

  qs.forEach((q, i) => {
    const text = el('input', { type: 'text', value: q.question_text, maxLength: 300, id: 'qt' + i });
    text.addEventListener('input', () => { q.question_text = text.value; publish.disabled = false; });
    const type = el('select', { id: 'qy' + i }, TYPES.map(([v, t]) => el('option', { value: v, textContent: t, selected: q.answer_type === v })));
    type.addEventListener('change', () => { q.answer_type = type.value; drawSurvey(); });
    const needsChoices = q.answer_type === 'pick_one' || q.answer_type === 'pick_many';
    const choices = el('textarea', { rows: 4, id: 'qc' + i, value: (q.choices || []).join('\n') });
    choices.addEventListener('input', () => { q.choices = choices.value.split('\n').map((s) => s.trim()).filter(Boolean); publish.disabled = false; });
    const flag = (label, key) => { const c = el('input', { type: 'checkbox', checked: !!q[key] }); c.addEventListener('change', () => { q[key] = c.checked; drawSurvey(); }); return el('label', {}, [c, label]); };
    const move = (label, by) => { const b = el('button', { className: 'btn small', textContent: label, ariaLabel: 'Move question ' + (i + 1) + ' ' + label.toLowerCase(), disabled: i + by < 0 || i + by >= qs.length }); b.addEventListener('click', () => { qs.splice(i + by, 0, qs.splice(i, 1)[0]); drawSurvey(); }); return b; };
    const del = el('button', { className: 'btn danger small', textContent: 'Delete' });
    del.addEventListener('click', () => {
      if (q.id && !window.confirm('Delete this question? Its collected answers are deleted too. To keep the answers, turn off "Shown to shoppers" instead.')) return;
      if (q.id) removed.push(q.id); qs.splice(i, 1); drawSurvey();
    });
    view.append(el('div', { className: 'card q' }, [
      el('div', { className: 'q-head' }, [el('h2', { textContent: 'Question ' + (i + 1) }), el('div', { className: 'tools' }, [move('Up', -1), move('Down', 1), del])]),
      el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'qt' + i, textContent: 'Question text' }), text]),
      el('div', { className: 'cols' }, [
        el('div', { className: 'field', style: 'flex:1 1 200px' }, [el('label', { className: 'label', htmlFor: 'qy' + i, textContent: 'Answer type' }), type]),
        needsChoices ? el('div', { className: 'field', style: 'flex:2 1 320px' }, [el('label', { className: 'label', htmlFor: 'qc' + i, textContent: 'Answer choices (one per line)' }), choices]) : el('div')]),
      el('div', { className: 'inline' }, [flag('Required', 'required'), flag('Shown to shoppers', 'active')])]));
  });
  const add = el('button', { className: 'btn', style: 'border-style:dashed', textContent: '+ Add question' });
  add.addEventListener('click', () => { qs.push({ id: null, question_text: '', answer_type: 'pick_one', choices: [], required: false, active: true, version: 1 }); drawSurvey(); });
  view.append(add);
}
async function publishSurvey() {
  for (const q of qs) {
    if (!q.question_text.trim()) return toast('Every question needs text.');
    if ((q.answer_type === 'pick_one' || q.answer_type === 'pick_many') && (q.choices || []).length < 2) return toast('"' + q.question_text + '" needs at least two answer choices.');
  }
  const before = JSON.parse(qsOriginal);
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i];
    const row = { position: i + 1, question_text: q.question_text.trim(), answer_type: q.answer_type, choices: q.choices || [], required: !!q.required, active: !!q.active };
    let res;
    if (!q.id) res = await db.from('survey_questions').insert(row);
    else {
      const old = before.find((b) => b[0] === q.id);
      const changed = !old || JSON.stringify(old) !== JSON.stringify([q.id, q.question_text, q.answer_type, q.choices, q.required, q.active]);
      res = await db.from('survey_questions').update(Object.assign(row, changed ? { version: (q.version || 1) + 1, updated_at: new Date().toISOString() } : {})).eq('id', q.id);
    }
    if (res.error) return toast('Could not publish: ' + res.error.message);
  }
  if (removed.length) { const d = await db.from('survey_questions').delete().in('id', removed); if (d.error) return toast('Could not delete a question: ' + d.error.message); }
  toast('Survey published.', true);
  view.textContent = ''; surveyTab();
}

// ---------- reference pictures (what the reader learns from) ----------
async function libraryTab() {
  view.append(el('p', { className: 'muted', textContent: 'Loading reference pictures…' }));
  const [own, all] = await Promise.all([
    db.from('reference_samples').select('id,stage,hue,spot,photo_path,created_at').order('created_at', { ascending: false }).limit(2000),
    db.rpc('get_reference_library'),
  ]);
  view.textContent = '';
  if (own.error) { view.append(el('div', { className: 'note err', textContent: 'Could not load the reference pictures.' })); return; }
  const samples = (all.data && all.data.samples) || [];
  const count = (n, src) => samples.filter((x) => Number(x.stage) === n && (src === 'staff' ? x.src === 'staff' : x.src !== 'staff')).length;
  const ready = STAGES.every((s) => count(s.num, 'staff') + count(s.num, 'shopper') >= SCAN.knnMin);
  view.append(el('div', { className: 'head' }, [
    el('div', { className: 'stack', style: 'flex:1 1 420px' }, [el('h1', { textContent: 'Reference pictures' }),
      el('p', { className: 'muted', textContent: 'Staff pictures teach the reader what each stage looks like. Shopper scans the shopper agreed with are added automatically, at a lower weight. Staff pictures start shaping a stage\'s color from the first one. Once every stage has ' + SCAN.knnMin + ' or more pictures, new scans are matched against the whole picture library.' })]),
    el('span', { className: 'chip ' + (ready ? 'ok' : 'brass'), textContent: ready ? 'Learned matching is on' : 'Chart blended with staff pictures' })]));

  await reviewQueue();
  const cards = STAGES.map((s) => {
    const staff = count(s.num, 'staff'), shopper = count(s.num, 'shopper'), total = staff + shopper;
    const input = el('input', { type: 'file', accept: 'image/*', multiple: true, id: 'ref-' + s.num, style: 'min-height:44px' });
    input.addEventListener('change', () => addSamples(s, input));
    const mine = (own.data || []).filter((r) => r.stage === s.num);
    const hueLine = mine.length ? 'Staff picture hues: ' + mine.map((r) => Number(r.hue).toFixed(1)).join(', ') : 'No staff pictures yet.';
    const clear = el('button', { className: 'btn danger small', textContent: 'Remove all staff pictures of this stage', disabled: !mine.length });
    clear.addEventListener('click', async () => {
      if (!window.confirm('Remove all ' + mine.length + ' staff pictures of Stage ' + s.num + ': ' + s.name + '? The reader stops learning from them.')) return;
      const paths = mine.map((r) => r.photo_path).filter(Boolean);
      if (paths.length) await db.storage.from(PHOTO_BUCKET).remove(paths);
      const { error } = await db.from('reference_samples').delete().eq('stage', s.num);
      if (error) return toast('Could not remove the pictures.');
      view.textContent = ''; libraryTab();
    });
    return el('div', { className: 'card stack' }, [
      el('div', { className: 'result' }, [el('div', { className: 'swatch', style: 'width:48px;height:48px;background:' + s.fill }), el('div', {}, [el('h2', { textContent: 'Stage ' + s.num + ': ' + s.name }), el('div', { className: 'small muted', textContent: s.desc })])]),
      el('div', { className: 'fig', textContent: String(total) }),
      el('div', { className: 'small muted', textContent: staff + ' staff · ' + shopper + ' shopper-agreed' + (total < SCAN.knnMin ? ' · needs ' + (SCAN.knnMin - total) + ' more' : '') }),
      el('div', { className: 'small', textContent: hueLine }),
      el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'ref-' + s.num, textContent: 'Add staff pictures of this stage' }), input]),
      clear]);
  });
  view.append(el('div', { className: 'cols' }, cards));
  view.append(el('p', { className: 'small muted', id: 'ref-msg', textContent: 'Tip: on a phone, the picture button opens the camera. Fill the frame with the bananas, in the store\'s normal light.' }));

  // ---- stage colors and hue settings ----
  const settings = JSON.parse(JSON.stringify((all.data && all.data.settings) || {}));
  settings.stages = settings.stages || {};
  const staffSamples = (own.data || []).map((r) => ({ stage: (STAGES.find((x) => x.num === r.stage) || {}).key, hue: Number(r.hue), spot: Number(r.spot) || 0, src: 'staff' }));
  const eff = effectiveRefs(staffSamples, settings);
  const f1 = (n) => (n === null || n === undefined ? 'None' : Number(n).toFixed(1));
  const st = el('table', { style: 'min-width:980px' }, [el('thead', {}, [el('tr', {}, ['Stage', 'Chart hue', 'Staff pictures', 'Hue in use', 'Use chart color', 'My hue (blank = automatic)', 'Hue variation ± (blank = automatic)'].map((t) => el('th', { textContent: t })))])]);
  const sb = el('tbody'); st.append(sb);
  const inputs = {};
  STAGES.forEach((s) => {
    const i = eff.info[s.key], c = settings.stages[s.num] || {};
    const useChart = el('input', { type: 'checkbox', checked: c.use_chart !== false, ariaLabel: 'Use the chart color for Stage ' + s.num });
    const myHue = el('input', { type: 'text', inputMode: 'decimal', value: typeof c.hue === 'number' ? String(c.hue) : '', ariaLabel: 'My hue for Stage ' + s.num, style: 'width:110px;min-height:44px' });
    const vary = el('input', { type: 'text', inputMode: 'decimal', value: typeof c.variation === 'number' ? String(c.variation) : '', ariaLabel: 'Hue variation for Stage ' + s.num, style: 'width:110px;min-height:44px' });
    inputs[s.num] = { useChart, myHue, vary };
    sb.append(el('tr', {}, [
      el('td', {}, [el('div', { className: 'result', style: 'gap:8px' }, [el('div', { className: 'swatch', style: 'width:24px;height:24px;background:' + s.fill }), el('strong', { textContent: 'Stage ' + s.num + ': ' + s.name })])]),
      el('td', { textContent: f1(i.chart) }),
      el('td', { textContent: i.staffN ? i.staffN + ' · average ' + f1(i.staffMean) + ' · range ' + f1(i.staffMin) + ' to ' + f1(i.staffMax) : 'None' }),
      el('td', {}, [el('strong', { textContent: f1(i.used) }), el('div', { className: 'small muted', textContent: i.source })]),
      el('td', {}, [useChart]), el('td', {}, [myHue]), el('td', {}, [vary])]));
  });
  const low = el('input', { type: 'text', inputMode: 'decimal', id: 'low-light', value: typeof settings.low_light_L === 'number' ? String(settings.low_light_L) : '', placeholder: String(READER.lowLightL), style: 'width:110px;min-height:44px' });
  const saveBtn = el('button', { className: 'btn brass small', textContent: 'Save hue settings' });
  saveBtn.addEventListener('click', async () => {
    const parse = (v, lo, hi, what) => { const t = String(v).trim(); if (!t) return null; const n = Number(t); if (!isFinite(n) || n < lo || n > hi) throw new Error(what + ' must be a number from ' + lo + ' to ' + hi + '.'); return n; };
    const next = { stages: {} };
    try {
      STAGES.forEach((s) => {
        const h = parse(inputs[s.num].myHue.value, 60, 140, 'My hue for Stage ' + s.num), v = parse(inputs[s.num].vary.value, 2, 30, 'Hue variation for Stage ' + s.num);
        const row = { use_chart: inputs[s.num].useChart.checked }; if (h !== null) row.hue = h; if (v !== null) row.variation = v;
        next.stages[s.num] = row;
      });
      const l = parse(low.value, 40, 85, 'Low-light level'); if (l !== null) next.low_light_L = l;
    } catch (e) { return toast(e.message); }
    const { error } = await db.from('reader_settings').upsert({ id: 1, settings: next, updated_at: new Date().toISOString() });
    if (error) return toast('Could not save the settings.');
    toast('Hue settings saved. New scans use them within about 10 minutes, or right away after the app is reopened.', true);
    view.textContent = ''; libraryTab();
  });
  const warn = [];
  if (!eff.ordered) warn.push('The hues in use are out of order. They should step down from Stage 1 (greenest, highest number) to Stage 4.');
  eff.close.forEach(([a, b]) => { const A = STAGES.find((x) => x.key === a), B = STAGES.find((x) => x.key === b); warn.push('Stage ' + A.num + ' and Stage ' + B.num + ' are less than 2.5 apart, so the reader will mix them up. Add staff pictures of both, or set your own hues.'); });
  view.append(el('div', { className: 'card stack' }, [
    el('h2', { textContent: 'Stage colors and hue settings' }),
    el('p', { className: 'small muted', textContent: 'Hue is the color angle the reader measures: about 110 is green, 100 is green-yellow, 90 is deep yellow. "Hue in use" is what each stage is matched against. Untick "Use chart color" to remove the built-in color for a stage and rely on its staff pictures alone. "My hue" overrides everything for that stage. "Hue variation" is how far a reading may be from the stage hue and still count as a dead-on match; the reader caps it so neighbouring stages never overlap.' }),
    warn.length ? el('div', { className: 'note warn' }, warn.map((w) => el('p', { textContent: w }))) : el('span'),
    el('div', { className: 'scroll' }, [st]),
    el('div', { className: 'inline' }, [el('label', { htmlFor: 'low-light' }, ['Low-light level (peel lightness; warn below this)', low]), saveBtn])]));

  const table = el('table', {}, [el('thead', {}, [el('tr', {}, ['Stage', 'Added', 'Hue', 'Spots', 'Photo', ''].map((t) => el('th', { textContent: t })))])]);
  const body = el('tbody'); table.append(body);
  (own.data || []).forEach((r) => {
    const v = el('button', { className: 'btn link', style: 'min-height:24px;padding:0', textContent: r.photo_path ? 'View' : 'None', disabled: !r.photo_path });
    v.addEventListener('click', () => openPhoto(r.photo_path));
    const d = el('button', { className: 'btn danger small', textContent: 'Delete' });
    d.addEventListener('click', async () => {
      if (!window.confirm('Delete this reference picture? The reader stops learning from it.')) return;
      if (r.photo_path) await db.storage.from(PHOTO_BUCKET).remove([r.photo_path]);
      const { error } = await db.from('reference_samples').delete().eq('id', r.id);
      if (error) return toast('Could not delete the picture.');
      view.textContent = ''; libraryTab();
    });
    body.append(el('tr', {}, [el('td', { textContent: stageName(r.stage) }), el('td', { textContent: fmt(r.created_at) }), el('td', { textContent: Number(r.hue).toFixed(1) }), el('td', { textContent: Number(r.spot).toFixed(1) }), el('td', {}, [v]), el('td', {}, [d])]));
  });
  if (!(own.data || []).length) body.append(el('tr', {}, [el('td', { colSpan: 6, className: 'muted', textContent: 'No staff pictures yet.' })]));
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Staff pictures' }), el('div', { className: 'scroll' }, [table])]));
}

// Stage photos sent by stores and FieldSpecs. The coach learns from them only after approval here.
async function reviewQueue() {
  const card = el('div', { className: 'card stack' });
  view.append(card);
  const { data, error } = await db.from('reference_submissions').select('*').eq('status', 'pending').order('created_at').limit(200);
  const { data: storeRows } = await db.from('stores').select('id,name');
  const storeName = Object.fromEntries((storeRows || []).map((x) => [x.id, x.name]));
  const rows = error ? [] : data || [];
  card.append(el('div', { className: 'q-head' }, [el('h2', { textContent: 'Photos from stores and FieldSpecs' }), el('span', { className: 'chip ' + (rows.length ? 'brass' : 'ok'), textContent: rows.length ? rows.length + ' waiting' : 'None waiting' })]),
    el('p', { className: 'small muted', textContent: 'Check that each photo is really the stage it was sent as. Approve to add it to the reference pictures, change the stage first if it is wrong, or reject it. "Chart hue" is the built-in color for that stage; a photo far from it may be mislabeled or in odd light.' }));
  if (error) { card.append(el('div', { className: 'note err', textContent: 'Could not load the photos.' })); return; }
  if (!rows.length) return;
  const chartHue = (n) => { const s = STAGES.find((x) => x.num === n); return s && REFS[s.key] ? REFS[s.key].hue : null; };
  const grid = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px' });
  const remove = (box) => { box.remove(); };
  rows.forEach((r) => {
    const pic = el('div', { className: 'ph', style: 'height:160px;display:flex;align-items:center;justify-content:center;background:var(--surface-2);border-radius:4px', textContent: 'Loading photo…' });
    db.storage.from(PHOTO_BUCKET).createSignedUrl(r.photo_path, 3600).then(({ data: u }) => { if (u && u.signedUrl) pic.replaceWith(el('img', { src: u.signedUrl, alt: 'Sent as Stage ' + r.stage, style: 'width:100%;height:160px;object-fit:cover;border-radius:4px' })); else pic.textContent = 'Photo not available'; });
    const sel = el('select', { ariaLabel: 'Stage' }, STAGES.map((s) => el('option', { value: s.num, textContent: 'Stage ' + s.num + ': ' + s.name, selected: s.num === r.stage })));
    const ok = el('button', { className: 'btn primary small', textContent: 'Approve' });
    const no = el('button', { className: 'btn danger small', textContent: 'Reject' });
    const box = el('div', { className: 'card stack' }, [pic,
      el('strong', { textContent: 'Sent as Stage ' + r.stage }),
      el('span', { className: 'small muted', textContent: (storeName[r.store_id] || 'Store') + ' · ' + (r.sender_kind === 'fieldspec' ? 'FieldSpec' : r.sender_kind === 'admin' ? 'My Banana' : 'Store staff') + ' ' + (r.sender_email || '') + ' · ' + fmt(r.created_at) }),
      el('span', { className: 'small', textContent: 'Measured hue ' + Number(r.hue).toFixed(1) + (chartHue(r.stage) !== null ? ' · chart hue ' + chartHue(r.stage).toFixed(1) : '') + ' · spots ' + Number(r.spot).toFixed(1) }),
      sel, el('div', { className: 'acts' }, [ok, no])]);
    ok.addEventListener('click', async () => { ok.disabled = true; const { error: e } = await db.rpc('approve_reference_submission', { p_id: r.id, p_stage: Number(sel.value) }); if (e) { ok.disabled = false; return toast('Could not approve.'); } remove(box); toast('Approved as Stage ' + sel.value + '.', true); });
    no.addEventListener('click', async () => { no.disabled = true; const { error: e } = await db.from('reference_submissions').update({ status: 'rejected', reviewed_at: new Date().toISOString() }).eq('id', r.id); if (e) { no.disabled = false; return toast('Could not reject.'); } await db.storage.from(PHOTO_BUCKET).remove([r.photo_path]); remove(box); toast('Rejected. The coach will not use it.', true); });
    grid.append(box);
  });
  const all = el('button', { className: 'btn small', textContent: 'Approve all ' + rows.length + ' as sent', style: 'align-self:flex-start' });
  all.addEventListener('click', async () => {
    if (!window.confirm('Approve all ' + rows.length + ' photos at the stage they were sent as? Only do this if you have looked at them.')) return;
    all.disabled = true; let n = 0;
    for (const r of rows) { const { error: e } = await db.rpc('approve_reference_submission', { p_id: r.id, p_stage: null }); if (!e) n++; }
    toast(n + ' approved.', n > 0); view.textContent = ''; libraryTab();
  });
  card.append(grid, all);
}

async function addSamples(stage, input) {
  const files = [...(input.files || [])];
  if (!files.length) return;
  const msg = document.getElementById('ref-msg');
  let ok = 0;
  for (let i = 0; i < files.length; i++) {
    if (msg) msg.textContent = 'Measuring picture ' + (i + 1) + ' of ' + files.length + '…';
    try {
      const url = URL.createObjectURL(files[i]);
      const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
      const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      const r = readSource(img, w, h, true, true);
      if (!r || !r.ok) { URL.revokeObjectURL(url); continue; }
      const sc = Math.min(1, SCAN.photoMaxSide / Math.max(w, h));
      const cv = el('canvas', { width: Math.round(w * sc), height: Math.round(h * sc) });
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      const blob = await new Promise((res) => cv.toBlob((b) => res(b), 'image/jpeg', 0.8));
      const id = crypto.randomUUID(), path = 'reference/' + id + '.jpg';
      const up = await db.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      const { error } = await db.from('reference_samples').insert({
        id, stage: stage.num, hue: r.hue, spot: r.spot || 0, l: r.L || 0, chroma: r.chroma || 0,
        cct: (r.light && r.light.cct) || 0, photo_path: up.error ? null : path });
      if (!error) ok++;
    } catch (e) { /* skip unreadable file */ }
  }
  toast(ok + ' of ' + files.length + ' added to ' + stage.name + (ok < files.length ? '. The rest had no clear banana in the picture.' : '.'), ok > 0);
  view.textContent = ''; libraryTab();
}

// ---------- stores ----------
async function storesTab() {
  view.append(el('p', { className: 'muted', textContent: 'Loading stores…' }));
  const [{ data, error }, brandRes] = await Promise.all([db.from('stores').select('*').order('name'), db.from('brands').select('id,name').eq('active', true).order('sort')]);
  const brandOpts = brandRes.data || [];
  view.textContent = '';
  if (error) { view.append(el('div', { className: 'note err', textContent: 'Could not load the stores.' })); return; }
  view.append(el('div', { className: 'stack' }, [el('h1', { textContent: 'Pilot stores' }),
    el('p', { className: 'muted', textContent: 'Shoppers pick from this list before they scan. Stores that are turned off are hidden from shoppers. Set the retailer so stores group into retailer reports. Set the banana brand the store sells: shoppers at that store are not asked for a brand. Leave it as "Not set" and shoppers pick a brand themselves. Tick "Brands may see store name" only when the store has given permission; otherwise producer reports combine it with other unnamed stores.' })]));
  const f = { name: el('input', { type: 'text', id: 's-name', maxLength: 120 }), retailer: el('input', { type: 'text', id: 's-retailer', maxLength: 80, placeholder: 'e.g. Kroger' }), city: el('input', { type: 'text', id: 's-city', maxLength: 80 }), state: el('input', { type: 'text', id: 's-state', maxLength: 20 }), zip: el('input', { type: 'text', id: 's-zip', maxLength: 10 }) };
  const add = el('button', { className: 'btn primary', textContent: 'Add store' });
  add.addEventListener('click', async () => {
    if (!f.name.value.trim()) return toast('The store needs a name.');
    const { error: e } = await db.from('stores').insert({ name: f.name.value.trim(), retailer: f.retailer.value.trim() || null, city: f.city.value.trim() || null, state: f.state.value.trim() || null, zip: f.zip.value.trim() || null });
    if (e) return toast('Could not add the store.');
    view.textContent = ''; storesTab();
  });
  const fld = (label, input) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input]);
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Add a store' }), el('div', { className: 'grid-form' }, [fld('Store name', f.name), fld('Retailer or chain', f.retailer), fld('City', f.city), fld('State', f.state), fld('ZIP', f.zip), add])]));
  const table = el('table', {}, [el('thead', {}, [el('tr', {}, ['Store', 'Retailer or chain', 'Brand sold', 'Store offers', 'City', 'State', 'ZIP', 'Shown to shoppers', 'Shopper ratings on', 'Brands may see store name', ''].map((t) => el('th', { textContent: t })))])]);
  const body = el('tbody'); table.append(body);
  (data || []).forEach((s) => {
    const on = el('input', { type: 'checkbox', checked: s.active, ariaLabel: 'Show ' + s.name + ' to shoppers' });
    on.addEventListener('change', async () => { const { error: e } = await db.from('stores').update({ active: on.checked }).eq('id', s.id); if (e) { on.checked = !on.checked; toast('Could not change the store.'); } });
    const ret = el('input', { type: 'text', value: s.retailer || '', maxLength: 80, ariaLabel: 'Retailer for ' + s.name, style: 'min-width:120px' });
    ret.addEventListener('change', async () => { const { error: e } = await db.from('stores').update({ retailer: ret.value.trim() || null }).eq('id', s.id); if (e) toast('Could not save the retailer.'); });
    const br = el('select', { ariaLabel: 'Banana brand sold at ' + s.name, style: 'min-width:150px' }, [el('option', { value: '', textContent: 'Not set', selected: !s.brand_id })].concat(brandOpts.map((b) => el('option', { value: b.id, textContent: b.name, selected: s.brand_id === b.id }))));
    br.addEventListener('change', async () => { const { error: e } = await db.from('stores').update({ brand_id: br.value || null }).eq('id', s.id); if (e) { br.value = s.brand_id || ''; toast('Could not save the brand.'); } else s.brand_id = br.value || null; });
    const offers = el('select', { ariaLabel: 'Store offers for ' + s.name, style: 'min-width:180px' }, [['off', 'Off'], ['included', 'Included in plan'], ['paid', 'Paid add-on (on)']].map(([v, t]) => el('option', { value: v, textContent: t, selected: (s.offers_mode || 'off') === v })));
    offers.addEventListener('change', async () => { const { error: e } = await db.from('stores').update({ offers_mode: offers.value }).eq('id', s.id); if (e) { offers.value = s.offers_mode || 'off'; toast('Could not change store offers.'); } else s.offers_mode = offers.value; });
    const perm = el('input', { type: 'checkbox', checked: !!s.brands_may_see, ariaLabel: 'Brands may see the name of ' + s.name });
    perm.addEventListener('change', async () => {
      if (perm.checked && !window.confirm('Only tick this if ' + s.name + ' has given permission for producers to see its name in brand reports. Continue?')) { perm.checked = false; return; }
      const { error: e } = await db.from('stores').update({ brands_may_see: perm.checked }).eq('id', s.id); if (e) { perm.checked = !perm.checked; toast('Could not change the permission.'); }
    });
    const rate = el('input', { type: 'checkbox', checked: s.ratings_enabled !== false, ariaLabel: 'Shopper ratings on for ' + s.name });
    rate.addEventListener('change', async () => { const { error: e } = await db.from('stores').update({ ratings_enabled: rate.checked }).eq('id', s.id); if (e) { rate.checked = !rate.checked; toast('Could not change ratings for this store.'); } else toast('Ratings ' + (rate.checked ? 'on' : 'off') + ' for ' + s.name + '.', true); });
    const del = el('button', { className: 'btn danger small', textContent: 'Delete' });
    del.addEventListener('click', async () => {
      if (!window.confirm('Delete ' + s.name + '? Scans already taken there stay in the log but lose the store name. To keep the name, turn the store off instead.')) return;
      const { error: e } = await db.from('stores').delete().eq('id', s.id);
      if (e) return toast('Could not delete the store.');
      view.textContent = ''; storesTab();
    });
    body.append(el('tr', {}, [el('td', { textContent: s.name }), el('td', {}, [ret]), el('td', {}, [br]), el('td', {}, [offers]), el('td', { textContent: s.city || '' }), el('td', { textContent: s.state || '' }), el('td', { textContent: s.zip || '' }), el('td', {}, [on]), el('td', {}, [rate]), el('td', {}, [perm]), el('td', {}, [del])]));
  });
  if (!(data || []).length) body.append(el('tr', {}, [el('td', { colSpan: 11, className: 'muted', textContent: 'No stores yet. Until you add one, shoppers type their store name.' })]));
  view.append(el('div', { className: 'card' }, [el('div', { className: 'scroll' }, [table])]));
  view.append(el('p', { className: 'small muted', textContent: 'Store offers: Off hides them. "Included in plan" and "Paid add-on (on)" both let the store post sales and markdowns; set it back to Off to switch a paid add-on off.' }));
  await ratingsCard();
  await storeLoginsCard(data || []);
  await supplySetupCard(data || []);
  await partnerLoginsCard(brandOpts);
  await producerOptionsCard();
  await colorChartCard();
  emailTestCard();
}

// Email notices for quality concerns: send a test to the signed-in admin.
function emailTestCard() {
  const btn = el('button', { className: 'btn primary', textContent: 'Send me a test email', style: 'align-self:flex-start' });
  const out = el('p', { className: 'small muted' });
  btn.addEventListener('click', async () => {
    btn.disabled = true; out.textContent = 'Sending…';
    const { data, error } = await db.functions.invoke('notify-concern', { body: { event: 'test' } });
    btn.disabled = false;
    out.textContent = error ? 'Could not reach the email function.' : data && data.sent ? (data.via === 'gmail' ? 'Sent through Gmail, because the Resend key is not in Supabase yet. Add RESEND_API_KEY under Edge Functions > Secrets.' : 'Sent from notification@mybanana.app through Resend. Check your inbox (and spam folder).') : (data && data.reason) || 'Not sent.';
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Email notices' }),
    el('p', { className: 'small muted', textContent: 'Quality-concern emails go to the brand\'s quality team when a concern arrives, and to the sender when the brand replies. They are sent from notification@mybanana.app through Resend (Supabase secret RESEND_API_KEY), and replies go to support@mybanana.app.' }),
    btn, out]));
}

const fieldOf = (label, input) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input]);

// Store supply setup: region, supplier or DC, delivery days, order cycle, ripening cycle. Starting examples, all changeable.
async function supplySetupCard(storeList) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Store supply setup' }),
    el('p', { className: 'small muted', textContent: 'Used by the chain view (regions), the producer "Supply or store?" table and the ripening lead-time guide. Each store and distribution center can differ: start with the examples and change them as you learn each store.' })]);
  view.append(card);
  if (!storeList.length) { card.append(el('p', { className: 'muted', textContent: 'Add a store first.' })); return; }
  const pick = el('select', { id: 'ss-store' }, storeList.map((x) => el('option', { value: x.id, textContent: x.name })));
  const region = el('input', { type: 'text', id: 'ss-region', maxLength: 60, placeholder: 'e.g. Atlanta North' });
  const supplier = el('input', { type: 'text', id: 'ss-supplier', maxLength: 80, placeholder: 'e.g. Forest Park DC' });
  const every = el('input', { type: 'number', id: 'ss-every', min: 1, max: 14, step: 1 });
  const ripen = el('input', { type: 'number', id: 'ss-ripen', min: 1, max: 14, step: 1 });
  const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
  const boxes = DAYS.map(([v]) => el('input', { type: 'checkbox', value: v }));
  const fill = () => {
    const x = storeList.find((y) => y.id === pick.value) || {};
    region.value = x.region || ''; supplier.value = x.supplier || ''; every.value = x.order_every_days || 2; ripen.value = x.ripening_days || 5;
    boxes.forEach((b) => { b.checked = !!(x.delivery_days || []).includes(b.value); });
  };
  pick.addEventListener('change', fill); fill();
  const save = el('button', { className: 'btn primary', textContent: 'Save setup' });
  save.addEventListener('click', async () => {
    const e1 = Math.round(Number(every.value)), r1 = Math.round(Number(ripen.value));
    if (!(e1 >= 1 && e1 <= 14) || !(r1 >= 1 && r1 <= 14)) return toast('Order cycle and ripening cycle must be 1 to 14 days.');
    const days = boxes.filter((b) => b.checked).map((b) => b.value);
    const row = { region: region.value.trim() || null, supplier: supplier.value.trim() || null, order_every_days: e1, ripening_days: r1, delivery_days: days.length ? days : null };
    const { error: e } = await db.from('stores').update(row).eq('id', pick.value);
    if (e) return toast('Could not save the setup.');
    Object.assign(storeList.find((y) => y.id === pick.value), row);
    toast('Store setup saved.', true);
  });
  card.append(el('div', { className: 'grid-form' }, [fieldOf('Store', pick), fieldOf('Region', region), fieldOf('Supplier or distribution center', supplier),
    fieldOf('Orders every (days)', every), fieldOf('Ripening cycle (days)', ripen)]),
    el('fieldset', {}, [el('legend', { className: 'label', textContent: 'Delivery days' }), el('div', { className: 'checks' }, boxes.map((b, i) => el('label', {}, [b, el('span', { textContent: DAYS[i][1] })])))]),
    el('div', { className: 'acts' }, [save]));
}

// Partner logins: chain buyers (mybanana.app/partner), FieldSpecs (mybanana.app/fieldspec, the stores of one chain or
// one area), retailer QA (the QA inbox for one chain) and producer quality teams (their own brand only).
const PARTNER_TYPES = [['buyer', 'Chain buyer'], ['specialist', 'FieldSpec'], ['quality', 'Retailer QA'], ['producer', 'Producer quality team']];
// ---------- Points and free-banana rewards ----------
// Shoppers earn points for using the app at a listed store; at the reward level they claim a free banana, good that day
// at a store that accepts rewards. My Banana pays stores back for rewards shown at their register (or a named sponsor does).
async function rewardsTab() {
  const { data: cfg, error } = await db.from('rewards_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !cfg) { view.append(el('div', { className: 'note err', textContent: 'Could not load the points settings.' })); return; }
  const num = (id, v, min, max) => el('input', { type: 'number', id, value: v, min, max, style: 'width:100px' });
  const f = { on: el('input', { type: 'checkbox', id: 'rw-on', checked: cfg.rewards_on }), scan: num('rw-scan', cfg.pts_scan, 0, 1000), survey: num('rw-survey', cfg.pts_survey, 0, 1000),
    rating: num('rw-rating', cfg.pts_rating, 0, 1000), quality: num('rw-quality', cfg.pts_quality, 0, 1000), cap: num('rw-cap', cfg.daily_cap, 1, 5000),
    need: num('rw-need', cfg.reward_points, 1, 10000), value: el('input', { type: 'number', id: 'rw-value', value: cfg.reward_value, min: 0.01, max: 20, step: 0.01, style: 'width:100px' }),
    expiry: num('rw-exp', cfg.expiry_days, 7, 730), sponsor: el('input', { type: 'text', id: 'rw-sponsor', value: cfg.sponsor_name || '', maxLength: 80, placeholder: 'Blank = My Banana pays' }) };
  const save = el('button', { className: 'btn primary', textContent: 'Save points settings' });
  save.addEventListener('click', async () => {
    const n = (x) => Number(x.value);
    if (!(n(f.value) > 0 && n(f.value) <= 20)) return toast('Free banana value must be $0.01 to $20.');
    const { error: e } = await db.from('rewards_settings').update({ rewards_on: f.on.checked, pts_scan: n(f.scan), pts_survey: n(f.survey), pts_rating: n(f.rating), pts_quality: n(f.quality),
      daily_cap: n(f.cap), reward_points: n(f.need), reward_value: n(f.value), expiry_days: n(f.expiry), sponsor_name: f.sponsor.value.trim() || null, updated_at: new Date().toISOString() }).eq('id', 1);
    toast(e ? 'Could not save. Check the numbers.' : 'Points settings saved.', !e);
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Points and free-banana rewards' }),
    el('p', { className: 'small muted', textContent: 'Shoppers earn points for using the app at a listed store, up to the daily cap. At the reward level they claim one free banana, good that day at a store that accepts rewards, shown at the register. My Banana pays the store back for each reward shown at its register. Name a sponsor to show "courtesy of" on rewards and record them as sponsored.' }),
    el('label', { className: 'opt' }, [f.on, el('span', { textContent: 'Points and rewards on' })]),
    el('div', { className: 'grid-form' }, [fieldOf('Points: banana scan (once per store a day)', f.scan), fieldOf('Points: survey', f.survey), fieldOf('Points: store rating', f.rating), fieldOf('Points: quality report', f.quality),
      fieldOf('Daily cap (points)', f.cap), fieldOf('Points for a free banana', f.need), fieldOf('Free banana value, up to ($)', f.value), fieldOf('Points expire after (days)', f.expiry), fieldOf('Sponsor name', f.sponsor), save])]));
  // stores that accept rewards
  const { data: stores } = await db.from('stores').select('id,name,city,active,rewards_accepted,reward_register_barcode').order('name');
  const tb = el('tbody');
  (stores || []).forEach((s) => {
    const acc = el('input', { type: 'checkbox', checked: !!s.rewards_accepted, ariaLabel: s.name + ' accepts free-banana rewards' });
    acc.addEventListener('change', async () => { const { error: e } = await db.from('stores').update({ rewards_accepted: acc.checked }).eq('id', s.id); if (e) { acc.checked = !acc.checked; toast('Could not change.'); } });
    const bc = el('input', { type: 'text', value: s.reward_register_barcode || '', maxLength: 40, ariaLabel: 'Reward register barcode for ' + s.name, placeholder: 'Optional', style: 'min-width:150px' });
    bc.addEventListener('change', async () => { const v = bc.value.trim(); if (v && !/^[0-9A-Za-z-]{4,40}$/.test(v)) return toast('Use 4 to 40 letters or numbers.'); const { error: e } = await db.from('stores').update({ reward_register_barcode: v || null }).eq('id', s.id); toast(e ? 'Could not save the barcode.' : 'Saved.', !e); });
    tb.append(el('tr', {}, [el('td', { textContent: s.name + (s.active ? '' : ' (hidden)') }), el('td', { textContent: s.city || '' }), el('td', {}, [acc]), el('td', {}, [bc])]));
  });
  if (!(stores || []).length) tb.append(el('tr', {}, [el('td', { colSpan: 4, className: 'muted', textContent: 'No stores yet.' })]));
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Stores that accept free-banana rewards' }),
    el('p', { className: 'small muted', textContent: 'Only tick a store after it agrees to give the free banana and be paid back. The reward register barcode is optional: the cashier scans it to apply the free banana; without one, the cashier applies it by hand and writes the reward code on the receipt.' }),
    el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Store', 'City', 'Accepts rewards', 'Reward register barcode'].map((x) => el('th', { textContent: x })))]), tb])])]));
  // monthly report for paying stores back
  const month = el('input', { type: 'month', id: 'rw-month', value: new Date().toISOString().slice(0, 7) });
  const out = el('div', { className: 'stack' });
  const draw = async () => {
    const [y, m] = month.value.split('-').map(Number); if (!y) return;
    const from = month.value + '-01', to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const { data: rows } = await db.rpc('rewards_by_store', { p_from: from, p_to: to });
    out.textContent = '';
    const list = Array.isArray(rows) ? rows : [];
    const tb2 = el('tbody'); let total = 0;
    list.forEach((r) => { total += Number(r.value_shown || 0); tb2.append(el('tr', {}, [el('td', { textContent: r.store }), el('td', { textContent: String(r.claimed) }), el('td', { textContent: String(r.shown) }), el('td', { textContent: '$' + Number(r.value_shown).toFixed(2) }), el('td', { textContent: String(r.sponsored) })])); });
    if (!list.length) tb2.append(el('tr', {}, [el('td', { colSpan: 5, className: 'muted', textContent: 'No free bananas claimed this month.' })]));
    out.append(el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Store', 'Claimed', 'Shown at register', 'Up to (pay back)', 'Sponsored'].map((x) => el('th', { textContent: x })))]), tb2])]),
      el('p', { className: 'small', textContent: 'Most to pay back this month: $' + total.toFixed(2) + '. Check against each store\'s register report before paying.' }));
  };
  month.addEventListener('change', draw);
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Free bananas by store' }), fieldOf('Month', month), out]));
  draw();
  const [{ count: accts }, { count: ledger }] = await Promise.all([db.from('points_accounts').select('id', { count: 'exact', head: true }), db.from('points_ledger').select('id', { count: 'exact', head: true })]);
  view.append(el('p', { className: 'small muted', textContent: (ledger || 0) + ' points entries · ' + (accts || 0) + ' shoppers saved their points with an email.' }));
}

// Shopper star ratings: one switch for every store, the public ranking, and its thresholds.
// Each store also has its own "Shopper ratings on" box in the stores table.
async function ratingsCard() {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Shopper ratings' }),
    el('p', { className: 'small muted', textContent: 'Shoppers can give 1 to 5 stars for the bananas and the banana display after a scan. Ratings show in the store, chain and brand reports. The public "Great bananas near you" list on the Coupons screen shows only stores with ratings on, enough ratings in the last 30 days, and a high banana rating; lower-rated stores are never listed.' })]);
  view.append(card);
  const { data, error } = await db.from('rating_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !data) { card.append(el('div', { className: 'note err', textContent: 'Could not load the rating settings.' })); return; }
  const allOn = el('input', { type: 'checkbox', id: 'rt-all', checked: data.ratings_on });
  const rankOn = el('input', { type: 'checkbox', id: 'rt-rank', checked: data.ranking_on });
  const minN = el('input', { type: 'number', id: 'rt-min', min: 1, max: 100, value: data.ranking_min_ratings, style: 'width:90px' });
  const minAvg = el('select', { id: 'rt-avg', style: 'width:auto' }, ['3.5', '4.0', '4.5'].map((v) => el('option', { value: v, textContent: v + ' stars and up', selected: Number(data.ranking_min_avg).toFixed(1) === v })));
  const save = el('button', { className: 'btn primary', textContent: 'Save rating settings' });
  save.addEventListener('click', async () => {
    const n = Number(minN.value);
    if (!(n >= 1 && n <= 100)) return toast('Minimum ratings must be 1 to 100.');
    const { error: e } = await db.from('rating_settings').update({ ratings_on: allOn.checked, ranking_on: rankOn.checked, ranking_min_ratings: n, ranking_min_avg: Number(minAvg.value), updated_at: new Date().toISOString() }).eq('id', 1);
    if (e) return toast('Could not save the rating settings.');
    toast(allOn.checked ? 'Rating settings saved.' : 'Ratings are off for every store.', true);
  });
  const opt = (input, text) => el('label', { className: 'opt' }, [input, el('span', { textContent: text })]);
  card.append(opt(allOn, 'Shopper ratings on (all stores)'), opt(rankOn, 'Show the "Great bananas near you" list'),
    el('div', { className: 'grid-form' }, [el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'rt-min', textContent: 'Ratings needed to be listed (30 days)' }), minN]),
      el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'rt-avg', textContent: 'Banana rating needed' }), minAvg]), save]));
}

async function partnerLoginsCard(brandOpts) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Chain, FieldSpec, QA and producer logins' }),
    el('p', { className: 'small muted', textContent: 'Chain buyers see every store whose "Retailer or chain" matches the chain name. A FieldSpec sees the stores of that chain in their area (blank area = all) and sends concerns with photos at mybanana.app/fieldspec. Retailer QA gets the chain\'s concerns by email and records DC findings at mybanana.app/partner. Producer logins see their own brand only, with stores unnamed unless the store gave permission.' })]);
  view.append(card);
  const { data, error } = await db.from('partner_users').select('*').order('created_at');
  if (error) { card.append(el('div', { className: 'note err', textContent: 'Could not load the logins.' })); return; }
  const kind = el('select', { id: 'pu-kind' }, PARTNER_TYPES.map(([v, t]) => el('option', { value: v, textContent: t })));
  const email = el('input', { type: 'email', id: 'pu-email', maxLength: 254, placeholder: 'name@company.com' });
  const chain = el('input', { type: 'text', id: 'pu-chain', maxLength: 80, placeholder: 'Same as the stores\' Retailer or chain' });
  const region = el('input', { type: 'text', id: 'pu-region', maxLength: 60, placeholder: 'Blank = all areas' });
  const brand = el('select', { id: 'pu-brand' }, brandOpts.map((b) => el('option', { value: b.id, textContent: b.name })));
  const chainBit = fieldOf('Chain name', chain), regionBit = fieldOf('Area or region (FieldSpec)', region), brandBit = fieldOf('Brand', brand);
  const sync = () => { chainBit.hidden = kind.value === 'producer'; regionBit.hidden = kind.value !== 'specialist'; brandBit.hidden = kind.value !== 'producer'; };
  kind.addEventListener('change', sync);
  const add = el('button', { className: 'btn primary', textContent: 'Add login' });
  add.addEventListener('click', async () => {
    const em = email.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return toast('Enter a valid email.');
    const row = kind.value === 'producer'
      ? { email: em, kind: 'producer', brand_id: brand.value, role: 'quality' }
      : { email: em, kind: 'chain', retailer: chain.value.trim(), region: kind.value === 'specialist' ? (region.value.trim() || null) : null, role: kind.value };
    if (row.kind === 'chain' && !row.retailer) return toast('Enter the chain name.');
    const { error: e } = await db.from('partner_users').insert(row);
    if (e) return toast(/duplicate|unique/i.test(e.message || '') ? 'That login already exists.' : 'Could not add the login.');
    view.textContent = ''; storesTab();
  });
  card.append(el('div', { className: 'grid-form' }, [fieldOf('Type', kind), fieldOf('Email', email), chainBit, regionBit, brandBit, add]));
  sync();
  const names = Object.fromEntries(brandOpts.map((b) => [b.id, b.name]));
  const label = (u) => u.kind === 'producer' ? 'Producer quality' : u.role === 'specialist' ? 'FieldSpec' : u.role === 'quality' ? 'Retailer QA' : 'Chain buyer';
  const tb = el('tbody');
  (data || []).forEach((u) => {
    const del = el('button', { className: 'btn danger small', textContent: 'Remove' });
    del.addEventListener('click', async () => { if (!window.confirm('Remove the login for ' + u.email + '?')) return; const { error: e } = await db.from('partner_users').delete().eq('id', u.id); if (e) return toast('Could not remove.'); view.textContent = ''; storesTab(); });
    tb.append(el('tr', {}, [el('td', { textContent: u.email }), el('td', { textContent: label(u) }),
      el('td', { textContent: u.kind === 'chain' ? u.retailer + (u.region ? ' · ' + u.region : '') : names[u.brand_id] || '' }), el('td', {}, [del])]));
  });
  if (!(data || []).length) tb.append(el('tr', {}, [el('td', { colSpan: 4, className: 'muted', textContent: 'No partner logins yet.' })]));
  card.append(el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Email', 'Type', 'Chain, area or brand', ''].map((x) => el('th', { textContent: x })))]), tb])]),
    el('div', { className: 'acts' }, [el('a', { className: 'btn', href: 'partner/', textContent: 'Open the partner page' }), el('a', { className: 'btn', href: 'fieldspec/', textContent: 'Open the FieldSpec page' })]));
  await retailerQaCard();
}

// Where each chain's QA concerns are emailed, who is copied, the subject line and the response time.
async function retailerQaCard() {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Retailer QA settings' }),
    el('p', { className: 'small muted', textContent: 'For each chain: the QA inbox emails get every new concern (Retailer QA logins get it too). Copied emails get new concerns and the QA findings. Concerns not picked up within the response time are flagged in the QA inbox.' })]);
  view.append(card);
  const { data, error } = await db.from('retailer_qa_settings').select('*').order('retailer');
  if (error) { card.append(el('div', { className: 'note err', textContent: 'Could not load the QA settings.' })); return; }
  const split = (t) => t.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const bad = (list) => list.find((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
  const row = (r) => {
    const ret = el('input', { type: 'text', maxLength: 80, value: r ? r.retailer : '', placeholder: 'Chain name, e.g. Kroger', disabled: !!r, ariaLabel: 'Chain' });
    const qa = el('textarea', { rows: 2, value: r ? (r.qa_emails || []).join(', ') : '', placeholder: 'qa@chain.com', ariaLabel: 'QA inbox emails' });
    const cc = el('textarea', { rows: 2, value: r ? (r.cc_emails || []).join(', ') : '', placeholder: 'Optional', ariaLabel: 'Copied emails' });
    const subj = el('input', { type: 'text', maxLength: 80, value: r ? r.subject_prefix : 'Bananas – Quality Concern', ariaLabel: 'Subject starts with' });
    const hrs = el('input', { type: 'number', min: 1, max: 336, value: r ? r.response_hours : 48, ariaLabel: 'Response hours' });
    const save = el('button', { className: 'btn primary small', textContent: r ? 'Save' : 'Add chain' });
    save.addEventListener('click', async () => {
      const name = ret.value.trim().toLowerCase(), q = split(qa.value), c = split(cc.value), h = Number(hrs.value);
      if (!name) return toast('Enter the chain name.');
      if (bad(q) || bad(c)) return toast('Check the email ' + (bad(q) || bad(c)) + '.');
      if (!(h >= 1 && h <= 336)) return toast('Response time must be 1 to 336 hours.');
      const { error: e } = await db.from('retailer_qa_settings').upsert({ retailer: name, qa_emails: q, cc_emails: c, subject_prefix: subj.value.trim() || 'Bananas – Quality Concern', response_hours: h });
      if (e) return toast('Could not save.');
      toast('QA settings saved for ' + name + '.', true);
      if (!r) { view.textContent = ''; storesTab(); }
    });
    const del = r ? el('button', { className: 'btn danger small', textContent: 'Remove' }) : '';
    if (r) del.addEventListener('click', async () => { if (!window.confirm('Remove QA settings for ' + r.retailer + '?')) return; const { error: e } = await db.from('retailer_qa_settings').delete().eq('retailer', r.retailer); if (e) return toast('Could not remove.'); view.textContent = ''; storesTab(); });
    return el('div', { className: 'card stack' }, [el('div', { className: 'grid-form' }, [fieldOf('Chain', ret), fieldOf('QA inbox emails', qa), fieldOf('Copy (cc)', cc), fieldOf('Subject starts with', subj), fieldOf('Response time (hours)', hrs)]),
      el('div', { className: 'acts' }, [save, del])]);
  };
  (data || []).forEach((r) => card.append(row(r)));
  card.append(el('span', { className: 'label', textContent: 'Add a chain' }), row(null));
}

// Producer options (paid, switched on per brand) and licensing (co-branding at the brand's stores).
async function producerOptionsCard() {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Producer options and licensing' }),
    el('p', { className: 'small muted', textContent: 'Switch on the paid options a producer has bought. "Licensed" puts the producer\'s name on My Banana at the stores that carry its brand (for example "Offered by Chiquita"), between the dates set. Billing is handled in Brand Education.' })]);
  view.append(card);
  const { data, error } = await db.from('brands').select('id,name,kind,feedback_enabled,languages_enabled,license_active,cobrand_text,license_starts,license_ends').eq('kind', 'brand').order('sort');
  if (error) { card.append(el('div', { className: 'note err', textContent: 'Could not load the brands.' })); return; }
  const tb = el('tbody');
  (data || []).forEach((b) => {
    const fb = el('input', { type: 'checkbox', checked: b.feedback_enabled, ariaLabel: 'Brand shelf feedback for ' + b.name });
    const lg = el('input', { type: 'checkbox', checked: b.languages_enabled, ariaLabel: 'Languages for ' + b.name });
    const lic = el('input', { type: 'checkbox', checked: b.license_active, ariaLabel: 'Licensed: ' + b.name });
    const txt = el('input', { type: 'text', maxLength: 60, value: b.cobrand_text || '', placeholder: 'Offered by ' + b.name, ariaLabel: 'Co-brand line for ' + b.name, style: 'min-width:180px' });
    const st = el('input', { type: 'date', value: b.license_starts || '', ariaLabel: 'License starts' });
    const en = el('input', { type: 'date', value: b.license_ends || '', ariaLabel: 'License ends' });
    const save = el('button', { className: 'btn small primary', textContent: 'Save' });
    save.addEventListener('click', async () => {
      if (st.value && en.value && en.value < st.value) return toast('The end date is before the start date.');
      const { error: e } = await db.from('brands').update({ feedback_enabled: fb.checked, languages_enabled: lg.checked, license_active: lic.checked, cobrand_text: txt.value.trim() || null, license_starts: st.value || null, license_ends: en.value || null }).eq('id', b.id);
      if (e) return toast('Could not save ' + b.name + '.');
      toast(b.name + ' saved.', true);
    });
    tb.append(el('tr', {}, [el('td', { textContent: b.name }), el('td', {}, [fb]), el('td', {}, [lg]), el('td', {}, [lic]), el('td', {}, [txt]), el('td', {}, [st]), el('td', {}, [en]), el('td', {}, [save])]));
  });
  card.append(el('div', { className: 'scroll' }, [el('table', { style: 'min-width:900px' }, [el('thead', {}, [el('tr', {}, ['Brand', 'Brand shelf feedback', 'Languages', 'Licensed', 'Co-brand line', 'From', 'To', ''].map((x) => el('th', { textContent: x })))]), tb])]));
}

// Store logins: the store page (mybanana.app/store) opens only for emails added here, and only for that store.
async function storeLoginsCard(storeList) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Store logins' }),
    el('p', { className: 'small muted', textContent: 'Add the email of each person who should use the Banana Coach store page at mybanana.app/store. They create an account there with that email, confirm it, and see only their store.' })]);
  view.append(card);
  if (!storeList.length) { card.append(el('p', { className: 'muted', textContent: 'Add a store first.' })); return; }
  const { data, error } = await db.from('store_users').select('id,store_id,email,role,created_at').order('created_at');
  if (error) { card.append(el('div', { className: 'note err', textContent: 'Could not load store logins.' })); return; }
  const st = el('select', { id: 'su-store' }, storeList.map((x) => el('option', { value: x.id, textContent: x.name })));
  const em = el('input', { type: 'email', id: 'su-email', maxLength: 254, placeholder: 'name@store.com' });
  const rl = el('select', { id: 'su-role' }, [['manager', 'Manager'], ['staff', 'Staff']].map(([v, t]) => el('option', { value: v, textContent: t })));
  const add = el('button', { className: 'btn primary', textContent: 'Add login' });
  add.addEventListener('click', async () => {
    const email = em.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Enter a valid email.');
    const { error: e } = await db.from('store_users').insert({ store_id: st.value, email, role: rl.value });
    if (e) return toast(/duplicate|unique/i.test(e.message || '') ? 'That email is already on this store.' : 'Could not add the login.');
    view.textContent = ''; storesTab();
  });
  const fld = (label, input) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input]);
  card.append(el('div', { className: 'grid-form' }, [fld('Store', st), fld('Email', em), fld('Role', rl), add]));
  const names = Object.fromEntries(storeList.map((x) => [x.id, x.name]));
  const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Store', 'Email', 'Role', ''].map((x) => el('th', { textContent: x })))])]);
  const b = el('tbody'); t.append(b);
  (data || []).forEach((u) => {
    const del = el('button', { className: 'btn danger small', textContent: 'Remove' });
    del.addEventListener('click', async () => { if (!window.confirm('Remove ' + u.email + ' from ' + (names[u.store_id] || 'this store') + '?')) return; const { error: e } = await db.from('store_users').delete().eq('id', u.id); if (e) return toast('Could not remove.'); view.textContent = ''; storesTab(); });
    b.append(el('tr', {}, [el('td', { textContent: names[u.store_id] || '' }), el('td', { textContent: u.email }), el('td', { textContent: u.role === 'manager' ? 'Manager' : 'Staff' }), el('td', {}, [del])]));
  });
  if (!(data || []).length) b.append(el('tr', {}, [el('td', { colSpan: 4, className: 'muted', textContent: 'No store logins yet.' })]));
  card.append(el('div', { className: 'scroll' }, [t]), el('a', { className: 'btn', href: 'store/', textContent: 'Open the store page', style: 'align-self:flex-start' }));
}

// Supplier color chart numbers: used by the Color Request Guide on the store page.
async function colorChartCard() {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Supplier color chart numbers' }),
    el('p', { className: 'small muted', textContent: 'Which number on the supplier\'s banana color chart (1 to 7) matches each My Banana stage. The store page\'s Color Request Guide uses these to tell a store which color to ask for. Leave blank until set: the guide then says "riper" or "greener" instead of a number.' })]);
  view.append(card);
  const { data, error } = await db.from('color_chart').select('stage,chart_color').order('stage');
  if (error) { card.append(el('div', { className: 'note err', textContent: 'Could not load the color chart numbers.' })); return; }
  const inputs = STAGES.map((x) => { const r = (data || []).find((d) => d.stage === x.num) || {}; return el('input', { type: 'text', id: 'cc-' + x.num, maxLength: 10, value: r.chart_color || '', placeholder: 'e.g. 3.5' }); });
  const save = el('button', { className: 'btn primary', textContent: 'Save numbers' });
  save.addEventListener('click', async () => {
    for (let i = 0; i < STAGES.length; i++) {
      const { error: e } = await db.from('color_chart').update({ chart_color: inputs[i].value.trim() || null, updated_at: new Date().toISOString() }).eq('stage', STAGES[i].num);
      if (e) return toast('Could not save the color chart numbers.');
    }
    toast('Color chart numbers saved.', true);
  });
  card.append(el('div', { className: 'grid-form' }, STAGES.map((x, i) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: inputs[i].id, textContent: 'Stage ' + x.num + ': ' + x.name }), inputs[i]])).concat([save])));
  const { data: cs } = await db.from('coach_settings').select('days_per_stage').eq('id', 1).maybeSingle();
  const dps = el('input', { type: 'number', id: 'cs-dps', min: 0.5, max: 7, step: 0.5, value: cs ? cs.days_per_stage : 2 });
  const save2 = el('button', { className: 'btn primary', textContent: 'Save' });
  save2.addEventListener('click', async () => {
    const v = Number(dps.value);
    if (!(v >= 0.5 && v <= 7)) return toast('Use a number from 0.5 to 7.');
    const { error: e } = await db.from('coach_settings').update({ days_per_stage: v, updated_at: new Date().toISOString() }).eq('id', 1);
    if (e) return toast('Could not save.'); toast('Lead-time setting saved.', true);
  });
  card.append(el('h2', { textContent: 'Ripening lead-time guide', style: 'margin-top:8px' }),
    el('p', { className: 'small muted', textContent: 'About how many days bananas take to move one My Banana stage on a store display. Starting example: 2 days. The chain view\'s lead-time guide uses it.' }),
    el('div', { className: 'grid-form' }, [el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'cs-dps', textContent: 'Days per stage on the display' }), dps]), save2]));
}

// ---------- store sign-ups (from mybanana.app/join) ----------
const SIGNUP_STATUS = [['new', 'New'], ['contacted', 'Contacted'], ['signed', 'Signed'], ['declined', 'Declined']];
async function refreshSignupCount() {
  const { count } = await db.from('store_signups').select('id', { count: 'exact', head: true }).eq('status', 'new');
  const c = $('signup-count'); if (!c) return;
  c.textContent = count ? String(count) + ' new' : ''; c.hidden = !count;
}
async function signupsTab() {
  view.append(el('p', { className: 'muted', textContent: 'Loading sign-ups…' }));
  const { data, error } = await db.from('store_signups').select('*').order('created_at', { ascending: false }).limit(2000);
  view.textContent = '';
  if (error) { view.append(el('div', { className: 'note err', textContent: 'Could not load the sign-ups.' })); return; }
  const list = data || [];
  // the "Banana Coach for your store" card on the shopper home screen: on or off
  const { data: hs } = await db.from('home_settings').select('show_store_card').eq('id', 1).maybeSingle();
  const cardOn = el('input', { type: 'checkbox', checked: !!(hs && hs.show_store_card) });
  const cardLine = el('span', { className: 'small muted' });
  const sayCard = () => { cardLine.textContent = cardOn.checked ? 'Shoppers see the card at the bottom of the home screen.' : 'The card is hidden from shoppers.'; };
  sayCard();
  cardOn.addEventListener('change', async () => {
    const { error: e } = await db.from('home_settings').update({ show_store_card: cardOn.checked, updated_at: new Date().toISOString() }).eq('id', 1);
    if (e) { cardOn.checked = !cardOn.checked; toast('Could not change the setting.'); } else toast(cardOn.checked ? 'Banana Coach card is on.' : 'Banana Coach card is off.', true);
    sayCard();
  });
  view.append(el('div', { className: 'card stack' }, [el('strong', { textContent: 'Home screen card: "Banana Coach for your store"' }),
    el('label', { className: 'opt' }, [cardOn, el('span', { textContent: 'Show the card on the shopper home screen' })]), cardLine]));
  const exp = el('button', { className: 'btn primary small', textContent: 'Export sign-ups (CSV)' });
  exp.addEventListener('click', () => exportSignups(list));
  view.append(el('div', { className: 'head' }, [el('div', { className: 'stack', style: 'flex:1 1 420px' }, [el('h1', { textContent: 'Store sign-ups' }),
    el('p', { className: 'muted', textContent: 'Requests sent from mybanana.app/join. The plan is set from the daily transactions the store gave. Change the status as you follow up.' })]),
    el('div', { className: 'tools' }, [exp])]));
  const t = el('table', { style: 'min-width:1000px' }, [el('thead', {}, [el('tr', {}, ['Received', 'Store', 'Contact', 'Phone / email', 'City', 'Daily transactions', 'Plan', 'Preferred start', 'Notes', 'Status', 'Your notes', ''].map((h) => el('th', { textContent: h })))])]);
  const body = el('tbody'); t.append(body);
  list.forEach((r) => {
    const st = el('select', { ariaLabel: 'Status for ' + r.store_name }, SIGNUP_STATUS.map(([v, l]) => el('option', { value: v, textContent: l, selected: r.status === v })));
    st.addEventListener('change', async () => {
      const { error: e } = await db.from('store_signups').update({ status: st.value, updated_at: new Date().toISOString() }).eq('id', r.id);
      if (e) { st.value = r.status; return toast('Could not change the status.'); }
      r.status = st.value; refreshSignupCount();
    });
    const note = el('textarea', { rows: 2, maxLength: 2000, value: r.admin_notes || '', ariaLabel: 'Your notes for ' + r.store_name });
    note.addEventListener('change', async () => {
      const { error: e } = await db.from('store_signups').update({ admin_notes: note.value.trim() || null, updated_at: new Date().toISOString() }).eq('id', r.id);
      if (e) return toast('Could not save your notes.');
      r.admin_notes = note.value.trim() || null;
    });
    const del = el('button', { className: 'btn danger small', textContent: 'Delete' });
    del.addEventListener('click', async () => {
      if (!window.confirm('Delete the request from ' + r.store_name + '?')) return;
      const { error: e } = await db.from('store_signups').delete().eq('id', r.id);
      if (e) return toast('Could not delete.');
      view.textContent = ''; signupsTab(); refreshSignupCount();
    });
    const contact = el('td', {}, [el('div', { textContent: r.contact_name }), el('div', { className: 'small muted', textContent: r.contact_role || '' })]);
    const reach = el('td', {}, [r.phone ? el('div', {}, [el('a', { href: 'tel:' + r.phone.replace(/[^0-9+]/g, ''), textContent: r.phone })]) : '', r.email ? el('div', {}, [el('a', { href: 'mailto:' + r.email, textContent: r.email })]) : '']);
    body.append(el('tr', {}, [el('td', { textContent: fmt(r.created_at) }), el('td', {}, [el('strong', { textContent: r.store_name }), el('div', { className: 'small muted', textContent: r.chain_name || '' })]),
      contact, reach, el('td', { textContent: [r.street, r.city, r.state, r.zip].filter(Boolean).join(', ') }), el('td', { textContent: r.daily_transactions ? Number(r.daily_transactions).toLocaleString('en-US') : '' }),
      el('td', { textContent: r.plan || '' }), el('td', { textContent: r.preferred_start || '' }), el('td', { className: 'small', textContent: r.notes || '' }), el('td', {}, [st]), el('td', {}, [note]), el('td', {}, [del])]));
  });
  if (!list.length) body.append(el('tr', {}, [el('td', { colSpan: 12, className: 'muted', textContent: 'No sign-ups yet. Share mybanana.app/join with stores.' })]));
  view.append(el('div', { className: 'card' }, [el('div', { className: 'scroll' }, [t])]));
  refreshSignupCount();
}
function exportSignups(list) {
  const cell = (v) => { let s = v === null || v === undefined ? '' : String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const cols = ['created_at', 'store_name', 'chain_name', 'contact_name', 'contact_role', 'phone', 'email', 'street', 'city', 'state', 'zip', 'daily_transactions', 'plan', 'preferred_start', 'notes', 'status', 'admin_notes'];
  const lines = [cols.join(',')].concat(list.map((r) => cols.map((c) => cell(r[c])).join(',')));
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }));
  const a = el('a', { href: url, download: 'my-banana-store-signups-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

boot();

// ---------- mystery shoppers (any brand) ----------
async function mysteryTab() {
  const { data: brands } = await db.from('brands').select('id,name,kind').eq('kind', 'brand').order('name');
  const list = brands || [];
  if (!list.length) { view.append(el('div', { className: 'card muted', textContent: 'Add a brand first (Brand Education tab).' })); return; }
  const pick = el('select', { ariaLabel: 'Brand', style: 'width:auto' }, list.map((b) => el('option', { value: b.id, textContent: b.name })));
  const saved = localStorage.getItem('mb.mysteryBrand'); if (list.some((b) => b.id === saved)) pick.value = saved;
  const box = el('div', { className: 'stack' });
  const draw = () => { localStorage.setItem('mb.mysteryBrand', pick.value); mysteryManage(db, list.find((b) => b.id === pick.value), box, toast); };
  pick.addEventListener('change', draw);
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Mystery shoppers' }),
    el('p', { className: 'small muted', textContent: 'Manage mystery shopping for a brand. The brand\'s own partner logins can do the same on their partner page.' }), pick]), box);
  draw();
}
