// My Banana mystery shopper. A shopper added by a banana brand (or My Banana admin) signs in, sees the store visits
// assigned to them, and on each visit records: a display scan, display photos, a quality checklist, the price and
// offers seen, and a receipt photo. Findings go to the brand that assigned the visit only. Pay is handled outside the app.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, STAGES } from './config.js';
import { readSource, peelProfile } from './reader.js';
import { classify, effectiveRefs } from './classify.js';

const db = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const view = $('view');
const MYSTERY_ISSUES = { bruising: 'Bruising', scarring: 'Scarring or marks', split: 'Split peels', crown: 'Crown rot or mold', over_ripe: 'Too many overripe', under_ripe: 'Too green for the day', damaged_hands: 'Broken or loose hands', none: 'No problems seen' };
let toastTimer = null;
function toast(msg, good) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast note ' + (good ? 'ok' : 'err'); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}
function authMsg(text) { $('auth-msg').textContent = text; $('auth-msg').hidden = !text; }
function showSignin(msg) { $('signin').hidden = false; $('store-tabs').hidden = true; view.hidden = true; $('store-name').textContent = ''; authMsg(msg); }

let me = null, lib = null, stream = null;
async function boot() {
  const { data } = await db.auth.getSession();
  if (!data.session) return showSignin('');
  const { data: m, error } = await db.rpc('mystery_me');
  if (error || !m || !m.shopper || !m.shopper.length) {
    await db.auth.signOut();
    return showSignin('This email is not set up as a mystery shopper yet, or the email is not confirmed. Ask the brand that hired you to add it.');
  }
  me = m;
  $('signin').hidden = true; $('store-tabs').hidden = false; view.hidden = false;
  $('store-name').textContent = '· ' + m.shopper.map((s) => s.brand).join(', ');
  list();
}

function list() {
  stopCamera();
  view.textContent = '';
  const open = me.visits.filter((v) => v.status === 'assigned'), done = me.visits.filter((v) => v.status !== 'assigned');
  view.append(el('div', { className: 'stack' }, [el('h1', { textContent: 'My store visits' }),
    el('p', { className: 'muted', textContent: 'Shop like any customer. Don\'t tell staff you are checking. Take photos only where the store allows it, and stop if you are asked to.' })]));
  const card = (v) => {
    const kids = [el('div', { className: 'q-head' }, [el('strong', { textContent: v.store }), el('span', { className: 'chip ' + (v.status === 'assigned' ? 'brass' : 'ok'), textContent: v.status === 'assigned' ? (v.due_by ? 'Due ' + new Date(v.due_by + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'To do') : v.status === 'reviewed' ? 'Reviewed' : 'Sent' })]),
      el('div', { className: 'small muted', textContent: [v.city, v.state, v.zip].filter(Boolean).join(', ') + ' · for ' + v.brand })];
    if (v.instructions) kids.push(el('p', { className: 'small', style: 'margin:0', textContent: v.instructions }));
    if (v.review_note) kids.push(el('p', { className: 'small note', style: 'margin:0', textContent: 'Note from the brand: ' + v.review_note }));
    if (v.status === 'assigned') { const b = el('button', { className: 'btn primary', textContent: 'Start this visit' }); b.addEventListener('click', () => visit(v)); kids.push(b); }
    return el('div', { className: 'card stack' }, kids);
  };
  view.append(el('h2', { textContent: 'To do' }));
  if (!open.length) view.append(el('div', { className: 'card muted', textContent: 'No visits assigned right now.' }));
  open.forEach((v) => view.append(card(v)));
  if (done.length) { view.append(el('h2', { textContent: 'Sent' })); done.forEach((v) => view.append(card(v))); }
}

async function loadLibrary() {
  if (lib) return lib;
  try {
    const { data } = await db.rpc('get_reference_library');
    const samples = ((data && data.samples) || []).map((x) => ({ stage: (STAGES.find((s) => s.num === Number(x.stage)) || {}).key,
      hue: +x.hue || 0, spot: +x.spot || 0, L: +x.L || 0, chroma: +x.chroma || 0, cct: +x.cct || 0, src: x.src || 'staff' })).filter((x) => x.stage);
    const settings = (data && data.settings) || {};
    lib = { samples, settings, eff: effectiveRefs(samples, settings) };
  } catch (e) { lib = { samples: [], settings: {}, eff: effectiveRefs([], {}) }; }
  return lib;
}
function stopCamera() { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }
async function shrink(file) {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  } catch (e) { return null; }
}

