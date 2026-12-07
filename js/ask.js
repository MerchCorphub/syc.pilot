// Ask MyBanana: the shopper's AI assistant screen.
// Quick actions run from approved content (no AI needed): Help me choose, storage, what to make, report an issue.
// Typed questions go to the ask-mybanana server function, which answers only from approved knowledge.
// Coupons and rewards are never offered here unless they are switched on for this store; when they are, the
// buttons open the app's existing coupon and rewards screens (existing eligibility, claim and redemption).
import { STAGES } from './config.js';

const ISSUE = { bruising: 'Bruising', scarring: 'Scarring or marks', too_green: 'Too green', too_ripe: 'Too ripe or soft', split: 'Split peel',
  mold: 'Mold or rot', damaged: 'Broken or damaged', taste: 'Taste or texture inside', other: 'Something else' };
const PLAN = [['today', 'Today'], ['few_days', 'Next few days'], ['later_week', 'Later this week']];
const USE = [['fresh', 'Eat fresh'], ['lunches', 'Lunches'], ['smoothies', 'Smoothies'], ['baking', 'Baking']];

// Recommended stage from when and how they'll be eaten. Texture is asked only when it changes the answer.
function recommend(plan, use, texture) {
  if (plan === 'later_week') return use === 'baking' ? 2 : 1;
  if (plan === 'few_days') return use === 'baking' ? 3 : 2;
  if (use === 'baking') return 4;
  if (use === 'smoothies') return 3;
  return texture === 'firm' ? 2 : 3;
}
const WHY = {
  1: 'Green bananas give you time: they usually ripen over several days at room temperature.',
  2: 'Firm Ready bananas are good now and keep ripening over the next few days.',
  3: 'Ripe Ready bananas are soft and sweet, ready to eat now.',
  4: 'Spotty bananas are at their sweetest and softest, which is what baking needs.',
};

