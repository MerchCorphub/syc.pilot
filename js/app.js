// Scan Your Color pilot: shopper app
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, PHOTO_BUCKET, READER_VERSION, STAGES, SCAN, SESSION_MS, DISTANCE, EATING } from './config.js';
import { readSource, knnReady, estimateDistance, peelProfile } from './reader.js';
import { classify, effectiveRefs, isDim } from './classify.js';
import { initHome } from './home.js';
import { initAsk } from './ask.js';
import { initCreator } from './creator.js';
import { startI18n, getLang } from './i18n.js';
import { barcodeSvg } from './barcode.js';

// Shoppers are never signed in; keep this client separate from any admin session.
const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
const phoneClock = () => ({
  phone_time: new Date().toISOString(),
  phone_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
});
const r1 = (n) => (typeof n === 'number' && isFinite(n) ? Math.round(n * 10) / 10 : null);

// ---- what this phone remembers ----
const KEY = 'syc.pilot.v1';
let state = { deviceId: uuid(), deviceSaved: false, shopperId: null, store: null, scans: [] };
try { state = Object.assign(state, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* private mode */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } };
save();

let toastTimer = null;
// "Banana Coach for your store" card: shown only when admin switches it on
async function showStoreCard() {
  try { const { data } = await db.rpc('app_flags'); $('for-stores').hidden = !(data && data.store_card); } catch (e) { $('for-stores').hidden = true; }
}

function toast(msg, good) {
  const t = $('toast');
  t.textContent = msg; t.className = 'toast note ' + (good ? 'ok' : 'err'); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

// ---- phone details ----
let phone = null;
async function deviceInfo() {
  if (phone) return phone;
  const ua = navigator.userAgent || '';
  let model = '', os = '', browser = '';
  try {
    if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      const h = await navigator.userAgentData.getHighEntropyValues(['model', 'platform', 'platformVersion']);
      model = h.model || '';
      if (h.platform) os = (h.platform + ' ' + (h.platformVersion || '')).trim();
    }
  } catch (e) { /* not available */ }
  let m;
  if (!os) {
    if ((m = ua.match(/(?:iPhone|CPU) OS (\d+(?:_\d+)*)/))) os = 'iOS ' + m[1].replace(/_/g, '.');
    else if ((m = ua.match(/Android (\d+(?:\.\d+)*)/))) os = 'Android ' + m[1];
    else if (/Windows/.test(ua)) os = 'Windows';
    else if (/Mac OS X/.test(ua)) os = 'macOS';
    else if (/Linux/.test(ua)) os = 'Linux';
  }
  if (!model) {
    if (/iPhone/.test(ua)) model = 'iPhone';
    else if (/iPad/.test(ua)) model = 'iPad';
    else if ((m = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/))) model = m[1].trim();
    else model = /Mobi/.test(ua) ? 'Phone' : 'Computer';
  }
  if ((m = ua.match(/SamsungBrowser\/(\d+)/))) browser = 'Samsung Internet ' + m[1];
  else if ((m = ua.match(/(?:EdgiOS|EdgA|Edg)\/(\d+)/))) browser = 'Edge ' + m[1];
  else if ((m = ua.match(/FxiOS\/(\d+)|Firefox\/(\d+)/))) browser = 'Firefox ' + (m[1] || m[2]);
  else if ((m = ua.match(/CriOS\/(\d+)|Chrome\/(\d+)/))) browser = 'Chrome ' + (m[1] || m[2]);
  else if ((m = ua.match(/Version\/(\d+).*Safari/))) browser = 'Safari ' + m[1];
  else browser = 'Other';
  phone = { phone_model: model, os, browser, user_agent: ua.slice(0, 300) };
  return phone;
}

async function ensureDevice() {
  if (state.deviceSaved) return;
  const info = await deviceInfo();
  const { error } = await db.from('devices').insert({ id: state.deviceId, ...info });
  if (error && error.code !== '23505') throw error;
  state.deviceSaved = true; save();
}

// ---- screens ----
let current = null;      // the scan now on the result screen
let justSaved = false;
// ---- session: 5 minutes from when the app opens ----
let sessionStart = Date.now(), sessionId = uuid(), sessionSurveyDone = false, sessionNote = '';
const expired = () => !!sessionStart && Date.now() - sessionStart >= SESSION_MS;
function startSession() { sessionStart = Date.now(); sessionId = uuid(); sessionLogged = false; sessionSurveyDone = false; sessionNote = ''; eatTime = null; brand = null; }
function endSession(note) {
  stopCamera();
  sessionStart = null; sessionSurveyDone = false; current = null; sessionNote = note || ''; eatTime = null; brand = null;
  go('welcome');
}
const STARTS_WORK = ['register', 'store', 'brand', 'eat', 'scan'];
let sessionLogged = false;  // one anonymous session_started event per session
let brand = null;           // the brand for this session (optional): { id, name } or null
let brandFromStore = false; // true when the brand came from the store's setup, not the shopper

// ---- Ready When You Are: the shopper's eating plan, kept for this session only ----
let eatTime = null;         // desiredEatingTime: today | tomorrow | 2_3_days | later_this_week
let eatReturn = false;      // true when the shopper is changing the plan from a result

let screen = null;
let pts = null;                                        // points status (Rewards)
let home = null;                                       // Home Mode and BananaNews (js/home.js)
let askBox = null;                                     // Ask MyBanana (js/ask.js)
let creator = null;                                    // creator credit (js/creator.js)
let homeCheck = null;                                  // the bunch being checked at home, while on the scan screen
function go(name) {
  if (STARTS_WORK.includes(name)) {
    if (!sessionStart) startSession();                       // tapping Start scan after a session ended opens a new one
    else if (expired() && !(name === 'eat' && eatReturn)) return endSession('Your 5-minute session has ended. Tap Start scan to begin a new one.');
  }
  if (name === 'saved' && justSaved && expired()) {           // they finished what they were on; now the session ends
    justSaved = false;
    return endSession('Your scan is saved. Your 5-minute session has ended. Tap Start scan to begin a new one.');
  }
  if (STARTS_WORK.includes(name) && !sessionLogged) { sessionLogged = true; logEvent('session_started'); }
  if (name === 'register' && state.shopperId) name = screen === 'store' ? 'welcome' : 'store';
  if (name !== 'scan') homeCheck = null;
  screen = name;
  document.querySelectorAll('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== name; });
  if (name !== 'scan') stopCamera();
  if (name !== 'signscan') stopSignScan();
  if (name === 'welcome') { $('welcome-saved').hidden = !state.scans.length; $('session-note').textContent = sessionNote; $('session-note').hidden = !sessionNote; sessionNote = ''; }
  if (name === 'store') showStores();
  if (name === 'brand') showBrands();
  if (name === 'eat') showEat();
  if (name === 'learn') showLearn();
  if (name === 'scan') startScanScreen();
  if (name === 'survey') showSurvey();
  if (name === 'saved') showSaved();
  if (name === 'thanks') showThanks();
  if (name === 'coupons') showCouponStores();
  if (name === 'rewards') showRewards();
  if (name === 'signscan') startSignScan();
  if (name === 'welcome') { showStoreCard(); checkCouponStores(); loadPoints(); if (home) { home.refresh(); home.drawFeatured(); } }
  if (name === 'news' && home) home.showNews();
  if (name === 'ask' && askBox) askBox.open();
  window.scrollTo(0, 0);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]');
  if (b) go(b.dataset.go);
});
setInterval(() => {
  if (!expired()) return;
  if (screen === 'welcome' || screen === 'install' || screen === 'bye') sessionStart = null;
  else if (screen === 'register' || screen === 'store' || screen === 'brand' || (screen === 'eat' && !eatReturn)) endSession('Your 5-minute session has ended. Tap Start scan to begin a new one.');
  // on the scan, result, survey and saved screens the shopper finishes what they are on first
}, 5000);

// ---- register ----
$('reg-save').addEventListener('click', async () => {
  const first_name = $('reg-name').value.trim();
  const contact = $('reg-contact').value.trim();
  if (!first_name && !contact) { toast('Add your first name or a contact, or choose Skip.'); return; }
  const id = uuid();
  $('reg-save').disabled = true;
  const { error } = await db.from('shoppers').insert({ id, first_name: first_name || null, contact: contact || null, contact_ok: $('reg-ok').checked });
  $('reg-save').disabled = false;
  if (error) { toast('Could not register right now. Check your connection, or skip for now.'); return; }
  state.shopperId = id; save();
  go('store');
});

// ---- store ----
let stores = null;
async function showStores() {
  const list = $('store-list');
  if (!stores) {
    list.textContent = 'Loading stores…';
    const { data, error } = await db.from('stores').select('id,name,city,state,zip,brand_id').eq('active', true).order('name');
    stores = error ? [] : (data || []);
  }
  drawStores();
}
function drawStores() {
  const q = $('store-search').value.trim().toLowerCase();
  const list = $('store-list');
  list.textContent = '';
  $('store-search-wrap').hidden = stores.length < 5;
  const picked = state.store || {};
  stores.filter((s) => !q || [s.name, s.city, s.state, s.zip].join(' ').toLowerCase().includes(q)).forEach((s) => {
    const input = el('input', { type: 'radio', name: 'store', value: s.id, checked: picked.id === s.id });
    const where = [s.city, s.state].filter(Boolean).join(', ') + (s.zip ? ' ' + s.zip : '');
    list.append(el('label', { className: 'opt' }, [input, el('span', {}, [
      el('strong', { textContent: s.name, style: 'display:block' }), el('span', { className: 'small muted', textContent: where })])]));
  });
  const other = el('input', { type: 'radio', name: 'store', value: 'other', checked: !picked.id && !!picked.typed || !stores.length });
  list.append(el('label', { className: 'opt' }, [other, el('strong', { textContent: stores.length ? 'My store is not listed' : 'Type my store' })]));
  if (picked.typed && !$('store-typed').value) $('store-typed').value = picked.typed;
  syncTyped();
}
function syncTyped() {
  const v = (document.querySelector('input[name=store]:checked') || {}).value;
  $('store-typed-wrap').hidden = v !== 'other';
}
$('store-list').addEventListener('change', syncTyped);
$('store-search').addEventListener('input', drawStores);
$('store-next').addEventListener('click', async () => {
  const v = (document.querySelector('input[name=store]:checked') || {}).value;
  if (!v) { toast('Please pick your store.'); return; }
  if (v === 'other') {
    const typed = $('store-typed').value.trim();
    if (!typed) { toast('Please type the store name and city.'); return; }
    state.store = { id: null, name: typed, typed };
  } else {
    const s = stores.find((x) => x.id === v);
    state.store = { id: s.id, name: s.name, typed: null, brandId: s.brand_id || null };
  }
  save();
  eatReturn = false;
  // A store set up with its banana brand: use it and skip the brand question. Otherwise ask (backup).
  loadCobrand();
  const sb = await storeBrand();
  if (sb) { brand = sb; brandFromStore = true; logEvent('brand_from_store'); go('eat'); }
  else { brandFromStore = false; go('brand'); }
});

// ---- co-branding: a producer that licenses My Banana for its customers is named at its stores ----
let cobrand = null;
async function loadCobrand() {
  cobrand = null; $('cobrand').hidden = true;
  if (!state.store || !state.store.id) return;
  try {
    const { data } = await db.rpc('store_cobrand', { p_store: state.store.id });
    if (data) { cobrand = String(data).slice(0, 60); $('cobrand').textContent = 'My Banana · ' + cobrand; $('cobrand').hidden = false; }
  } catch (e) { /* no co-branding */ }
}

