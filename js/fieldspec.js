// My Banana FieldSpec: a field specialist checks bananas in the stores of their area and sends a quality concern
// with the case barcode photo and photos of hands out of the box. The concern goes to the retailer's QA team and to
// the quality team of the brand the store carries. Sign-in required; the login must be a chain FieldSpec
// (partner role 'specialist'), retailer QA, or a My Banana admin.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { concernForm, sentList } from './concerns.js';
import { teachCard } from './teach.js';

const db = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const view = $('view');
let toastTimer = null;
function toast(msg, good) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast note ' + (good ? 'ok' : 'err'); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}
function authMsg(text) { $('auth-msg').textContent = text; $('auth-msg').hidden = !text; }
function showSignin(msg) { $('signin').hidden = false; $('store-tabs').hidden = true; view.hidden = true; $('store-name').textContent = ''; authMsg(msg); }

async function boot() {
  const { data } = await db.auth.getSession();
  if (!data.session) return showSignin('');
  const { data: a } = await db.rpc('my_partner_access');
  const areas = ((a && a.chains) || []).filter((c) => c.role === 'specialist' || c.role === 'quality' || c.role === 'admin');
  if (!areas.length) {
    await db.auth.signOut();
    return showSignin('This email is not set up as a FieldSpec yet, or the email is not confirmed. Ask My Banana to add it.');
  }
  const { data: stores, error } = await db.rpc('my_stores');
  const chains = new Set(areas.map((c) => String(c.retailer).toLowerCase()));
  const list = (error ? [] : stores || []).filter((s) => s.retailer && chains.has(s.retailer.toLowerCase()));
  $('signin').hidden = true; $('store-tabs').hidden = false; view.hidden = false;
  $('store-name').textContent = '· ' + areas.map((c) => c.retailer + (c.region ? ' · ' + c.region : '')).filter((x, i, arr) => arr.indexOf(x) === i).join(', ');
  draw(list);
}

function draw(list) {
  view.textContent = '';
  view.append(el('div', { className: 'stack' }, [el('h1', { textContent: 'FieldSpec store visit' }),
    el('p', { className: 'muted', textContent: 'Pick the store you are in. Send a quality concern to the chain\'s QA team and the brand\'s quality team, or add stage photos that teach the coach to grade color.' })]));
  if (!list.length) { view.append(el('div', { className: 'card muted', textContent: 'No stores in your area yet. Stores are linked by the chain name and region in their setup.' })); return; }
  const pick = el('select', { id: 'fs-store', ariaLabel: 'Store' }, list.map((s) => el('option', { value: s.id, textContent: [s.name, s.city, s.region].filter((x, i, arr) => x && arr.indexOf(x) === i).join(' · ') })));
  const saved = localStorage.getItem('mb.fsstore');
  if (list.some((s) => s.id === saved)) pick.value = saved;
  const formBox = el('div', { className: 'stack' }), sentBox = el('div', { className: 'stack' }), teachBox = el('div', { className: 'stack' });
  let mode = localStorage.getItem('mb.fsmode') === 'teach' ? 'teach' : 'concern';
  const modeBtns = [['concern', 'Send a concern'], ['teach', 'Teach the coach']].map(([k, t]) => { const b = el('button', { className: 'btn', textContent: t }); b.addEventListener('click', () => { mode = k; localStorage.setItem('mb.fsmode', k); drawForm(); }); b.dataset.k = k; return b; });
  view.append(el('div', { className: 'card stack' }, [el('label', { className: 'label', htmlFor: 'fs-store', textContent: 'Store' }), pick, el('div', { className: 'acts' }, modeBtns)]), formBox, teachBox, sentBox);
  const drawSent = async () => { sentBox.textContent = ''; const { data: me } = await db.auth.getUser(); sentBox.append(await sentList(db, { sender_email: (me && me.user && me.user.email) || '-' }, 'Concerns I sent')); };
  const drawForm = () => {
    const s = list.find((x) => x.id === pick.value); localStorage.setItem('mb.fsstore', s.id);
    formBox.textContent = ''; teachBox.textContent = '';
    modeBtns.forEach((b) => { const on = b.dataset.k === mode; b.className = on ? 'btn primary' : 'btn'; if (on) b.setAttribute('aria-pressed', 'true'); else b.removeAttribute('aria-pressed'); });
    formBox.hidden = sentBox.hidden = mode !== 'concern'; teachBox.hidden = mode !== 'teach';
    if (mode === 'teach') teachBox.append(teachCard(db, s, toast));
    else formBox.append(concernForm(db, { id: s.id, name: s.name, brand_name: s.brand_name, retailer: s.retailer }, toast, drawSent, { evidence: 'required' }));
  };
  pick.addEventListener('change', drawForm);
  drawForm(); drawSent();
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
boot();