export function initAsk(ctx) {
  const { db, $, el, state, toast } = ctx;
  let session = null, info = null, history = [], busy = false, lastQ = null;
  const log = () => $('ask-log');
  const stage = (n) => STAGES.find((s) => s.num === Number(n)) || STAGES[0];
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const storeId = () => (state.store && state.store.id) || null;
  const event = (name, p) => db.rpc('ask_event', { p_session: session, p_device: state.deviceId || null, p_store: storeId(), p_event: name, p: p || {} }).then(() => {}, () => {});
  const scroll = () => { const l = log(); requestAnimationFrame(() => { l.lastElementChild && l.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'end' }); }); };

  function bot(kids, opts = {}) {
    const b = el('div', { className: 'ask-msg bot' + (opts.card ? ' card' : '') }, [].concat(kids));
    log().append(b); scroll(); return b;
  }
  function me(text) { log().append(el('div', { className: 'ask-msg me', textContent: text })); scroll(); }
  function choices(list, onPick) {
    const row = el('div', { className: 'ask-choices' });
    list.forEach(([k, t]) => { const b = el('button', { className: 'btn small', textContent: t }); b.addEventListener('click', () => { row.querySelectorAll('button').forEach((x) => { x.disabled = true; }); b.classList.add('primary'); me(t); onPick(k); }); row.append(b); });
    log().append(row); scroll(); return row;
  }
  function helpful(extra) {
    const row = el('div', { className: 'ask-help small muted' }, [el('span', { textContent: 'Was this helpful? ' })]);
    [['yes', 'Yes', true], ['no', 'No', false]].forEach(([, t, v]) => {
      const b = el('button', { className: 'btn link small', textContent: t });
      b.addEventListener('click', () => { event('helpful', { helpful: v, ...(extra || {}) }); row.textContent = v ? 'Thanks for telling us.' : 'Thanks. We use this to improve the answers.'; });
      row.append(b);
    });
    log().append(row); scroll();
  }
  function offersRow(campaign) {
    if (!info) return;
    const row = el('div', { className: 'ask-choices' });
    if (info.coupons) { const b = el('button', { className: 'btn small brass', textContent: 'See banana coupons for this store' }); b.addEventListener('click', () => { event('offer_opened', { campaign: 'coupon' }); ctx.go('coupons'); }); row.append(b); }
    if (info.rewards) { const b = el('button', { className: 'btn small brass', textContent: 'My points and free banana' }); b.addEventListener('click', () => { event('offer_opened', { campaign: 'rewards' }); ctx.go('rewards'); }); row.append(b); }
    if (!row.children.length) return;
    event('offer_displayed', { campaign: campaign || (info.coupons ? 'coupon' : 'rewards') });
    log().append(row); scroll();
  }
  function supportLinks() {
    const d = (info && info.destinations || []).filter((x) => x.kind === 'support');
    if (!d.length) return;
    const row = el('div', { className: 'ask-choices' });
    d.forEach((x) => { const a = el('a', { className: 'btn small', href: x.url, target: x.url.startsWith('mailto:') ? '_self' : '_blank', rel: 'noopener', textContent: x.label }); a.addEventListener('click', () => event('link_click', { destination_id: x.id })); row.append(a); });
    const r = el('button', { className: 'btn small', textContent: 'Report a banana issue' }); r.addEventListener('click', () => { me('Report a banana issue'); report(); }); row.append(r);
    log().append(row); scroll();
  }
  const approved = (cat, n) => ((info && info[cat]) || []).find((x) => Number(x.stage) === Number(n));

  // ---------- open ----------
  async function open() {
    session = session || uuid();
    log().textContent = ''; history = [];
    $('ask-demo').hidden = true;
    try { const { data } = await db.rpc('ask_context', { p_device: state.deviceId || null, p_store: storeId() }); info = data || null; } catch (e) { info = null; }
    if (info && info.on === false) { bot(el('p', { textContent: 'Ask MyBanana is turned off right now. Please check back later.' })); setInput(false); return; }
    setInput(true);
    event('opened');
    bot(el('p', { textContent: 'Hi! What would you like help with today?' }));
    quick();
  }
  function quick() {
    const row = el('div', { className: 'ask-choices' });
    [['choose', 'Help me choose'], ['store', 'How should I store them?'], ['make', 'What can I make?'], ['report', 'Report a banana issue']].forEach(([k, t]) => {
      const b = el('button', { className: 'btn small', textContent: t });
      b.addEventListener('click', () => { me(t); ({ choose, store: storeHelp, make, report })[k](); });
      row.append(b);
    });
    log().append(row); scroll();
  }
  function setInput(on) { $('ask-input').disabled = !on; $('ask-send').disabled = !on; }

  // ---------- Help me choose ----------
  function choose() {
    bot(el('p', { textContent: 'When do you plan to eat them?' }));
    choices(PLAN, (plan) => {
      bot(el('p', { textContent: 'How will you use them?' }));
      choices(USE, (use) => {
        if (plan === 'today' && (use === 'fresh' || use === 'lunches')) {
          bot(el('p', { textContent: 'Do you like them firmer, or softer and sweeter?' }));
          choices([['firm', 'Firmer'], ['soft', 'Softer and sweeter']], (t) => showRec(plan, use, t));
        } else showRec(plan, use, null);
      });
    });
  }
  function showRec(plan, use, texture) {
    const n = recommend(plan, use, texture), s = stage(n);
    const tip = approved('storage', n);
    const view = el('button', { className: 'btn small', textContent: 'View this stage' });
    view.addEventListener('click', () => { event('stage_viewed', { stage: n }); showStage(n); });
    bot([
      el('div', { className: 'ask-rec' }, [el('div', { className: 'swatch', style: 'width:64px;height:64px;background:' + s.fill, ariaHidden: 'true' }),
        el('div', {}, [el('span', { className: 'label', textContent: 'We suggest' }), el('h3', { style: 'margin:0', textContent: 'Stage ' + s.num + ': ' + s.name }), el('div', { className: 'small muted', textContent: s.desc })])]),
      el('p', { className: 'small', style: 'margin:0', textContent: WHY[n] }),
      tip ? el('p', { className: 'small', style: 'margin:0' }, [el('strong', { textContent: 'Storage tip: ' }), document.createTextNode(tip.answer)]) : '',
      el('p', { className: 'small muted', style: 'margin:0', textContent: 'Ripening time varies with temperature, storage and how ripe the fruit was to start, so we can\'t promise an exact ready day.' }),
      view], { card: true });
    event('recommendation', { stage: n, plan, use });
    helpful({ category: 'choosing', stage: n });
    offersRow('choose');
  }
  function showStage(n) {
    const s = stage(n), k = approved('stages', n);
    bot([el('div', { className: 'ask-rec' }, [el('div', { className: 'swatch', style: 'width:64px;height:64px;background:' + s.fill, ariaHidden: 'true' }),
      el('div', {}, [el('h3', { style: 'margin:0', textContent: 'Stage ' + s.num + ': ' + s.name }), el('div', { className: 'small muted', textContent: s.desc })])]),
      el('p', { className: 'small', style: 'margin:0', textContent: k ? k.answer : 'Good for: ' + s.uses.join(', ') + '.' })], { card: true });
  }
  const stagePick = (then) => choices(STAGES.map((s) => [s.num, 'Stage ' + s.num + ': ' + s.name]).concat([['scan', 'Not sure: scan them']]), (n) => { if (n === 'scan') { ctx.go(state.store ? 'eat' : 'store'); return; } then(Number(n)); });

  // ---------- storage and uses (approved content) ----------
  function storeHelp() {
    bot(el('p', { textContent: 'What stage are your bananas?' }));
    stagePick((n) => {
      const t = approved('storage', n);
      bot(el('p', { textContent: t ? t.answer : "I don't have a storage tip for that stage yet." }));
      helpful({ category: 'storage', stage: n });
    });
  }
  function make() {
    bot(el('p', { textContent: 'What stage are your bananas?' }));
    stagePick((n) => {
      const r = (info && info.recipes || []).find((x) => Number(x.stage) === n);
      const s = stage(n);
      bot(el('p', { textContent: r ? r.answer : 'At Stage ' + n + ' (' + s.name + '), they are good for: ' + s.uses.join(', ').toLowerCase() + '.' }));
      helpful({ category: 'recipes', stage: n });
    });
  }

  // ---------- report a banana issue (reviewed and confirmed before it is sent) ----------
  function report() {
    const r = { store_id: storeId(), store_from_qr: !!(storeId() && ctx.fromQR()), brand_id: '', category: '', description: '', photo: null, wants_reply: false, contact_name: '', contact: '' };
    const storeSel = el('select', {}, (storeId() ? [[storeId(), state.store.name]] : []).concat([['', 'Unknown store']]).map(([v, t]) => el('option', { value: v, textContent: t })));
    const brands = (info && info.brands) || [];
    const brandSel = el('select', {}, [['', 'Unknown (I am not sure)']].concat(brands.map((b) => [b.id, b.name])).map(([v, t]) => el('option', { value: v, textContent: t })));
    const catSel = el('select', {}, [['', 'Pick one']].concat(Object.entries(ISSUE)).map(([v, t]) => el('option', { value: v, textContent: t })));
    const desc = el('textarea', { rows: 3, maxLength: 1000, placeholder: 'Optional: what did you notice?' });
    const photoIn = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    const photoBtn = el('button', { className: 'btn small', textContent: 'Add a photo (optional)' }); photoBtn.addEventListener('click', () => photoIn.click());
    const photoLine = el('span', { className: 'small muted' });
    photoIn.addEventListener('change', async () => { const f = photoIn.files[0]; photoIn.value = ''; if (!f) return; r.photo = await shrink(f); photoLine.textContent = r.photo ? ' Photo added.' : ' Could not read that photo.'; });
    const reply = el('input', { type: 'checkbox' });
    const cname = el('input', { type: 'text', maxLength: 80, placeholder: 'Your name', autocomplete: 'name' });
    const contact = el('input', { type: 'text', maxLength: 160, placeholder: 'Email or phone', autocomplete: 'email' });
    const contactBox = el('div', { className: 'stack', hidden: true }, [cname, contact]);
    reply.addEventListener('change', () => { contactBox.hidden = !reply.checked; });
    const who = el('p', { className: 'small muted', style: 'margin:0' });
    const sayWho = () => {
      const parts = [];
      if (storeSel.value) parts.push("the store chain's quality team");
      if (brandSel.value) parts.push("the brand's quality team");
      parts.push('My Banana');
      who.textContent = 'Who can see this report: ' + parts.join(', ').replace(/, ([^,]*)$/, ' and $1') + '. ' + (reply.checked ? 'Your contact details are shown only to them, so they can reply.' : 'No contact details are included.');
    };
    [storeSel, brandSel, reply].forEach((x) => x.addEventListener('change', sayWho)); sayWho();
    const next = el('button', { className: 'btn primary small', textContent: 'Review my report' });
    const form = bot([el('strong', { textContent: 'Report a banana issue' }),
      lab('Store', storeSel), lab('Brand on the sticker', brandSel), lab('What was wrong?', catSel), desc,
      el('div', {}, [photoBtn, photoIn, photoLine]),
      el('label', { className: 'opt' }, [reply, el('span', { textContent: 'I would like a reply' })]), contactBox, who, next], { card: true });
    next.addEventListener('click', () => {
      if (!catSel.value) { toast('Pick what was wrong.'); return; }
      if (reply.checked && !contact.value.trim()) { toast('Add an email or phone number for the reply, or untick "I would like a reply".'); return; }
      Object.assign(r, { store_id: storeSel.value || null, brand_id: brandSel.value || null, category: catSel.value, description: desc.value.trim(), wants_reply: reply.checked, contact_name: cname.value.trim(), contact: contact.value.trim() });
      if (!r.store_id) r.store_from_qr = false;
      form.querySelectorAll('input,select,textarea,button').forEach((x) => { x.disabled = true; });
      review(r, form);
    });
  }
  function lab(t, input) { return el('label', { className: 'stack', style: 'gap:4px' }, [el('span', { className: 'small muted', textContent: t }), input]); }
  function review(r, form) {
    const storeName = r.store_id ? state.store.name : 'Unknown store';
    const brandName = r.brand_id ? ((info.brands || []).find((b) => b.id === r.brand_id) || {}).name : 'Unknown';
    const send = el('button', { className: 'btn primary small', textContent: 'Confirm and send' });
    const edit = el('button', { className: 'btn small', textContent: 'Edit' });
    const card = bot([el('strong', { textContent: 'Please check your report' }),
      el('div', { className: 'small' }, [['Store', storeName], ['Brand', brandName], ['Problem', ISSUE[r.category]], ['Description', r.description || '(none)'],
        ['Photo', r.photo ? 'Included' : 'None'], ['Reply', r.wants_reply ? 'Yes, to ' + [r.contact_name, r.contact].filter(Boolean).join(', ') : 'No reply needed']]
        .map(([k, v]) => el('div', {}, [el('strong', { textContent: k + ': ' }), document.createTextNode(v)]))),
      el('div', { className: 'ask-choices' }, [send, edit])], { card: true });
    edit.addEventListener('click', () => { card.remove(); form.querySelectorAll('input,select,textarea,button').forEach((x) => { x.disabled = false; }); });
    send.addEventListener('click', async () => {
      send.disabled = edit.disabled = true; send.textContent = 'Sending…';
      let path = null;
      if (r.photo) {
        path = 'ask/' + session + '/' + uuid() + '.jpg';
        const up = await db.storage.from('ask-photos').upload(path, r.photo, { contentType: 'image/jpeg', upsert: false });
        if (up.error) path = null;
      }
      let res = null;
      try { const { data, error } = await db.rpc('ask_report', { p_session: session, p_device: state.deviceId || null, p: { ...r, photo: path, confirmed: true } }); if (error) throw error; res = data; } catch (e) { res = null; }
      if (!res || !res.ok) {
        send.disabled = edit.disabled = false; send.textContent = 'Try again';
        bot(el('p', { textContent: (res && res.message) || "Your report wasn't sent. Check your connection and tap Try again." }));
        return;
      }
      card.querySelector('.ask-choices').remove();
      bot(el('p', { textContent: 'Thank you. Your feedback has been recorded.' + (r.photo && !path ? ' The photo could not be uploaded, so the report was saved without it.' : '') }));
    });
  }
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

  // ---------- typed questions ----------
  async function ask(q) {
    if (busy || !q) return;
    busy = true; lastQ = q; setInput(false);
    me(q);
    const wait = bot(el('p', { className: 'muted', textContent: 'Thinking…' }));
    let res = null;
    try {
      const { data, error } = await db.functions.invoke('ask-mybanana', { body: { session_id: session, device_id: state.deviceId || null, store_id: storeId(), question: q, history } });
      if (error) throw error;
      res = data;
    } catch (e) { res = null; }
    wait.remove(); busy = false; setInput(true);
    if (!res || !res.ok) {
      const retry = el('button', { className: 'btn small', textContent: 'Try again' });
      retry.addEventListener('click', () => { retry.disabled = true; log().lastElementChild.remove(); log().lastElementChild.remove(); ask(lastQ); });
      bot([el('p', { style: 'margin:0', textContent: (res && res.message) || "Sorry, I couldn't connect just now. Check your connection and try again." }), retry]);
      return;
    }
    if (res.demo) $('ask-demo').hidden = false;
    bot([el('span', { className: 'label', textContent: res.demo ? 'Demo answer (not live AI)' : 'AI answer' }), el('p', { style: 'margin:0;white-space:pre-line', textContent: res.answer })]);
    history.push({ role: 'user', text: q }, { role: 'assistant', text: res.answer }); history = history.slice(-6);
    if (res.offers) offersRow('question');
    if (!res.answered) supportLinks();
    helpful({ category: res.category });
  }
  $('ask-form').addEventListener('submit', (e) => { e.preventDefault(); const q = $('ask-input').value.trim(); $('ask-input').value = ''; ask(q); });

  return { open };
}