// ---- reference library (what the reader has learned) ----
let lib = null, libAt = 0;
async function loadLibrary() {
  if (lib && Date.now() - libAt < 10 * 60000) return;
  try {
    const { data, error } = await db.rpc('get_reference_library');
    if (error || !data) return;
    const samples = (data.samples || []).map((x) => ({
      stage: (STAGES.find((s) => s.num === Number(x.stage)) || {}).key,
      hue: +x.hue || 0, spot: +x.spot || 0, L: +x.L || 0, chroma: +x.chroma || 0, cct: +x.cct || 0, src: x.src || 'staff',
    })).filter((x) => x.stage);
    const settings = data.settings || {};
    lib = { samples, settings, eff: effectiveRefs(samples, settings), stats: data.stats || [], staff: samples.filter((x) => x.src === 'staff').length, shopper: samples.filter((x) => x.src !== 'staff').length };
    libAt = Date.now();
  } catch (e) { /* keep reading from the chart */ }
}
const learned = () => !!lib && knnReady(lib.samples, SCAN.knnMin);
const NO_LIB = { samples: [], settings: {}, eff: effectiveRefs([], {}) };
// Three checks vote: hue match (chart blended with staff pictures, or the learned library), color share, dark spots.
const matchNow = (r, profile) => classify(r, profile, lib || NO_LIB);
const profileOf = (source, w, h, still) => { try { return peelProfile(source, w, h, still); } catch (e) { return null; } };

// ---- brand selection (optional) and brand education ----
// Sponsorship only changes which tips are shown. It never touches the color reading or the plan match.
let brands = null;
const eduCache = {};
function logEvent(event, extra) {
  db.from('engagement_events').insert(Object.assign({
    session_id: sessionId, store_id: state.store ? state.store.id : null, brand_id: brand ? brand.id : null, event,
  }, extra || {})).then(() => {}, () => {});
}
async function loadBrands() {
  if (brands) return brands;
  const { data, error } = await db.from('brands').select('id,name,kind').eq('active', true).order('sort');
  brands = error ? null : (data || []);
  return brands || [];
}
async function storeBrand() {
  const id = state.store && state.store.brandId;
  if (!id) return null;
  const b = (await loadBrands()).find((x) => x.id === id);
  return b ? { id: b.id, name: b.name } : null;
}
async function showBrands() {
  const list = $('brand-list');
  if (!brands) { list.textContent = 'Loading brands…'; await loadBrands(); }
  if (!brands) brands = [];
  $('brand-search').value = '';
  drawBrands();
}
function drawBrands() {
  const q = $('brand-search').value.trim().toLowerCase();
  const list = $('brand-list'); list.textContent = '';
  const shown = brands.filter((b) => !q || b.name.toLowerCase().includes(q));
  shown.forEach((b) => {
    const input = el('input', { type: 'radio', name: 'brandpick', value: b.id, checked: !!brand && brand.id === b.id });
    list.append(el('label', { className: 'opt' }, [input, el('strong', { textContent: b.name })]));
  });
  if (!brands.length) list.append(el('p', { className: 'muted', textContent: 'The brand list is not available right now. You can skip this step.' }));
  else if (!shown.length) list.append(el('p', { className: 'muted', textContent: 'No brand matches. Try another name, or skip this step.' }));
  $('brand-next').disabled = !document.querySelector('input[name=brandpick]:checked');
}
$('brand-search').addEventListener('input', drawBrands);
$('brand-list').addEventListener('change', () => { $('brand-next').disabled = !document.querySelector('input[name=brandpick]:checked'); });
$('brand-next').addEventListener('click', () => {
  const v = (document.querySelector('input[name=brandpick]:checked') || {}).value;
  const b = (brands || []).find((x) => x.id === v);
  if (!b) return;
  brand = { id: b.id, name: b.name };
  logEvent('brand_selected');
  go('eat');
});
$('brand-skip').addEventListener('click', () => { brand = null; logEvent('brand_skipped'); go('eat'); });

// Approved content for the picked brand when it is sponsored and has some; otherwise neutral My Banana content.
async function loadEducation() {
  const key = brand ? brand.id : 'none';
  if (eduCache[key]) return eduCache[key];
  // The database only returns published content inside its dates, and a brand's own content only while
  // that brand has an active agreement. So any brand rows that come back are approved sponsored content.
  let q = db.from('brand_content').select('brand_id,campaign_id,kind,stages,eating_times,title,body,url,media_url,sponsored_disclosure,sort').eq('approval_status', 'published').order('sort');
  q = brand ? q.or('brand_id.is.null,brand_id.eq.' + brand.id) : q.is('brand_id', null);
  const { data, error } = await q;
  if (error) return null;
  const all = data || [];
  const own = brand ? all.filter((x) => x.brand_id === brand.id) : [];
  const chosen = own.length ? own : all.filter((x) => !x.brand_id);
  // The brand's thank-you message is kept apart: it only shows on the thank-you screen.
  const edu = { sponsored: own.length > 0, items: chosen.filter((x) => x.kind !== 'thank_you'), thanks: chosen.find((x) => x.kind === 'thank_you') || null };
  eduCache[key] = edu;
  return edu;
}
function eduHeader(titleEl, chipEl, noteEl, edu) {
  titleEl.textContent = edu && edu.sponsored ? brand.name + ' banana tips' : 'Banana tips from My Banana';
  chipEl.hidden = !(edu && edu.sponsored);
  const fallback = !!brand && !!edu && !edu.sponsored;
  noteEl.hidden = !fallback;
  if (fallback) noteEl.textContent = 'There is no brand content for ' + brand.name + ' yet, so these are My Banana\'s general tips.';
}
const fits = (x) => (!x.stages || !x.stages.length || !current || x.stages.includes(current.stage.num)) && (!x.eating_times || !x.eating_times.length || !eatTime || x.eating_times.includes(eatTime));
const eduItem = (x) => el('div', {}, [el('strong', { textContent: x.title }), x.body ? el('div', { className: 'small', textContent: x.body }) : '']);
async function drawEducation() {
  const body = $('res-edu-body'); body.textContent = 'Loading tips…';
  $('learn-more').hidden = true;
  const forScan = current;
  const edu = await loadEducation();
  if (current !== forScan || !current) return;
  eduHeader($('res-edu-title'), $('res-edu-chip'), $('res-edu-note'), edu);
  body.textContent = '';
  if (!edu || !edu.items.length) { body.append(el('p', { className: 'muted', textContent: 'Tips are not available right now.' })); return; }
  const usable = edu.items.filter(fits);
  const ripe = usable.find((x) => x.kind === 'ripeness' && x.stages && x.stages.includes(current.stage.num)) || usable.find((x) => x.kind === 'ripeness' && (!x.stages || !x.stages.length));
  const store = usable.find((x) => x.kind === 'storage') || usable.find((x) => x.kind === 'article' || x.kind === 'overview');
  [ripe, store].filter(Boolean).forEach((x) => body.append(eduItem(x)));
  if (!ripe && !store) body.append(eduItem(usable[0] || edu.items[0]));
  $('learn-more').hidden = false;
  const camp = [ripe, store].filter(Boolean).map((x) => x.campaign_id).find(Boolean) || null;
  logEvent('education_shown', { stage: current.stage.num, sponsored: edu.sponsored, campaign_id: camp });
}
$('learn-more').addEventListener('click', () => { go('learn'); });
const EDU_SECTIONS = [['overview', 'About'], ['article', 'Articles'], ['ripeness', 'Ripeness by stage'], ['storage', 'Storing your bananas'], ['recipe', 'Recipes'], ['video', 'Videos'], ['faq', 'Questions and answers'], ['image', 'Pictures'], ['waste', 'Waste less'], ['resource', 'More resources'], ['website', 'Brand website']];
const EDU_OPTIONAL = ['article', 'faq', 'image', 'resource'];   // shown only when they have content
async function showLearn() {
  const body = $('learn-body'); body.textContent = 'Loading…';
  const edu = await loadEducation();
  eduHeader($('learn-title'), $('learn-chip'), $('learn-note'), edu);
  body.textContent = '';
  if (!edu || !edu.items.length) { body.append(el('div', { className: 'card muted', textContent: 'Tips are not available right now. Please try again later.' })); return; }
  logEvent('learn_more_opened', { stage: current ? current.stage.num : null, sponsored: edu.sponsored });
  EDU_SECTIONS.forEach(([kind, heading]) => {
    const items = edu.items.filter((x) => x.kind === kind && (kind === 'ripeness' || fits(x)));
    if (!items.length && (EDU_OPTIONAL.includes(kind) || (kind === 'website' && !edu.sponsored))) return;
    const card = el('div', { className: 'card stack' }, [el('h2', { textContent: heading })]);
    if (!items.length) card.append(el('p', { className: 'small muted', textContent: 'Nothing here yet.' }));
    items.forEach((x) => {
      const block = eduItem(x);
      if (x.url && /^https:\/\//i.test(x.url)) {
        const a = el('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer', className: 'small', textContent: kind === 'video' ? 'Watch the video' : kind === 'website' ? 'Open the website' : 'Read more' });
        a.addEventListener('click', () => logEvent(kind === 'website' ? 'website_opened' : kind === 'recipe' ? 'recipe_opened' : 'cta_clicked', { sponsored: edu.sponsored, campaign_id: x.campaign_id || null }));
        block.append(el('div', {}, [a]));
      }
      if (kind === 'image' && x.media_url && /^https:\/\//i.test(x.media_url)) block.append(el('img', { src: x.media_url, alt: x.title, loading: 'lazy', style: 'max-width:100%;border-radius:6px' }));
      card.append(block);
    });
    body.append(card);
  });
}
$('learn-scan').addEventListener('click', () => go('scan'));

// ---- Ready When You Are: screen, rules and result ----
function showEat() {
  const list = $('eat-list'); list.textContent = '';
  EATING.options.forEach((o) => {
    const input = el('input', { type: 'radio', name: 'eat', value: o.key, checked: eatTime === o.key });
    list.append(el('label', { className: 'opt' }, [input, el('span', { className: 'two-line' }, [el('strong', { textContent: o.label }), el('span', { className: 'small muted', textContent: o.line })])]));
  });
  $('eat-next').disabled = !eatTime;
  $('eat-next').textContent = eatReturn ? 'Update My Result' : 'Continue to Scan';
}
$('eat-list').addEventListener('change', () => { $('eat-next').disabled = !document.querySelector('input[name=eat]:checked'); });
$('eat-back').addEventListener('click', () => { if (eatReturn && current) { eatReturn = false; go('result'); } else go(brandFromStore ? 'store' : 'brand'); });
$('eat-next').addEventListener('click', async () => {
  const v = (document.querySelector('input[name=eat]:checked') || {}).value;
  if (!v) return;
  eatTime = v;
  logEvent('eating_time_selected', { eating_time: v });
  if (eatReturn && current) {            // plan changed after a result: re-judge the same scan
    eatReturn = false;
    const m = planMatch(current.stage.num, eatTime);
    db.rpc('record_scan_plan', { p_scan_id: current.scanId, p_device_id: state.deviceId, p_eating_time: eatTime, p_match_category: m.category }).then(() => {}, () => {});
    drawPlan(); go('result');
    return;
  }
  go('scan');
});
// The rules layer: stage (1 to 4) + plan -> category and a short explanation. The color reader is not involved.
function planMatch(stageNum, plan) {
  const good = EATING.good[plan] || [];
  let category, why;
  if (good.includes(stageNum)) { category = 'good_match'; why = (plan === 'today' && stageNum === 4) ? EATING.explain.softer : EATING.explain.good_match[plan]; }
  else if (stageNum > Math.max(...good)) { category = 'ready_earlier'; why = EATING.explain.ready_earlier; }
  else { category = 'needs_more_time'; why = EATING.explain.needs_more_time; }
  return { category, label: EATING.categories[category], why: why + ' ' + EATING.explain.always };
}
function drawPlan() {
  if (!current || !eatTime) { $('res-plan').hidden = true; return; }
  const o = EATING.options.find((x) => x.key === eatTime), m = planMatch(current.stage.num, eatTime);
  $('res-plan').hidden = false;
  $('res-plan-text').textContent = o.plan;
  $('res-plan-chip').textContent = m.label;
  $('res-plan-chip').className = 'chip big ' + (m.category === 'good_match' ? 'ok' : 'brass');
  $('res-plan-why').textContent = m.why;
}