function visit(v) {
  view.textContent = '';
  const back = el('button', { className: 'btn small', textContent: 'Back to my visits' }); back.addEventListener('click', list);
  view.append(el('div', { className: 'stack' }, [back, el('h1', { textContent: v.store }), el('p', { className: 'muted', style: 'margin:0', textContent: [v.city, v.state].filter(Boolean).join(', ') + ' · for ' + v.brand }),
    v.instructions ? el('p', { className: 'note', textContent: v.instructions }) : '']));
  const S = { counts: null, leading: null, photos: [], receipt: null };

  // 1. display scan
  const video = el('video', { playsInline: true, muted: true, autoplay: true }); video.setAttribute('playsinline', '');
  const msg = el('div', { className: 'msg', textContent: 'Tap Start camera, then sweep slowly across the whole banana display.' });
  const meter = el('div');
  const start = el('button', { className: 'btn', textContent: 'Start camera' });
  const scan = el('button', { className: 'btn primary', textContent: 'Scan the display (5 seconds)', disabled: true });
  const res = el('div', { className: 'stack' });
  start.addEventListener('click', async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      video.srcObject = stream; await video.play(); scan.disabled = false; start.hidden = true; msg.textContent = 'Camera ready. Tap Scan, then sweep slowly.';
    } catch (e) { msg.textContent = 'The camera could not start. Allow the camera for this page, or skip the scan and add photos below.'; }
  });
  scan.addEventListener('click', async () => {
    if (!stream || !video.videoWidth) return;
    scan.disabled = true; res.textContent = '';
    const L = await loadLibrary();
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 }; let n = 0; const t0 = performance.now();
    await new Promise((done) => {
      const tick = () => {
        const gone = performance.now() - t0; meter.style.width = Math.min(100, Math.round(gone / 50)) + '%';
        try {
          const r = readSource(video, video.videoWidth, video.videoHeight, true);
          if (r && r.ok) { let prof = null; try { prof = peelProfile(video, video.videoWidth, video.videoHeight, false); } catch (e) { /* skip */ }
            const st = STAGES.find((s) => s.key === classify(r, prof, L).key); if (st) { counts[st.num]++; n++; } msg.textContent = 'Reading… keep sweeping slowly'; }
          else msg.textContent = 'Point at the bananas';
        } catch (e) { /* skip frame */ }
        if (gone >= 5000) return done();
        setTimeout(tick, 150);
      };
      tick();
    });
    scan.disabled = false;
    if (n < 5) { msg.textContent = 'Not enough of the display was read. Move closer, find better light and try again.'; return; }
    S.counts = counts; S.leading = Number(Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0]);
    stopCamera(); start.hidden = false; scan.disabled = true;
    msg.textContent = 'Scan saved for this visit. The camera is off.';
    res.append(el('div', { className: 'stagebar' }, STAGES.map((s) => el('div', {}, [el('div', { className: 'fig', textContent: Math.round(counts[s.num] / n * 100) + '%' }), el('div', { textContent: 'Stage ' + s.num + ' ' + s.name })]))));
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: '1. Scan the display' }),
    el('div', { className: 'cam short' }, [video, el('div', { className: 'frame', ariaHidden: 'true' }), msg]), el('div', { className: 'meter', ariaHidden: 'true' }, [meter]),
    el('div', { className: 'opts two' }, [start, scan]), res]));

  // 2. photos
  const pin = el('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, hidden: true });
  const pline = el('p', { className: 'small muted', style: 'margin:0', textContent: 'No photos yet.' });
  const pbtn = el('button', { className: 'btn', textContent: 'Add display photos' }); pbtn.addEventListener('click', () => pin.click());
  pin.addEventListener('change', async () => {
    for (const f of [...pin.files].slice(0, 10 - S.photos.length)) { const b = await shrink(f); if (b) S.photos.push(b); }
    pin.value = ''; pline.textContent = S.photos.length + ' photo' + (S.photos.length === 1 ? '' : 's') + ' added' + (S.photos.length >= 10 ? ' (the most allowed).' : '.');
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: '2. Display photos' }),
    el('p', { className: 'small', style: 'margin:0', textContent: 'One wide photo of the whole display, then close-ups of anything wrong. Up to 10.' }), pbtn, pin, pline]));

  // 3. checklist
  const issueBoxes = Object.entries(MYSTERY_ISSUES).map(([k, t]) => [k, el('input', { type: 'checkbox', value: k }), t]);
  const none = issueBoxes.find((x) => x[0] === 'none')[1];
  issueBoxes.forEach(([k, box]) => box.addEventListener('change', () => { if (k === 'none' && box.checked) issueBoxes.forEach((x) => { if (x[0] !== 'none') x[1].checked = false; }); else if (box.checked) none.checked = false; }));
  const fullness = el('select', {}, [['', 'Pick one'], ['full', 'Full'], ['half', 'About half full'], ['low', 'Low, with gaps'], ['empty', 'Empty or nearly empty']].map(([k, t]) => el('option', { value: k, textContent: t })));
  const yn = (name) => el('div', { className: 'inline', style: 'gap:12px' }, [['yes', 'Yes'], ['no', 'No']].map(([k, t]) => el('label', { className: 'opt' }, [el('input', { type: 'radio', name, value: k }), el('span', { textContent: t })])));
  const val = (name) => { const x = document.querySelector('input[name=' + name + ']:checked'); return x ? x.value === 'yes' : null; };
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: '3. Quality checklist' }),
    el('div', { className: 'checks' }, issueBoxes.map(([, box, t]) => el('label', { className: 'opt' }, [box, el('span', { textContent: t })]))),
    el('label', { className: 'label', textContent: 'How full was the display?' }), fullness,
    el('label', { className: 'label', textContent: 'Banana sign or ripeness sign up?' }), yn('ms-sign'),
    el('label', { className: 'label', textContent: 'Display clean and tidy?' }), yn('ms-clean')]));

  // 4. price and offers
  const price = el('input', { type: 'number', min: 0, max: 99, step: 0.01, placeholder: '0.59', style: 'width:120px' });
  const unit = el('select', { style: 'width:auto' }, [['lb', 'per lb'], ['each', 'each'], ['bunch', 'per bunch'], ['bag', 'per bag']].map(([k, t]) => el('option', { value: k, textContent: t })));
  const sale = el('input', { type: 'number', min: 0, max: 99, step: 0.01, placeholder: 'Sale price', style: 'width:120px' });
  const offers = el('textarea', { rows: 2, maxLength: 300, placeholder: 'Any other offer you saw, for example a digital coupon or a bundle' });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: '4. Price and offers' }),
    el('div', { className: 'inline', style: 'gap:8px;flex-wrap:wrap' }, [el('span', { textContent: 'Shelf price $' }), price, unit]),
    el('label', { className: 'label', textContent: 'On sale?' }), yn('ms-sale'), el('div', { className: 'inline', style: 'gap:8px' }, [el('span', { textContent: 'Sale price $' }), sale]),
    el('label', { className: 'label', textContent: 'My Banana coupon sign at the display?' }), yn('ms-coupon'), offers]));

  // 5. receipt + note
  const rin = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const rline = el('p', { className: 'small muted', style: 'margin:0', textContent: 'No receipt photo yet.' });
  const rbtn = el('button', { className: 'btn', textContent: 'Add receipt photo' }); rbtn.addEventListener('click', () => rin.click());
  rin.addEventListener('change', async () => { const f = rin.files[0]; rin.value = ''; if (!f) return; S.receipt = await shrink(f); rline.textContent = S.receipt ? 'Receipt photo added.' : 'Could not read that photo.'; });
  const note = el('textarea', { rows: 3, maxLength: 1000, placeholder: 'Anything else the brand should know' });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: '5. Receipt and notes' }),
    el('p', { className: 'small', style: 'margin:0', textContent: 'Photo of the receipt showing the store, date and bananas. Cover any card numbers first.' }), rbtn, rin, rline, note]));

  const send = el('button', { className: 'btn primary', textContent: 'Send my findings' });
  view.append(el('div', { className: 'stack' }, [send, el('p', { className: 'small muted', textContent: 'Findings go to ' + v.brand + ' only. The store is not told.' })]));
  send.addEventListener('click', async () => {
    const issues = issueBoxes.filter((x) => x[1].checked).map((x) => x[0]);
    if (!S.photos.length) return toast('Add at least one display photo.');
    if (!issues.length) return toast('Tick what you saw in the checklist, or "No problems seen".');
    if (!fullness.value) return toast('Pick how full the display was.');
    if (!S.receipt && !confirm('Send without a receipt photo?')) return;
    send.disabled = true; send.textContent = 'Uploading photos…';
    const base = 'mystery/' + v.shopper_id + '/' + v.id + '/';
    const stamp = Date.now(); const paths = [];
    for (let i = 0; i < S.photos.length; i++) {
      const path = base + stamp + '-' + (i + 1) + '.jpg';
      const up = await db.storage.from('mystery-photos').upload(path, S.photos[i], { contentType: 'image/jpeg', upsert: false });
      if (!up.error) paths.push(path);
    }
    let rpath = null;
    if (S.receipt) { const p = base + stamp + '-receipt.jpg'; const up = await db.storage.from('mystery-photos').upload(p, S.receipt, { contentType: 'image/jpeg', upsert: false }); if (!up.error) rpath = p; }
    if (!paths.length) { send.disabled = false; send.textContent = 'Send my findings'; return toast('Could not upload the photos. Check your connection and try again.'); }
    const { data, error } = await db.rpc('mystery_submit', { p_visit: v.id, p: {
      visited_at: new Date().toISOString(), leading_stage: S.leading, stage_counts: S.counts,
      checklist: { issues, fullness: fullness.value, signage: val('ms-sign'), display_clean: val('ms-clean') },
      price: price.value || null, price_unit: price.value ? unit.value : null, on_sale: val('ms-sale'), sale_price: sale.value || null,
      coupon_sign: val('ms-coupon'), offers_note: offers.value, note: note.value, photos: paths, receipt: rpath } });
    send.disabled = false; send.textContent = 'Send my findings';
    if (error || !data || !data.ok) return toast((data && data.message) || 'Could not send. Check your connection and try again.');
    toast('Thank you. Your findings were sent.', true);
    const { data: m } = await db.rpc('mystery_me'); if (m) me = m;
    list();
  });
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
boot();