// ---- camera and scan ----
const video = $('video');
let stream = null, scanning = false, timer = null, tryAnyway = false, cameraFailLogged = false, weak = null, torchOn = false;

// ---- distance guide: keep the phone 12 to 24 inches from the bananas ----
let distTimer = null, distIn = null;
function distanceOf(source, w, h) {
  try { return estimateDistance(source, w, h, DISTANCE); } catch (e) { return { ok: false }; }
}
function showDistance(d) {
  const box = $('dist'); box.hidden = false;
  if (!d || !d.ok) { distIn = null; box.className = 'dist'; box.textContent = 'Point the camera at the bananas'; return; }
  distIn = distIn === null ? d.inches : distIn * 0.6 + d.inches * 0.4;      // steady the number
  const inches = Math.round(distIn);
  if (d.fills || distIn < DISTANCE.minIn) { box.className = 'dist move'; box.textContent = (d.fills ? 'Too close' : 'About ' + inches + ' in') + '. Move back.'; }
  else if (distIn > DISTANCE.maxIn) { box.className = 'dist move'; box.textContent = 'About ' + inches + ' in. Move closer.'; }
  else { box.className = 'dist good'; box.textContent = 'About ' + inches + ' in. Good distance.'; }
}
let lightHelp = false, lightTick = 0, dimCount = 0;
function checkLight() {
  if (scanning) return;
  let r = null;
  try { r = readSource(video, video.videoWidth, video.videoHeight, true); } catch (e) { return; }
  const dim = (r && r.ok) ? isDim(r, lib ? lib.settings : {}) : !!(r && r.light && r.light.klass === 'too dark');
  dimCount = dim ? Math.min(4, dimCount + 1) : Math.max(0, dimCount - 1);
  const helpFree = $('scan-help').hidden || lightHelp;            // never overwrite a failed-scan message
  if (dimCount >= 2 && helpFree) {
    lightHelp = true;
    scanHelp('The light is low, so colors can read greener than they are. ' + ($('torch').hidden ? 'Turn on a light or move to a brighter spot before you scan.' : (torchOn ? 'The phone light is on.' : 'Tap Turn on light before you scan.')));
  } else if (dimCount === 0 && lightHelp) { lightHelp = false; scanHelp(''); }
}
function startDistance() {
  clearInterval(distTimer); distIn = null; lightHelp = false; dimCount = 0;
  distTimer = setInterval(() => {
    if (!stream || !video.videoWidth) return;
    showDistance(distanceOf(video, video.videoWidth, video.videoHeight));
    if (++lightTick % 2 === 0) checkLight();
  }, DISTANCE.everyMs);
}

function stopCamera() {
  scanning = false; clearTimeout(timer); clearInterval(distTimer); distIn = null; $('dist').hidden = true;
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  video.srcObject = null; torchOn = false;
}
function scanHelp(text, offerPhoto) {
  $('scan-help').textContent = text || ''; $('scan-help').hidden = !text;
  if (offerPhoto) $('photo-instead').hidden = false;
  $('scan-extras').hidden = $('photo-instead').hidden && $('torch').hidden;
}

async function startScanScreen() {
  $('scan-back').dataset.go = homeCheck ? 'welcome' : 'eat';
  $('scan-step').hidden = !!homeCheck;
  if (!homeCheck && !state.store) { go('store'); return; }
  if (!homeCheck && !eatTime) { eatReturn = false; go('eat'); return; }
  $('scan-now').disabled = true;
  $('scan-meter').style.width = '0';
  $('cam-msg').textContent = 'Starting camera…';
  $('torch').hidden = true; $('photo-instead').hidden = true; scanHelp('');
  $('store-line').textContent = homeCheck ? 'At home: checking your bunch' + (homeCheck.store ? ' from ' + homeCheck.store : '') + '. No store sign needed.' : 'Store: ' + state.store.name;
  const info = await deviceInfo();
  $('phone-line').textContent = 'Phone detected: ' + [info.phone_model, info.os, info.browser].filter(Boolean).join(' · ');
  loadLibrary();
  if (weak === null) {
    const { data } = await db.from('weak_camera_phones').select('phone_model');
    weak = (data || []).map((x) => (x.phone_model || '').toLowerCase());
  }
  const flagged = weak.includes((info.phone_model || '').toLowerCase());
  $('cam-warning').hidden = !flagged || tryAnyway;
  if (flagged && !tryAnyway) { $('cam-msg').textContent = 'Camera is off until you choose Try anyway.'; scanHelp('', true); return; }
  startCamera();
}
$('try-anyway').addEventListener('click', () => { tryAnyway = true; $('cam-warning').hidden = true; startCamera(); });

async function startCamera() {
  stopCamera();
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NotSupported' });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    $('cam-msg').textContent = 'Camera ready. Tap Scan now.';
    $('scan-now').disabled = false;
    startDistance();
    try {
      const track = stream.getVideoTracks()[0];
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      $('torch').hidden = !caps.torch; $('torch').textContent = 'Turn on light';
      $('scan-extras').hidden = $('photo-instead').hidden && $('torch').hidden;
    } catch (e) { /* no torch */ }
  } catch (err) {
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    $('cam-msg').textContent = denied ? 'Camera permission is off.' : 'This phone could not start the live camera.';
    scanHelp(denied ? 'Allow the camera for this page and reload, or take a photo instead.' : 'You can still scan: take a photo instead.', true);
    if (!cameraFailLogged) {
      cameraFailLogged = true;
      logAttempt({ result: 'failed', failure_reason: 'camera_' + ((err && err.name) || 'error') }).catch(() => {});
    }
  }
}
$('torch').addEventListener('click', async () => {
  try {
    torchOn = !torchOn;
    await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: torchOn }] });
    $('torch').textContent = torchOn ? 'Turn off light' : 'Turn on light';
  } catch (e) { $('torch').hidden = true; }
});

function toJpeg(source, w, h) {
  const sc = Math.min(1, SCAN.photoMaxSide / Math.max(w, h));
  const cv = el('canvas', { width: Math.max(1, Math.round(w * sc)), height: Math.max(1, Math.round(h * sc)) });
  cv.getContext('2d').drawImage(source, 0, 0, cv.width, cv.height);
  return new Promise((res) => cv.toBlob((b) => res(b), 'image/jpeg', 0.8));
}
const grabPhoto = () => toJpeg(video, video.videoWidth, video.videoHeight);

async function logAttempt(fields) {
  await ensureDevice();
  const id = uuid();
  const { error } = await db.from('scan_attempts').insert({
    id, device_id: state.deviceId, shopper_id: state.shopperId,
    store_id: state.store ? state.store.id : null, store_name_typed: state.store ? state.store.typed : null,
    try_anyway: tryAnyway, session_id: sessionId, eating_time: eatTime, brand_id: brand ? brand.id : null, ...phoneClock(), ...fields,
  });
  if (error) throw error;
  return id;
}

// One whole-picture reading. More forgiving than the live box: it finds the fruit anywhere in the frame.
function readStill(source, w, h) {
  try {
    const r = readSource(source, w, h, true, true);
    if (r && r.ok) return { sm: r, m: matchNow(r, profileOf(source, w, h, true)), light: r.light };
    return { light: r && r.light };
  } catch (e) { return {}; }
}

// The leading stage across all readings so far. A 50/50 scan leans to the leader instead of failing.
function leader(readings) {
  const counts = {};
  readings.forEach((x) => { counts[x.m.key] = (counts[x.m.key] || 0) + 1; });
  const ranked = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  const top = ranked[0], share = counts[top] / readings.length;
  const same = readings.filter((x) => x.m.key === top), last = same[same.length - 1];
  const second = ranked[1] || (last.m.second !== top ? last.m.second : null);
  return { share, pick: { sm: last.sm, m: Object.assign({}, last.m, {
    conf: same.reduce((t, x) => t + x.m.conf, 0) / same.length, second, between: share < 0.7 || !!last.m.between }) } };
}

const lightTip = (light) => {
  const k = light && light.klass;
  if (k === 'too dark') return 'It is too dark here. Move toward more light' + ($('torch').hidden ? '' : ' or turn on the light') + ', then try again.';
  if (k === 'glare') return 'There is too much glare. Tilt the phone a little, then try again.';
  if (distIn !== null && distIn < DISTANCE.minIn) return 'You are too close. Move back to 12 to 24 inches, then try again.';
  return 'Move closer, to 12 to 24 inches, so the bananas fill the box, then try again.';
};

$('scan-now').addEventListener('click', runScan);
async function runScan() {
  if (scanning || !stream || !video.videoWidth) return;
  scanning = true;
  $('scan-now').disabled = true; scanHelp(''); lightHelp = false;
  const t0 = performance.now();
  const readings = [], photos = [];
  let sm = null, hold = 0, lastPhoto = 0, pick = null, how = null, lastLight = null;

  await new Promise((resolve) => {
    const tick = () => {
      if (!scanning) return resolve();
      const now = performance.now(), gone = now - t0;
      $('scan-meter').style.width = Math.min(100, Math.round((gone / SCAN.maxMs) * 100)) + '%';
      let r = null;
      try { r = readSource(video, video.videoWidth, video.videoHeight, true); } catch (e) { /* skip this frame */ }
      if (r && r.light) lastLight = r.light;
      if (r && r.ok) {
        sm = sm ? Object.assign({}, r, { hue: sm.hue * 0.45 + r.hue * 0.55, spot: sm.spot * 0.45 + r.spot * 0.55 }) : r;
        const m = matchNow(sm, profileOf(video, video.videoWidth, video.videoHeight, false));
        readings.push({ m, sm });
        hold = m.conf >= SCAN.lockConfidence ? hold + 1 : 0;
        $('cam-msg').textContent = m.dim ? 'Low light. Reading color… a light will help' : 'Reading color… hold steady';
        if (photos.length < SCAN.photos && now - lastPhoto > 500) { photos.push(grabPhoto()); lastPhoto = now; }
        if (hold >= SCAN.lockFrames) { pick = { m: Object.assign({}, m), sm }; how = 'locked'; return resolve(); }
        if (readings.length >= SCAN.quickReadings) {
          const lead = leader(readings);
          if (lead.share >= SCAN.quickShare) { pick = lead.pick; how = 'quick'; return resolve(); }
        }
      } else {
        hold = 0;
        const k = r && r.light && r.light.klass;
        $('cam-msg').textContent = k === 'too dark' ? 'Too dark. Move toward more light.' : k === 'glare' ? 'Too much glare. Tilt the phone a little.' : 'Looking for bananas… fit them inside the box';
      }
      if (gone >= SCAN.maxMs || (gone >= SCAN.giveUpMs && !readings.length)) return resolve();
      timer = setTimeout(tick, SCAN.readEveryMs);
    };
    tick();
  });
  if (!scanning) return;           // left the screen
  scanning = false;
  $('scan-meter').style.width = '100%';

  // Never just time out: lean to the leading stage, then try one whole-picture reading.
  if (!pick && readings.length >= SCAN.minReadings) { pick = leader(readings).pick; how = 'leaned'; }
  if (!pick) {
    const still = readStill(video, video.videoWidth, video.videoHeight);
    if (still.light) lastLight = still.light;
    if (still.sm) { pick = { sm: still.sm, m: still.m }; how = 'still'; if (!photos.length) photos.push(grabPhoto()); }
  }
  if (!pick) return failScan(readings.length ? 'unclear_reading' : 'no_banana_found', lastLight);
  finishScan(pick, photos, readings, how);
}

async function failScan(reason, light) {
  const klass = light && light.klass ? ':' + light.klass : '';
  try { await logAttempt({ result: 'failed', failure_reason: reason + klass }); } catch (e) { /* offline */ }
  $('cam-msg').textContent = 'We could not read a clear color.';
  scanHelp(lightTip(light) + ' Or take a photo instead.', true);
  $('scan-now').disabled = !stream;
}

async function finishScan(pick, photos, readings, how, photoDistance) {
  if (homeCheck) { const b = homeCheck; $('cam-msg').textContent = 'Saving your home check…'; return home.finishCheckin(b, pick, readings, how); }
  const dist = photoDistance !== undefined ? photoDistance : distIn;
  try {
    $('cam-msg').textContent = 'Saving your scan…';
    const stage = STAGES.find((s) => s.key === pick.m.key);
    const second = STAGES.find((s) => s.key === pick.m.second && s.key !== pick.m.key) || null;
    const hues = readings.length ? readings.map((x) => x.sm.hue) : [pick.sm.hue];
    const light = pick.sm.light || {};
    const usedLearned = !!pick.m.knn;
    const attemptId = await logAttempt({ result: 'success' });
    const scanId = uuid();
    const { error } = await db.from('scans').insert({
      id: scanId, attempt_id: attemptId, device_id: state.deviceId, shopper_id: state.shopperId,
      store_id: state.store.id, store_name_typed: state.store.typed,
      brand_id: brand ? brand.id : null,
      eating_time: eatTime, match_category: planMatch(stage.num, eatTime).category,
      stage: stage.num, reader_version: usedLearned ? READER_VERSION.learned : READER_VERSION.chart, ...phoneClock(),
      color_values: {
        hue: r1(pick.sm.hue), chroma: r1(pick.sm.chroma), L: r1(pick.sm.L), spot: r1(pick.sm.spot),
        peel_share: r1(pick.sm.peelShare), hex: pick.sm.hex || null,
        confidence: Math.round(pick.m.conf * 100) / 100, second: pick.m.second || null, between: !!pick.m.between,
        decided: how, locked: how === 'locked', method: usedLearned ? 'vote+learned' : 'vote+chart',
        checks: pick.m.methods || null, checks_agree: pick.m.agree || null, checks_run: pick.m.voters || null,
        shares: pick.m.shares || null, low_light: !!pick.m.dim, spot_adjusted: pick.m.spotAdj === undefined ? null : pick.m.spotAdj,
        votes: usedLearned ? pick.m.votes : null, neighbours: usedLearned ? pick.m.k : null,
        library_staff: lib ? lib.staff : 0, library_shopper: lib ? lib.shopper : 0,
        distance_in: dist === null || dist === undefined ? null : Math.round(dist),
        distance_ok: dist === null || dist === undefined ? null : dist >= DISTANCE.minIn && dist <= DISTANCE.maxIn,
        readings: readings.length, hue_min: r1(Math.min(...hues)), hue_max: r1(Math.max(...hues)),
        light: { cct: r1(light.cct), klass: light.klass || null, conf: r1(light.conf) },
      },
    });
    if (error) throw error;
    uploadPhotos(scanId, photos);        // runs in the background
    logEvent('scan_completed', { stage: stage.num, eating_time: eatTime, match_category: planMatch(stage.num, eatTime).category });
    current = { scanId, stage, second, between: !!pick.m.between && !!second, store: state.store.name,
      learned: usedLearned, votes: pick.m.votes, neighbours: pick.m.k, agree: pick.m.agree, voters: pick.m.voters, dim: !!pick.m.dim };
    showResult();
  } catch (e) {
    $('cam-msg').textContent = 'Could not save this scan. Check your connection and try again.';
    toast('Could not save this scan. Check your connection and try again.');
    $('scan-now').disabled = !stream;
  }
}

// Photo fallback: for phones whose live camera freezes, and for bad light.
$('photo-instead').addEventListener('click', () => $('photo-file').click());
$('photo-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  $('cam-msg').textContent = 'Reading your photo…'; scanHelp('');
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const still = readStill(img, w, h);
    const pd = distanceOf(img, w, h);
    const photo = toJpeg(img, w, h);
    URL.revokeObjectURL(url);
    if (!still.sm) return failScan('photo_no_banana_found', still.light);
    finishScan({ sm: still.sm, m: still.m }, [photo], [], 'photo', pd.ok ? pd.inches : null);
  } catch (err) { failScan('photo_unreadable', null); }
});

async function uploadPhotos(scanId, photos) {
  for (let i = 0; i < photos.length; i++) {
    try {
      const blob = await photos[i];
      if (!blob) continue;
      const path = scanId + '/' + (i + 1) + '.jpg';
      const up = await db.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (up.error) continue;
      await db.from('scan_photos').insert({ scan_id: scanId, storage_path: path });
    } catch (e) { /* a missed photo never blocks the shopper */ }
  }
}

// ---- result ----
function showResult() {
  const s = current.stage;
  $('res-swatch').style.background = s.fill;
  $('res-num').textContent = 'Stage ' + s.num;
  $('res-name').textContent = s.name;
  $('res-desc').textContent = s.desc;
  $('res-store').textContent = current.store;
  const ladder = $('res-ladder'); ladder.textContent = '';
  STAGES.forEach((x) => {
    ladder.append(el('div', { className: x.num === s.num ? 'on' : '' }, [
      el('i', { style: 'background:' + x.fill }), el('span', { textContent: x.num === s.num ? 'Your scan' : 'Stage ' + x.num })]));
  });
  drawPlan();
  drawEducation();
  drawOffer();
  if (home) home.drawMinute($('res-minute'), 'result', s.num);
  // more about this color
  $('res-between').hidden = !current.between;
  if (current.between) $('res-between').textContent = 'Your bananas are between Stage ' + Math.min(s.num, current.second.num) + ' and Stage ' + Math.max(s.num, current.second.num) + '. They lean toward Stage ' + s.num + ': ' + s.name + '.';
  $('res-uses').textContent = (s.uses || []).join(' · ');
  $('res-match').textContent = current.learned
    ? current.votes + ' of the ' + current.neighbours + ' closest reference pictures are ' + s.name + ' (from ' + (lib.staff + lib.shopper) + ' pictures in the library).'
    : (lib && lib.staff ? 'Matched against the color chart and ' + lib.staff + ' staff picture' + (lib.staff === 1 ? '' : 's') + '.' : 'Matched against the color chart.');
  if (current.voters > 1) $('res-match').textContent += ' ' + current.agree + ' of ' + current.voters + ' color checks agree.';
  if (current.dim) $('res-match').textContent += ' The light was low, so this reading is less certain.';
  const st = lib && (lib.stats || []).find((x) => Number(x.stage) === s.num);
  $('res-agree').hidden = !(st && st.checked >= 5);
  if (st && st.checked >= 5) $('res-agree').textContent = st.agreed + ' of ' + st.checked + ' shoppers who got ' + s.name + ' said it matched what they saw.';
  const sel = $('match-stage'); sel.textContent = '';
  STAGES.filter((x) => x.num !== s.num).forEach((x) => sel.append(el('option', { value: x.num, textContent: 'Stage ' + x.num + ': ' + x.name, selected: !!current.second && current.second.num === x.num })));
  document.querySelectorAll('input[name=match]').forEach((i) => { i.checked = false; });
  $('match-stage-wrap').hidden = true;
  resetQuality();
  checkRatings(current);
  go('result');
}
// ---- store offer: one sale or markdown from the shopper's store, matched to the stage scanned ----
// The store writes it; it never changes the color reading or the plan match.
async function drawOffer() {
  const box = $('res-offer'); box.hidden = true;
  const forScan = current;
  if (!state.store || !state.store.id) return;
  const { data, error } = await db.from('store_offers').select('id,title,details,price_text,stages,created_at').eq('store_id', state.store.id).order('created_at', { ascending: false });
  if (error || !data || current !== forScan || !current) return;
  const n = current.stage.num;
  const o = data.find((x) => x.stages && x.stages.includes(n)) || data.find((x) => !x.stages || !x.stages.length);
  if (!o) return;
  $('offer-title').textContent = o.title;
  $('offer-price').textContent = o.price_text || ''; $('offer-price').hidden = !o.price_text;
  $('offer-details').textContent = o.details || ''; $('offer-details').hidden = !o.details;
  box.hidden = false;
  if (!current.offerLogged) { current.offerLogged = true; logEvent('offer_shown', { offer_id: o.id, stage: n }); }
}

// ---- the result questions: fit, how they look, taking home ----
// "How do they look?" is the shopper's opinion, one report per scan. "Looks great" counts as feedback too.
function resetQuality() {
  document.querySelectorAll('input[name=qi], input[name=fit], input[name=home], input[name=r_banana], input[name=r_display]').forEach((i) => { i.checked = false; });
  paintStars();
  $('q-note').value = '';
}
// ---- star ratings: the bananas and the store's banana display (optional, only where the store has ratings on) ----
function paintStars() {
  ['r_banana', 'r_display'].forEach((name) => {
    const v = Number(picked(name) || 0);
    document.querySelectorAll('input[name=' + name + ']').forEach((i) => i.parentElement.classList.toggle('on', Number(i.value) <= v));
  });
}
document.querySelectorAll('input[name=r_banana], input[name=r_display]').forEach((i) => i.addEventListener('change', paintStars));
async function checkRatings(forScan) {
  $('rate-card').hidden = true;
  const sid = state.store && state.store.id;
  if (!sid) return;
  try { const { data } = await db.rpc('ratings_open', { p_store: sid }); if (data === true && current === forScan) $('rate-card').hidden = false; } catch (e) { /* stays hidden */ }
}
const starText = (v) => v == null ? '–' : '★ ' + Number(v).toFixed(1);
// "Looks great" and a problem don't go together: picking one clears the other.
document.querySelectorAll('input[name=qi]').forEach((i) => i.addEventListener('change', () => {
  if (!i.checked) return;
  if (i.value === 'looks_great') document.querySelectorAll('input[name=qi]').forEach((x) => { if (x !== i) x.checked = false; });
  else { const g = document.querySelector('input[name=qi][value=looks_great]'); if (g) g.checked = false; }
}));
const picked = (name) => (document.querySelector('input[name=' + name + ']:checked') || {}).value || null;
async function sendAnswers() {
  if (!current) return true;
  const fit = picked('fit'), home = picked('home');
  const jobs = [];
  if ((fit || home) && !current.answersSent) {
    jobs.push(db.rpc('record_scan_answers', { p_scan_id: current.scanId, p_device_id: state.deviceId, p_fit: fit, p_take_home: home })
      .then((r) => { if (!r.error) { current.answersSent = true; logEvent('result_answers'); } return !r.error; }));
  }
  const rb = Number(picked('r_banana') || 0), rd = Number(picked('r_display') || 0);
  if ((rb || rd) && !current.ratingsSent && !$('rate-card').hidden) {
    jobs.push(db.rpc('record_scan_ratings', { p_scan_id: current.scanId, p_device_id: state.deviceId, p_banana: rb || null, p_display: rd || null })
      .then((r) => { if (!r.error) { current.ratingsSent = true; logEvent('ratings'); } return !r.error; }));
  }
  const issues = [...document.querySelectorAll('input[name=qi]:checked')].map((i) => i.value);
  if (issues.length && !current.qualitySent) {
    const note = $('q-note').value.trim().slice(0, 300) || null;
    jobs.push(db.from('quality_reports').insert({
      scan_id: current.scanId, device_id: state.deviceId, session_id: sessionId,
      store_id: state.store ? state.store.id || null : null, store_name_typed: state.store ? state.store.typed || null : null,
      brand_id: brand ? brand.id : null, stage: current.stage.num, issues, note, ...phoneClock(),
    }).then((r) => { const ok = !r.error || /duplicate|unique/i.test(r.error.message || ''); if (ok) current.qualitySent = true; return ok; }));
  }
  const res = await Promise.all(jobs);
  return res.every(Boolean);
}
document.querySelectorAll('input[name=match]').forEach((i) => i.addEventListener('change', () => {
  $('match-stage-wrap').hidden = (document.querySelector('input[name=match]:checked') || {}).value !== 'no';
}));

async function sendFeedback(saved) {
  const v = (document.querySelector('input[name=match]:checked') || {}).value;
  const match = v === 'yes' ? true : v === 'no' ? false : null;
  const { error } = await db.rpc('record_scan_feedback', {
    p_scan_id: current.scanId, p_device_id: state.deviceId, p_saved: saved, p_match: match,
    p_shopper_stage: match === false ? Number($('match-stage').value) : null,
  });
  return !error;
}
$('save-scan').addEventListener('click', async () => {
  if (!current) return;
  if (!picked('fit')) { toast('Please answer: Did you find bananas that fit?'); $('fit-q').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (!picked('home')) { toast('Please answer: Are you taking these home?'); $('home-q').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  $('save-scan').disabled = true;
  const ok = (await sendFeedback(true)) && (await sendAnswers());
  $('save-scan').disabled = false;
  if (!ok) { toast('Could not save. Check your connection and try again.'); return; }
  current.takeHome = picked('home');
  state.scans.unshift({ id: current.scanId, stage: current.stage.num, store: current.store, at: Date.now(), survey: false });
  state.scans = state.scans.slice(0, 50); save();
  justSaved = true;
  pointsToast();
  go(sessionSurveyDone ? 'thanks' : 'survey');    // one survey per session, then the thank-you
});
$('change-plan').addEventListener('click', () => { eatReturn = true; go('eat'); });
$('scan-again').addEventListener('click', async () => {
  if (current && document.querySelector('input[name=match]:checked')) await sendFeedback(false);
  if (current) await sendAnswers();      // keep whatever the shopper already answered
  go('scan');
});

// ---- survey ----
// One survey per session. When Consumer Insights & Rewards is switched on and a sponsor campaign fits this
// store (and brand), the shopper is invited to the sponsor's survey instead; it may include the pilot questions.
// The sponsor never changes the ripeness result, and any reward never depends on the answers given.
let questions = [];        // pilot questions on screen
let sponsor = null;        // the sponsor offer from insights_offer, or null
let sponsorQs = [];        // sponsor questions on screen
const money = (n) => { const v = Number(n); return isFinite(v) && v > 0 ? '$' + v.toFixed(2) : ''; };
const longDay = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString([], { dateStyle: 'long' }) : '');

function surveyFoot(show) { $('survey-send').hidden = !show; $('survey-skip').hidden = !show; }
async function loadPilotQuestions() {
  const { data, error } = await db.from('survey_questions')
    .select('id,position,question_text,answer_type,choices,required,version').eq('active', true).order('position');
  return error ? [] : (data || []);
}
function drawQuestions(form, list, prefix, startAt) {
  list.forEach((q, i) => {
    const title = (startAt + i + 1) + '. ' + q.question_text + (q.required ? '' : ' (optional)');
    const name = prefix + q.id;
    let choices = Array.isArray(q.choices) ? q.choices.map(String) : [];
    if (q.answer_type === 'yes_no') choices = ['Yes', 'No'];
    if (q.answer_type === 'rating') choices = ['1', '2', '3', '4', '5'];
    if (q.answer_type === 'text') {
      form.append(el('div', { className: 'card field' }, [
        el('label', { htmlFor: name, textContent: title, style: 'font-weight:600' }),
        el('textarea', { id: name, name, rows: 3, maxLength: 1000 })]));
      return;
    }
    const type = q.answer_type === 'pick_many' ? 'checkbox' : 'radio';
    const opts = el('div', { className: 'opts' + (choices.length <= 5 && choices.every((c) => c.length < 12) ? ' two' : '') });
    choices.forEach((c) => opts.append(el('label', { className: 'opt' }, [el('input', { type, name, value: c }), el('span', { textContent: c })])));
    form.append(el('fieldset', { className: 'card' }, [el('legend', { textContent: title }), opts]));
  });
}
function readAnswer(q, name) {
  if (q.answer_type === 'text') return (($(name) || {}).value || '').trim() || null;
  if (q.answer_type === 'pick_many') {
    const v = [...document.querySelectorAll('input[name="' + name + '"]:checked')].map((i) => i.value);
    return v.length ? v : null;
  }
  return (document.querySelector('input[name="' + name + '"]:checked') || {}).value || null;
}
function rewardLines(r) {
  if (!r) return [];
  const lines = [el('strong', { textContent: 'Your reward: ' + (r.offer_text || (money(r.value) + ' off')) })];
  if (r.eligible_products) lines.push(el('div', { className: 'small', textContent: 'Good on: ' + r.eligible_products }));
  lines.push(el('div', { className: 'small', textContent: 'One code per phone, used once at checkout' + (r.stores ? ' at ' + r.stores.join(', ') : ' at participating stores') + '. Good for ' + r.valid_days + ' days.' }));
  if (r.terms) lines.push(el('div', { className: 'small muted', textContent: r.terms }));
  return lines;
}

async function showSurvey() {
  const form = $('survey-form');
  form.textContent = 'Loading…';
  surveyFoot(false);
  sponsor = null; sponsorQs = []; questions = [];
  try {
    const { data } = await db.rpc('insights_offer', { p_device: state.deviceId, p_session: sessionId, p_store: state.store || '', p_brand: brand ? brand.id : null });
    if (data && Array.isArray(data.questions) && data.questions.length) sponsor = data;
  } catch (e) { /* no sponsor survey; the pilot survey runs as usual */ }
  if (sponsor) return showInvite();
  return showPilotSurvey();
}
async function showPilotSurvey() {
  const form = $('survey-form');
  sponsor = null; sponsorQs = [];
  questions = await loadPilotQuestions();
  if (!questions.length) { go('thanks'); return; }
  $('survey-title').textContent = 'Scan saved. ' + (questions.length === 1 ? 'One quick question' : questions.length + ' quick questions');
  form.textContent = '';
  drawQuestions(form, questions, 'q_', 0);
  surveyFoot(true);
}
function showInvite() {
  const form = $('survey-form');
  form.textContent = '';
  $('survey-title').textContent = 'Scan saved. A short survey from ' + sponsor.sponsor_name;
  const take = el('button', { className: 'btn primary', textContent: sponsor.reward ? 'Take the survey and get my reward' : 'Take the survey' });
  const no = el('button', { className: 'btn', textContent: 'No thanks' });
  take.addEventListener('click', startSponsorSurvey);
  no.addEventListener('click', () => {
    db.rpc('insights_decline', { p_invite: sponsor.invite_id, p_device: state.deviceId }).then(() => {}, () => {});
    showPilotSurvey();
  });
  form.append(el('div', { className: 'card stack' }, [
    el('span', { className: 'chip brass', textContent: 'Sponsored by ' + sponsor.sponsor_name }),
    sponsor.intro ? el('p', { textContent: sponsor.intro }) : '',
    el('p', { className: 'small', textContent: sponsor.questions.length + (sponsor.questions.length === 1 ? ' question' : ' questions') + (sponsor.include_pilot_questions ? ', plus our usual quick questions.' : '.') }),
  ].concat(rewardLines(sponsor.reward)).concat([
    el('p', { className: 'small muted', textContent: 'Taking part is your choice. Honest answers are welcome: the reward does not depend on what you say. Your ripeness result is not affected. ' + sponsor.sponsor_name + ' sees combined answers only, never your name or contact.' }),
    take, no,
  ])));
}
async function startSponsorSurvey() {
  const form = $('survey-form');
  form.textContent = 'Loading…';
  sponsorQs = sponsor.questions;
  questions = sponsor.include_pilot_questions ? await loadPilotQuestions() : [];
  form.textContent = '';
  form.append(el('span', { className: 'chip brass', textContent: 'Sponsored by ' + sponsor.sponsor_name }));
  drawQuestions(form, sponsorQs, 's_', 0);
  drawQuestions(form, questions, 'q_', sponsorQs.length);
  surveyFoot(true);
}

$('survey-send').addEventListener('click', async () => {
  const scanId = current ? current.scanId : null;
  const rows = [];
  const sAnswers = {};
  for (const q of sponsorQs) {
    const answer = readAnswer(q, 's_' + q.id);
    if (answer === null && q.required) { toast('Please answer: ' + q.question_text); return; }
    if (answer !== null) sAnswers[q.id] = answer;
  }
  for (const q of questions) {
    const answer = readAnswer(q, 'q_' + q.id);
    if (answer === null && q.required) { toast('Please answer: ' + q.question_text); return; }
    if (answer !== null) rows.push({
      question_id: q.id, question_version: q.version, question_text_asked: q.question_text,
      scan_id: scanId, device_id: state.deviceId, shopper_id: state.shopperId, answer, ...phoneClock(),
    });
  }
  $('survey-send').disabled = true;
  let result = null;
  if (sponsor && sponsorQs.length) {
    const { data, error } = await db.rpc('insights_submit', { p_invite: sponsor.invite_id, p_device: state.deviceId, p_scan: scanId, p_answers: sAnswers });
    if (error) { $('survey-send').disabled = false; toast('Could not send your answers. Check your connection and try again.'); return; }
    result = data || {};
    if (result.status === 'incomplete') { $('survey-send').disabled = false; toast('Please answer: ' + (result.question || 'every required question')); return; }
  }
  if (rows.length) {
    const { error } = await db.from('survey_answers').insert(rows);
    if (error && !result) { $('survey-send').disabled = false; toast('Could not send your answers. Check your connection and try again.'); return; }
  }
  $('survey-send').disabled = false;
  if (rows.length || result) {
    const mine = state.scans.find((s) => s.id === scanId);
    if (mine) { mine.survey = true; save(); }
    sessionSurveyDone = true;
    pointsToast();
  }
  if (result && result.status === 'coupon') {
    state.coupons = [{ code: result.code, offer_text: result.offer_text, value: result.value, expires_on: result.expires_on, sponsor_name: result.sponsor_name, terms: result.terms, status: 'issued' }]
      .concat((state.coupons || []).filter((c) => c.code !== result.code)).slice(0, 20);
    save();
    showCoupon(result);
    return;
  }
  if (result && (result.status === 'already' || result.status === 'closed' || result.status === 'expired')) {
    toast(result.status === 'already' ? 'Thank you. This phone already took part in this survey.' : 'Thank you. This survey has just closed, so no reward could be issued.');
  }
  go('thanks');
});

// ---- coupon ----
function couponCard(c, big) {
  const kids = [
    el('span', { className: 'chip brass', textContent: 'Sponsored by ' + (c.sponsor_name || 'My Banana partner') }),
    el('strong', { textContent: c.offer_text || (money(c.value) + ' off') }),
    el('div', { className: big ? 'code big' : 'code', textContent: c.code }),
  ];
  if (big && c.eligible_products) kids.push(el('div', { className: 'small', textContent: 'Good on: ' + c.eligible_products }));
  if (big) kids.push(el('div', { className: 'small', textContent: 'Show this code at checkout' + (c.stores ? ' at ' + c.stores.join(', ') : ' at a participating store') + '. It can be used one time.' }));
  kids.push(el('div', { className: 'small muted', textContent: c.status === 'redeemed' ? 'Used' : c.status === 'voided' ? 'No longer valid' : 'Good through ' + longDay(c.expires_on) }));
  if (big && c.terms) kids.push(el('div', { className: 'small muted', textContent: c.terms }));
  return el('div', { className: 'stack' }, kids);
}
function showCoupon(c) {
  const card = $('coupon-card'); card.textContent = '';
  card.append(couponCard(c, true));
  go('coupon');
}
async function drawCoupons() {
  const wrap = $('coupons-wrap'), list = $('coupon-list');
  const mine = state.coupons || [];
  wrap.hidden = !mine.length;
  if (!mine.length) return;
  const draw = () => { list.textContent = ''; (state.coupons || []).forEach((c) => list.append(el('div', { className: 'list-item' }, [couponCard(c, false)]))); };
  draw();
  try {
    const { data } = await db.rpc('insights_my_coupons', { p_device: state.deviceId });
    if (Array.isArray(data)) {
      (state.coupons || []).forEach((c) => { const live = data.find((d) => d.code === c.code); if (live) { c.status = live.status; c.expires_on = live.expires_on; } });
      save(); draw();
    }
  } catch (e) { /* show what the phone has */ }
}

// ---- thank you: the brand's message (when it has one) and a tip for the stage scanned ----
async function showThanks() {
  $('thanks-brand').hidden = true; $('thanks-tip').hidden = true;
  if (home) home.offerFollow(current);
  const forScan = current;
  const edu = await loadEducation();
  if (current !== forScan || !edu) return;
  const own = edu.sponsored ? edu.thanks : null;
  if (own) {
    $('thanks-brand-label').textContent = 'A note from ' + brand.name;
    $('thanks-brand-chip').hidden = false;
    $('thanks-brand-text').textContent = [own.title, own.body].filter(Boolean).join(' ');
    $('thanks-brand').hidden = false;
  }
  const usable = edu.items.filter(fits);
  const tip = (current && usable.find((x) => (x.kind === 'storage' || x.kind === 'ripeness') && x.stages && x.stages.includes(current.stage.num)))
    || usable.find((x) => x.kind === 'storage') || usable.find((x) => x.kind === 'ripeness');
  if (tip) { const b = $('thanks-tip-body'); b.textContent = ''; b.append(eduItem(tip)); $('thanks-tip').hidden = false; }
  logEvent('thanks_shown', { sponsored: !!own });
}
$('thanks-again').addEventListener('click', () => go('scan'));

// ---- saved scans ----
function showSaved() {
  $('saved-thanks').hidden = !justSaved; justSaved = false;
  if (home) home.refresh().then(() => home.drawTimeline());
  drawCoupons();
  const list = $('saved-list'); list.textContent = '';
  if (!state.scans.length) { list.append(el('p', { className: 'muted', textContent: 'No saved scans yet.' })); return; }
  state.scans.forEach((s) => {
    const st = STAGES.find((x) => x.num === s.stage) || STAGES[0];
    list.append(el('div', { className: 'list-item' }, [
      el('i', { style: 'background:' + st.fill }),
      el('div', { style: 'flex:1' }, [
        el('div', { textContent: 'Stage ' + st.num + ': ' + st.name, style: 'font-weight:600' }),
        el('div', { className: 'small muted', textContent: new Date(s.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + (s.store ? ' · ' + s.store : '') })]),
      el('span', { className: 'chip' + (s.survey ? ' ok' : ''), textContent: s.survey ? 'Survey done' : 'No survey' })]));
  });
}

// ---- banana coupons: stores release them, shoppers claim one and use it at the register ----
const cMoney = (v) => '$' + Number(v || 0).toFixed(2);
const cWhen = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
async function checkCouponStores() {
  try {
    const [a, b] = await Promise.all([db.rpc('coupon_stores'), db.rpc('coupon_mine', { p_device: state.deviceId })]);
    const open = (a.data || []).filter((x) => x.left > 0);
    const today = (b.data || []).find((c) => c.status === 'claimed');
    $('welcome-coupons').hidden = !open.length && !today;
    $('welcome-my-coupon').hidden = !today;
    $('welcome-coupons-title').textContent = today ? 'Your banana coupon' : 'Banana coupons near you';
    $('welcome-coupons-go').textContent = today ? 'All my coupons' : 'See coupons';
    if (today) {
      $('welcome-coupons-line').textContent = 'Your ' + today.store_name + ' coupon is ready today: ' + couponTerms(today) + '.';
      $('welcome-my-coupon').onclick = () => showMyCoupon(today);
    } else if (open.length) $('welcome-coupons-line').textContent = open.length === 1
      ? open[0].name + ': ' + cMoney(open[0].amount) + ' off bananas with a ' + cMoney(open[0].min_purchase) + ' purchase.'
      : open.length + ' stores have banana coupons right now.';
  } catch (e) { $('welcome-coupons').hidden = true; }
}
function couponTerms(c) {
  return cMoney(c.amount) + ' off bananas with a ' + cMoney(c.min_purchase) + ' purchase';
}
// How shoppers find a store: its coupon link (mybanana.app/?c=CODE from a post or flyer), their location, or a ZIP code.
// In the store: the sign at the banana display (?c=CODE&u=UNLOCK) unlocks a coupon; the sign by the register (?k=CHECKOUT)
// shows the store's register barcode for today's coupon.
const params = new URLSearchParams(location.search);
const clean = (v, n) => (v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, n);
let linkCode = clean(params.get('c'), 12); const unlockCode = clean(params.get('u'), 12), checkoutCode = clean(params.get('k'), 12);
if (linkCode || checkoutCode) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* keep the address */ } }
let nearMe = null;                                     // { lat, lng } once the shopper allows location
let nearZip = (state.couponZip || '');
const milesBetween = (a, b) => {
  const r = (x) => x * Math.PI / 180, R = 3958.8;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
function sortStores(list) {
  const score = (st) => {
    if (linkCode && st.link === linkCode) return -1;
    if (nearMe && st.lat != null && st.lng != null) return milesBetween(nearMe, { lat: Number(st.lat), lng: Number(st.lng) });
    if (nearZip && st.zip) return st.zip === nearZip ? 0.5 : String(st.zip).slice(0, 3) === nearZip.slice(0, 3) ? 25 : 500;
    return 1000;
  };
  return list.map((st) => Object.assign(st, { score: score(st) }))
    .sort((a, b) => (a.score === -1 ? -1 : b.score === -1 ? 1 : 0) || ((b.left > 0) - (a.left > 0)) || (a.score - b.score) || a.name.localeCompare(b.name));
}
$('coupon-near').addEventListener('click', () => {
  if (!navigator.geolocation) { toast('This phone can\'t share its location. Type your ZIP code instead.'); return; }
  $('coupon-near').disabled = true; $('coupon-near').textContent = 'Finding you…';
  navigator.geolocation.getCurrentPosition((pos) => {
    nearMe = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    $('coupon-near').disabled = false; $('coupon-near').textContent = 'Use my location';
    showCouponStores();
  }, () => {
    $('coupon-near').disabled = false; $('coupon-near').textContent = 'Use my location';
    toast('Location is off for this page. Type your ZIP code instead.');
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
});
$('coupon-zip').value = nearZip;
$('coupon-zip').addEventListener('input', () => {
  const z = $('coupon-zip').value.replace(/\D/g, '').slice(0, 5);
  if (z.length === 5 || !z.length) { nearZip = z; state.couponZip = z; save(); showCouponStores(); }
});
const STATUS_WORD = { redeemed: 'Used', shown: 'Shown at the register', expired: 'Expired', voided: 'No longer valid' };
// "Great bananas near you": stores shoppers rate highest for their bananas (only stores with ratings on and enough ratings).
async function showGreatStores() {
  const wrap = $('great-wrap'), box = $('great-stores');
  let list = [];
  try { const { data } = await db.rpc('public_store_ratings'); list = data || []; } catch (e) { list = []; }
  wrap.hidden = !list.length; box.textContent = '';
  if (!list.length) return;
  if (nearMe && list.some((st) => st.lat != null)) list = list.map((st) => ({ ...st, miles: st.lat != null && st.lng != null ? milesBetween(nearMe, { lat: Number(st.lat), lng: Number(st.lng) }) : null }))
    .sort((a, b) => (a.miles == null) - (b.miles == null) || (a.miles || 0) - (b.miles || 0));
  list.slice(0, 10).forEach((st, i) => {
    box.append(el('div', { className: 'list-item', style: 'align-items:center' }, [
      el('span', { className: 'dot', textContent: String(i + 1), ariaHidden: 'true' }),
      el('div', { style: 'flex:1' }, [
        el('div', { style: 'font-weight:600', textContent: st.name }),
        el('div', { className: 'small muted', textContent: [st.city, st.state].filter(Boolean).join(', ') + (st.miles != null ? ' · ' + (st.miles < 10 ? st.miles.toFixed(1) : Math.round(st.miles)) + ' mi' : '') }),
        el('div', { className: 'small' }, [el('span', { className: 'star-line', textContent: starText(st.banana_avg) }), ' bananas · ',
          el('span', { className: 'star-line', textContent: starText(st.display_avg) }), ' display · ' + st.ratings + ' rating' + (st.ratings === 1 ? '' : 's')]),
        st.looks_great_pct != null ? el('div', { className: 'small muted', textContent: st.looks_great_pct + '% of shopper reports say "looks great"' }) : '']),
      st.has_coupons ? el('span', { className: 'chip brass', textContent: 'Coupons' }) : '']));
  });
}
async function showCouponStores() {
  showGreatStores();
  const box = $('coupon-stores'), mineBox = $('coupon-mine');
  box.textContent = ''; box.append(el('p', { className: 'muted', textContent: 'Loading…' }));
  let stores = [], mine = [];
  try {
    const [a, b] = await Promise.all([db.rpc('coupon_stores'), db.rpc('coupon_mine', { p_device: state.deviceId })]);
    stores = a.data || []; mine = b.data || [];
  } catch (e) { /* show what we can */ }
  const live = mine.filter((c) => c.status === 'claimed');
  $('coupon-mine-wrap').hidden = !mine.length; mineBox.textContent = '';
  mine.slice(0, 10).forEach((c) => {
    const row = el('div', { className: 'list-item', style: 'align-items:center' }, [
      el('div', { style: 'flex:1' }, [el('div', { style: 'font-weight:600', textContent: c.store_name }), el('div', { className: 'small', textContent: couponTerms(c) }),
        el('div', { className: 'small muted', textContent: c.status === 'claimed' ? 'Good today' : STATUS_WORD[c.status] || '' })]),
      c.status === 'claimed' ? el('button', { className: 'btn small brass', textContent: 'Open' }) : el('span', { className: 'chip' + (c.status === 'shown' || c.status === 'redeemed' ? ' ok' : ''), textContent: STATUS_WORD[c.status] || '' })]);
    if (c.status === 'claimed') row.querySelector('button').addEventListener('click', () => showMyCoupon(c));
    mineBox.append(row);
  });
  const note = $('coupon-sort-note');
  const located = nearMe && stores.some((st) => st.lat != null);
  note.hidden = !(nearMe || nearZip);
  note.textContent = nearMe ? (located ? 'Closest stores first.' : 'Stores have not added their location yet, so they are listed by name.') : nearZip ? 'Stores in or near ' + nearZip + ' first.' : '';
  box.textContent = '';
  if (!stores.length) { box.append(el('p', { className: 'muted', textContent: 'No stores are offering coupons right now. Check back soon.' })); return; }
  if (linkCode && !stores.some((st) => st.link === linkCode)) box.append(el('div', { className: 'note warn', textContent: 'The store from your link is not offering coupons right now. Here are stores that are.' }));
  sortStores(stores).forEach((st) => {
    const have = live.find((c) => c.store_id === st.id);
    const fromLink = linkCode && st.link === linkCode;
    let action;
    if (have) { action = el('button', { className: 'btn small brass', textContent: 'Open my coupon' }); action.addEventListener('click', () => showMyCoupon(have)); }
    else if (st.left > 0) { action = el('button', { className: 'btn small brass', textContent: 'Scan sign' }); action.addEventListener('click', () => openSignScan('display')); }
    else action = el('span', { className: 'chip', textContent: 'None left' });
    const miles = nearMe && st.lat != null && st.lng != null ? milesBetween(nearMe, { lat: Number(st.lat), lng: Number(st.lng) }) : null;
    box.append(el('div', { className: 'list-item', style: 'align-items:center' + (fromLink ? ';background:var(--brass-soft);border-radius:6px;padding:12px' : '') }, [
      el('div', { style: 'flex:1' }, [
        fromLink ? el('span', { className: 'chip brass', textContent: 'From your link' }) : '',
        el('div', { style: 'font-weight:600', textContent: st.name }),
        el('div', { className: 'small muted', textContent: [st.city, st.state].filter(Boolean).join(', ') + (miles != null ? ' · ' + (miles < 10 ? miles.toFixed(1) : Math.round(miles)) + ' mi' : '') }),
        el('div', { className: 'small', textContent: couponTerms(st) }),
        el('div', { className: 'small muted', textContent: st.left > 0 ? (have ? 'Unlocked today' : 'In the store: tap Scan sign and point at the sign by the bananas') : 'None left right now' })]), action]));
  });
}
function showMyCoupon(c) {
  const card = $('mycoupon-card'); card.textContent = '';
  card.append(el('span', { className: 'chip brass', textContent: c.store_name || 'Banana coupon' }),
    el('strong', { style: 'font-size:20px', textContent: couponTerms(c) }),
    el('div', { className: 'small', textContent: c.barcode ? 'Ring up your bananas and the rest of your order first. The coupon goes on at the end.' : 'Unlocked. Good today, until the store closes or midnight.' }),
    el('div', { className: 'small muted', textContent: 'Coupon ' + c.code }));
  $('mycoupon-next').hidden = !!c.barcode;
  drawCode(c);
  $('mycoupon-barcode').hidden = !c.barcode;
  $('barcode-label').textContent = 'Cashier: scan this barcode';
  const box = $('barcode-box'); box.textContent = '';
  if (c.barcode) {
    try { box.append(barcodeSvg(c.barcode, Math.min(340, window.innerWidth - 64))); } catch (e) { box.append(el('p', { className: 'muted', textContent: 'Type the numbers below.' })); }
    $('barcode-digits').textContent = c.barcode;
    $('barcode-note').textContent = 'Up to ' + cMoney(c.amount) + ' off bananas with a ' + cMoney(c.min_purchase) + ' purchase. No more than the price of the bananas.';
  }
  go('mycoupon');
}
// The coupon's one-time code as text and QR. The store marks it redeemed by scanning or typing it.
let qrMod = null;
async function drawCode(c) {
  const box = $('mycode-qr'); box.textContent = '';
  $('mycode-text').textContent = c.code || '';
  $('mycoupon-code').hidden = !c.code;
  $('mycode-note').textContent = c.redeem_method === 'log_later'
    ? 'Keep this code. The store records it after your visit.'
    : 'At the register, let the cashier scan this QR or type the code. It works once.';
  if (!c.code) return;
  try {
    if (!qrMod) qrMod = (await import('./vendor/qrcode.mjs')).default;
    const q = qrMod(0, 'M'); q.addData(c.code); q.make();
    const n = q.getModuleCount(), quiet = 4, size = n + quiet * 2;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size); svg.setAttribute('width', '200'); svg.setAttribute('height', '200'); svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code for ' + c.code);
    let d = '';
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (q.isDark(r, col)) d += 'M' + (col + quiet) + ' ' + (r + quiet) + 'h1v1h-1z';
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); bg.setAttribute('width', size); bg.setAttribute('height', size); bg.setAttribute('fill', '#fff');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#000');
    svg.append(bg, path); box.append(svg);
  } catch (e) { box.append(el('p', { className: 'muted', textContent: 'Show the code below to the cashier.' })); }
}
// ---- points and free-banana rewards ----
const KIND = { scan: 'Banana scan', survey: 'Survey', rating: 'Store rating', quality: 'Quality report', bonus: 'Bonus', adjust: 'Adjustment' };
async function loadPoints() {
  if (!state.deviceId) return null;
  try { const { data } = await db.rpc('points_status', { p_device: state.deviceId }); pts = data || null; } catch (e) { /* keep the last */ }
  $('welcome-points').hidden = !(pts && pts.on);
  if (pts) $('welcome-points-n').textContent = '★ ' + pts.balance + (pts.active ? ' · free banana ready' : '');
  return pts;
}
// After a scan or survey is sent: show the points just earned.
async function pointsToast() {
  const before = pts ? pts.balance : null;
  const p = await loadPoints();
  if (p && p.on && before != null && p.balance > before) toast('+' + (p.balance - before) + ' points · ' + p.balance + ' total', true);
}
function showMyReward(r, atRegister) {
  const card = $('mycoupon-card'); card.textContent = '';
  card.append(el('span', { className: 'chip brass', textContent: r.store_name || 'Free banana' }),
    el('strong', { style: 'font-size:20px', textContent: 'One free banana' }),
    el('div', { className: 'small', textContent: r.sponsor ? 'Courtesy of ' + r.sponsor + ', from your My Banana points.' : 'From your My Banana points.' }),
    el('div', { className: 'small', textContent: atRegister ? 'Show this to the cashier at the end of your order.' : 'Good today at ' + r.store_name + ', until the store closes or midnight.' }),
    el('div', { className: 'small muted', textContent: 'Reward ' + r.code }));
  $('mycoupon-next').hidden = !!atRegister;
  $('mycoupon-barcode').hidden = !atRegister;
  const box = $('barcode-box'); box.textContent = '';
  if (atRegister) {
    $('barcode-label').textContent = r.barcode ? 'Cashier: scan this barcode' : 'Cashier: free banana reward';
    if (r.barcode) {
      try { box.append(barcodeSvg(r.barcode, Math.min(340, window.innerWidth - 64))); } catch (e) { box.append(el('p', { className: 'muted', textContent: 'Type the numbers below.' })); }
      $('barcode-digits').textContent = r.barcode;
    } else { box.append(el('strong', { style: 'color:#1b2a4e;font-size:18px', textContent: 'Free banana reward' })); $('barcode-digits').textContent = r.code; }
    $('barcode-note').textContent = 'Cashier: one banana free, up to ' + cMoney(r.value) + '. ' + (r.barcode ? '' : 'Apply it by hand and write the reward code on the receipt. ') + 'My Banana pays the store back.';
  }
  go('mycoupon');
}
async function showRewards() {
  const p = await loadPoints();
  if (!p) { $('pts-next').textContent = 'Scan your first bananas to start earning points.'; return; }
  const r = p.rules, need = Math.max(0, r.reward_points - p.balance);
  $('pts-balance').textContent = String(p.balance);
  $('pts-bar').style.width = Math.min(100, Math.round((p.balance / r.reward_points) * 100)) + '%';
  $('pts-next').textContent = !p.on ? 'Points are paused right now.' : need ? need + ' more points to a free banana (' + r.reward_points + ' points).' : 'You have enough points for a free banana!';
  $('pts-sponsor').hidden = !p.sponsor; $('pts-sponsor').textContent = p.sponsor ? 'Free bananas courtesy of ' + p.sponsor + '.' : '';
  // active reward
  const act = $('pts-active'); act.textContent = ''; act.hidden = !p.active;
  if (p.active) {
    const open = el('button', { className: 'btn brass', textContent: 'Open my free banana' });
    open.addEventListener('click', () => showMyReward(p.active, false));
    act.append(el('h2', { style: 'margin:0', textContent: 'Free banana ready' }), el('p', { className: 'small', style: 'margin:0', textContent: 'Good today at ' + p.active.store_name + '. At checkout, scan the My Banana sign by the register.' }), open);
  }
  // claim
  const canClaim = p.on && !p.active && need === 0 && p.stores.length > 0;
  $('pts-claim').hidden = !canClaim;
  if (canClaim) {
    const sel = $('pts-store'); sel.textContent = '';
    p.stores.forEach((s) => sel.append(el('option', { value: s.id, textContent: s.name + (s.city ? ' · ' + s.city : '') })));
    if (state.store && p.stores.some((s) => s.id === state.store.id)) sel.value = state.store.id;
  }
  if (p.on && !p.active && need === 0 && !p.stores.length) { $('pts-next').textContent += ' No store is taking free-banana rewards yet. Your points are saved.'; }
  // rules
  const rules = $('pts-rules'); rules.textContent = '';
  [['Scan bananas at a listed store', r.scan, 'once per store each day'], ['Answer the short survey', r.survey, 'after a scan'], ['Rate the store', r.rating, 'after a scan'], ['Send a quality report', r.quality, 'after a scan']]
    .filter((x) => x[1] > 0).forEach(([t, n, w]) => rules.append(el('div', { className: 'list-item' }, [el('span', { style: 'flex:1', textContent: t + ' (' + w + ')' }), el('strong', { className: 'star-line', textContent: '+' + n })])));
  $('pts-cap').textContent = 'Up to ' + r.daily_cap + ' points a day. Today: ' + p.today + '.';
  // account
  $('pts-keep-text').textContent = p.account ? 'Your points are saved to ' + p.account + '. Sign in with the same email on another phone to use them there.' : 'Points are saved on this phone. Add your email to keep them if you change phones, and to use them on more than one phone.';
  $('pts-keep-form').hidden = !!p.account;
  // history
  const h = $('pts-history'); h.textContent = '';
  const rows = p.history.map((x) => ({ at: x.at, t: (KIND[x.kind] || x.kind) + (x.store ? ' · ' + x.store : ''), n: (x.points > 0 ? '+' : '') + x.points }))
    .concat(p.rewards.map((x) => ({ at: x.at, t: 'Free banana · ' + x.store + (x.status === 'expired' ? ' (not used, points returned)' : ''), n: x.status === 'expired' ? '0' : '−' + x.points })))
    .sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 15);
  if (!rows.length) h.append(el('p', { className: 'muted', style: 'margin:0', textContent: 'No points yet.' }));
  rows.forEach((x) => h.append(el('div', { className: 'list-item' }, [el('span', { style: 'flex:1', textContent: new Date(x.at).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' · ' + x.t }), el('strong', { textContent: x.n })])));
  // terms
  const terms = $('pts-terms'); terms.textContent = '';
  ['Earn points by using My Banana at a store listed in the app. Points are for using the app and answering; what you answer never changes your points.',
   'Up to ' + r.daily_cap + ' points a day. Points expire ' + r.expiry_days + ' days after you earn them.',
   r.reward_points + ' points = one free banana (up to ' + cMoney(r.reward_value) + '), good the day you claim it at a participating store, shown at the register. One free banana waiting at a time. A free banana you don\'t use gives its points back.',
   'Points and rewards have no cash value and can\'t be sold or transferred. Free bananas are paid for by My Banana' + (p.sponsor ? ' and ' + p.sponsor : '') + ', not by the store.',
   'For shoppers 13 and older. My Banana may change or end the points program; points earned stay usable for at least 30 days after notice in the app.',
   'Your email, if you add one, is used only to keep your points and send sign-in codes.'].forEach((t) => terms.append(el('p', { style: 'margin:0', textContent: t })));
}
$('pts-claim-btn').addEventListener('click', async () => {
  const b = $('pts-claim-btn'); b.disabled = true;
  try {
    const { data, error } = await db.rpc('points_redeem', { p_device: state.deviceId, p_store: $('pts-store').value });
    if (error || !data) throw error || new Error('none');
    if (!data.ok) { toast(data.message); return; }
    await loadPoints(); showMyReward(data.reward, false);
  } catch (e) { toast('Could not get your free banana right now. Try again.'); } finally { b.disabled = false; }
});
$('pts-send').addEventListener('click', async () => {
  const email = $('pts-email').value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Check the email address.');
  await ensureDevice();
  $('pts-send').disabled = true;
  try {
    const { data } = await db.functions.invoke('points-account', { body: { action: 'send', email, device: state.deviceId } });
    if (data && data.ok) { $('pts-code-wrap').hidden = false; $('pts-code').focus(); toast('Code sent. Check your email.', true); } else toast((data && data.message) || 'Could not send a code right now.');
  } catch (e) { toast('Could not send a code right now.'); } finally { $('pts-send').disabled = false; }
});
$('pts-verify').addEventListener('click', async () => {
  $('pts-verify').disabled = true;
  try {
    const { data } = await db.functions.invoke('points-account', { body: { action: 'verify', email: $('pts-email').value.trim(), device: state.deviceId, code: $('pts-code').value.trim() } });
    if (data && data.ok) { toast('Your points are saved to your email.', true); $('pts-code').value = ''; $('pts-code-wrap').hidden = true; showRewards(); } else toast((data && data.message) || 'That code did not work.');
  } catch (e) { toast('Could not check the code right now.'); } finally { $('pts-verify').disabled = false; }
});

async function openFromSign() {
  if (await handleSign(linkCode, unlockCode, checkoutCode)) return;
  // plain visit (or a store coupon link): normal start
  const to = { scan: state.store ? 'eat' : 'store', ask: 'ask', news: 'news', coupons: 'coupons' }[params.get('go')];
  if (params.get('go')) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* keep the address */ } }
  go(linkCode ? 'coupons' : to || 'welcome');
}
// One of the store signs, from the phone camera app (page address) or the in-app reader.
// Returns false for a plain visit with no sign code.
async function handleSign(linkCode, unlockCode, checkoutCode) {
  // banana display sign: unlock today's coupon
  if (linkCode && unlockCode) {
    try {
      await ensureDevice();
      const { data, error } = await db.rpc('coupon_unlock', { p_device: state.deviceId, p_link: linkCode, p_unlock: unlockCode });
      if (error || !data) throw error || new Error('no data');
      if (data.ok) { showMyCoupon(data.coupon); return true; }
      toast(data.message);
    } catch (e) { toast('Could not unlock the coupon right now. Check your connection and scan the sign again.'); }
    go('coupons'); return true;
  }
  // register sign: show the barcode for today's coupon
  if (checkoutCode) {
    try {
      await ensureDevice();
      const { data, error } = await db.rpc('coupon_checkout', { p_device: state.deviceId, p_checkout: checkoutCode });
      if (error || !data) throw error || new Error('no data');
      if (data.ok) { showMyCoupon(data.coupon); return true; }
      const rw = await db.rpc('reward_checkout', { p_device: state.deviceId, p_checkout: checkoutCode });
      if (rw.data && rw.data.ok) { showMyReward(rw.data.reward, true); return true; }
      toast(data.message);
    } catch (e) { toast('Could not open your coupon right now. Check your connection and scan the sign again.'); }
    go('coupons'); return true;
  }
  return false;
}

// ---- in-app sign reader: opens the camera and reads the QR code on a My Banana store sign ----
let signStream = null, signTimer = null, signBusy = false, signDetector = null, signJsQR = null, signFrom = 'coupons', signKind = 'display';
function openSignScan(kind) { signKind = kind || 'display'; signFrom = screen === 'signscan' ? signFrom : (screen || 'welcome'); go('signscan'); }
document.addEventListener('click', (e) => { const b = e.target.closest('[data-scan-sign]'); if (b) openSignScan(b.dataset.scanSign); });
$('signscan-back').addEventListener('click', () => go(signFrom));
$('signscan-cancel').addEventListener('click', () => go(signFrom));
document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'signscan') stopSignScan(); else if (!document.hidden && screen === 'signscan' && !signStream) startSignScan(); });
function stopSignScan() {
  clearTimeout(signTimer); signTimer = null;
  if (signStream) { signStream.getTracks().forEach((t) => t.stop()); signStream = null; }
  const v = $('sign-video'); if (v) { try { v.pause(); } catch (e) { /* ignore */ } v.srcObject = null; }
}
function readSignText(text) {
  // Accept only My Banana sign links: mybanana.app (or this same site) with a store code.
  let u; try { u = new URL(String(text || '').trim(), location.href); } catch (e) { return null; }
  const host = u.hostname.replace(/^www\./, '');
  if (host !== 'mybanana.app' && u.host !== location.host) return null;
  const q = u.searchParams, c = clean(q.get('c'), 12), un = clean(q.get('u'), 12), k = clean(q.get('k'), 12);
  return c || k ? { c, u: un, k } : null;
}
async function startSignScan() {
  const status = $('signscan-status');
  $('signscan-title').textContent = signKind === 'register' ? 'Scan the register sign' : 'Scan the store sign';
  $('signscan-help').textContent = signKind === 'register'
    ? 'Point your camera at the QR code on the My Banana sign by the register. Your coupon barcode opens next.'
    : 'Point your camera at the QR code on the My Banana sign at the banana display. Your coupon unlocks right away.';
  status.textContent = 'Starting the camera…';
  stopSignScan(); signBusy = false;
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('no camera'), { name: 'NotSupported' });
    signStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (screen !== 'signscan') { stopSignScan(); return; }
    const v = $('sign-video'); v.srcObject = signStream; await v.play().catch(() => {});
  } catch (e) {
    status.textContent = e && e.name === 'NotAllowedError'
      ? 'Camera access is off for My Banana. Turn it on in your browser settings, or scan the sign with your phone\'s camera app.'
      : 'The camera did not open. Scan the sign with your phone\'s camera app instead.';
    return;
  }
  if (!signDetector && 'BarcodeDetector' in window) { try { if ((await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) signDetector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { signDetector = null; } }
  if (!signDetector && !signJsQR) { try { signJsQR = (await import('./vendor/jsqr.mjs')).default; } catch (e) { status.textContent = 'Could not load the sign reader. Check your connection.'; return; } }
  status.textContent = 'Looking for the sign…';
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true });
  let wrong = 0;
  const tick = async () => {
    if (!signStream || screen !== 'signscan') return;
    const v = $('sign-video');
    if (v.readyState >= 2 && v.videoWidth && !signBusy) {
      let text = null;
      try {
        if (signDetector) { const found = await signDetector.detect(v); text = found && found[0] && found[0].rawValue; }
        else {
          const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
          cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
          ctx.drawImage(v, 0, 0, cv.width, cv.height);
          const r = signJsQR(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
          text = r && r.data;
        }
      } catch (e) { text = null; }
      if (text) {
        const sign = readSignText(text);
        if (sign) {
          signBusy = true; status.textContent = 'Got it. Opening your coupon…';
          if (navigator.vibrate) { try { navigator.vibrate(60); } catch (e) { /* ignore */ } }
          stopSignScan();
          if (!(await handleSign(sign.c, sign.u, sign.k))) { linkCode = sign.c; go('coupons'); }
          return;
        }
        if (++wrong % 8 === 1) status.textContent = 'That code is not a My Banana store sign. Look for the sign with the My Banana logo.';
      }
    }
    signTimer = setTimeout(tick, 200);
  };
  tick();
}

// ---- exit ----
$('exit-app').addEventListener('click', () => {
  stopCamera();
  sessionStart = null; sessionSurveyDone = false; current = null; justSaved = false; eatTime = null; brand = null;
  go('bye');
  try { window.close(); } catch (e) { /* browsers only let a page close itself in some cases */ }
});
$('bye-restart').addEventListener('click', () => go('welcome'));

// ---- save to home screen ----
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; $('install-now').hidden = false; });
$('install-now').addEventListener('click', async () => { if (installEvent) { installEvent.prompt(); installEvent = null; $('install-now').hidden = true; } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

home = initHome({
  db, $, el, state, toast, logEvent, loadPoints,
  go: (n) => go(n),
  startHomeScan: (b) => { startSession(); homeCheck = b; go('scan'); },
  canInstall: () => !!installEvent,
  install: async () => { if (installEvent) { installEvent.prompt(); installEvent = null; $('install-now').hidden = true; } else go('install'); },
});
askBox = initAsk({ db, $, el, state, toast, go: (n) => go(n), fromQR: () => !!linkCode });
startI18n();
if (state.store && state.store.id) loadCobrand();
home.handleLink(params);
creator = initCreator({ db, $, el, state, save, toast, ensureDevice });
if (params.get('cr')) creator.fromLink(params); else creator.opened();
openFromSign();

// Patent notice on every shopper screen
document.querySelectorAll('.foot').forEach((f) => { const p = document.createElement('p'); p.className = 'patent'; p.textContent = 'Patent Pending · U.S. App. No. 19/836,387'; f.append(p); });
