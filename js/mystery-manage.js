// Mystery shopping, manager side: used by a brand's partner page (for example Chiquita) and by My Banana admin.
// Add mystery shoppers, assign store visits, and review findings. Findings are seen by the brand and admin only.
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const ISSUES = { bruising: 'Bruising', scarring: 'Scarring or marks', split: 'Split peels', crown: 'Crown rot or mold', over_ripe: 'Too many overripe', under_ripe: 'Too green for the day', damaged_hands: 'Broken or loose hands', none: 'No problems seen' };
const FULL = { full: 'Full', half: 'About half full', low: 'Low, with gaps', empty: 'Empty or nearly empty' };
const STATUS = { assigned: 'To do', submitted: 'New findings', reviewed: 'Reviewed', cancelled: 'Cancelled' };
const STAGE = ['', 'Green', 'Firm Ready', 'Ripe Ready', 'Spotty'];
const yn = (v) => (v === true ? 'Yes' : v === false ? 'No' : '–');
const day = (iso) => (iso ? new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const money = (v, u) => (v == null ? '–' : '$' + Number(v).toFixed(2) + (u ? ' ' + (u === 'lb' ? 'per lb' : u === 'each' ? 'each' : 'per ' + u) : ''));
const field = (label, input) => el('label', { className: 'stack', style: 'gap:4px' }, [el('span', { className: 'small muted', textContent: label }), input]);

export async function mysteryManage(db, brand, box, toast) {
  box.textContent = '';
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Mystery shoppers for ' + brand.name }),
    el('p', { className: 'small muted', textContent: 'Add the people you hire, assign store visits, and review what they find. Findings are seen by ' + brand.name + ' and My Banana only; stores and retailers are not told. Mystery visits never count toward store reports or ratings. Pay your shoppers outside the app.' })]);
  box.append(card);
  const { data: d, error } = await db.rpc('mystery_manage', { p_brand: brand.id, p_days: 90 });
  if (error || !d) { card.append(el('div', { className: 'note err', textContent: 'Could not load mystery shopping.' })); return; }
  const redraw = () => mysteryManage(db, brand, box, toast);

  // shoppers
  const email = el('input', { type: 'email', placeholder: 'shopper@example.com', autocomplete: 'off' });
  const name = el('input', { type: 'text', placeholder: 'Name', maxLength: 80 });
  const add = el('button', { className: 'btn primary', textContent: 'Add mystery shopper' });
  add.addEventListener('click', async () => {
    const { data: r, error: e } = await db.rpc('mystery_add_shopper', { p_brand: brand.id, p_email: email.value, p_name: name.value });
    if (e || !r || !r.ok) return toast((r && r.message) || 'Could not add.');
    toast('Added. Ask them to create their account at mybanana.app/mystery/ with this email.', true); redraw();
  });
  const stb = el('tbody');
  d.shoppers.forEach((s) => {
    const t = el('button', { className: 'btn small', textContent: s.active ? 'Remove access' : 'Give access back' });
    t.addEventListener('click', async () => { const { error: e } = await db.rpc('mystery_set_active', { p_shopper: s.id, p_active: !s.active }); toast(e ? 'Could not change.' : 'Saved.', !e); redraw(); });
    stb.append(el('tr', {}, [el('td', { textContent: s.name || '' }), el('td', { textContent: s.email }), el('td', { textContent: !s.active ? 'No access' : s.signed_up ? 'Signed up' : 'Not signed up yet' }),
      el('td', { textContent: String(s.open) }), el('td', { textContent: String(s.done) }), el('td', {}, [t])]));
  });
  if (!d.shoppers.length) stb.append(el('tr', {}, [el('td', { colSpan: 6, className: 'muted', textContent: 'No mystery shoppers yet.' })]));
  card.append(el('h3', { textContent: 'Shoppers' }), el('div', { className: 'grid-form' }, [field('Email', email), field('Name', name), add]),
    el('p', { className: 'small muted', style: 'margin:0', textContent: 'Each shopper signs in at mybanana.app/mystery/ with the email you add here.' }),
    el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Name', 'Email', 'Status', 'Visits to do', 'Visits done', ''].map((x) => el('th', { textContent: x })))]), stb])]));

  // assign
  const active = d.shoppers.filter((s) => s.active);
  const who = el('select', {}, [el('option', { value: '', textContent: 'Pick a shopper' })].concat(active.map((s) => el('option', { value: s.id, textContent: s.name || s.email }))));
  const where = el('select', {}, [el('option', { value: '', textContent: 'Pick a store' })].concat(d.stores.map((s) => el('option', { value: s.id, textContent: [s.name, s.city, s.state].filter(Boolean).join(' · ') + (s.retailer ? ' (' + s.retailer + ')' : '') }))));
  const due = el('input', { type: 'date' });
  const ins = el('textarea', { rows: 2, maxLength: 600, placeholder: 'Optional: what to look at, best time to visit' });
  const assign = el('button', { className: 'btn primary', textContent: 'Assign visit' });
  assign.addEventListener('click', async () => {
    if (!who.value || !where.value) return toast('Pick a shopper and a store.');
    const { data: r, error: e } = await db.rpc('mystery_assign', { p_brand: brand.id, p_shopper: who.value, p_store: where.value, p_due: due.value || null, p_instructions: ins.value });
    if (e || !r || !r.ok) return toast((r && r.message) || 'Could not assign.');
    toast('Visit assigned. It shows on the shopper\'s list when they sign in.', true); redraw();
  });
  card.append(el('h3', { textContent: 'Assign a store visit' }), el('div', { className: 'grid-form' }, [field('Shopper', who), field('Store', where), field('Visit by', due)]), field('Instructions', ins), assign);

  // findings
  const visits = d.visits;
  const done = visits.filter((v) => v.status === 'submitted' || v.status === 'reviewed');
  const withIssues = done.filter((v) => ((v.checklist || {}).issues || []).some((i) => i !== 'none')).length;
  const priced = done.filter((v) => v.price != null && v.price_unit === 'lb');
  card.append(el('h3', { textContent: 'Findings (last 90 days)' }), el('div', { className: 'tiles' }, [
    tile('Visits done', done.length), tile('New, not reviewed', visits.filter((v) => v.status === 'submitted').length), tile('Visits to do', visits.filter((v) => v.status === 'assigned').length),
    tile('Visits with a problem', done.length ? Math.round(withIssues / done.length * 100) + '%' : '–'),
    tile('Avg shelf price per lb', priced.length ? '$' + (priced.reduce((t, v) => t + Number(v.price), 0) / priced.length).toFixed(2) : '–')]));
  const tools = el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' });
  const filt = el('select', { style: 'width:auto' }, [['open', 'New and to do'], ['all', 'All'], ['submitted', 'New findings'], ['reviewed', 'Reviewed'], ['assigned', 'To do']].map(([k, t]) => el('option', { value: k, textContent: t })));
  const csv = el('button', { className: 'btn small', textContent: 'Download CSV' });
  csv.addEventListener('click', () => download(brand.name, done));
  tools.append(filt, csv);
  const list = el('div', { className: 'stack' });
  card.append(tools, list);
  const draw = () => {
    list.textContent = '';
    const f = filt.value;
    const rows = visits.filter((v) => f === 'all' || (f === 'open' ? v.status === 'submitted' || v.status === 'assigned' : v.status === f));
    if (!rows.length) list.append(el('p', { className: 'muted', textContent: 'Nothing here.' }));
    rows.forEach((v) => list.append(visitCard(db, v, toast, redraw)));
  };
  filt.addEventListener('change', draw); draw();
}

function tile(label, fig) { return el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: label }), el('span', { className: 'fig', textContent: String(fig) })]); }

function visitCard(db, v, toast, redraw) {
  const head = el('div', { className: 'q-head' }, [el('strong', { textContent: v.store + (v.city ? ' · ' + v.city : '') }), el('span', { className: 'chip ' + (v.status === 'submitted' ? 'brass' : v.status === 'reviewed' ? 'ok' : ''), textContent: STATUS[v.status] })]);
  const kids = [head, el('div', { className: 'small muted', textContent: v.shopper + ' · ' + (v.submitted_at ? 'visited ' + day(v.visited_at || v.submitted_at) : 'assigned ' + day(v.assigned_at) + (v.due_by ? ', due ' + day(v.due_by + 'T12:00:00') : '')) })];
  if (v.instructions) kids.push(el('p', { className: 'small', style: 'margin:0', textContent: 'Instructions: ' + v.instructions }));
  if (v.status === 'assigned') {
    const c = el('button', { className: 'btn small', textContent: 'Cancel visit' });
    c.addEventListener('click', async () => { const { error: e } = await db.rpc('mystery_update_visit', { p_visit: v.id, p_action: 'cancel', p_note: null }); toast(e ? 'Could not cancel.' : 'Cancelled.', !e); redraw(); });
    kids.push(c);
    return el('div', { className: 'card stack', style: 'background:var(--surface-2, #faf8f2)' }, kids);
  }
  const ck = v.checklist || {};
  const counts = v.stage_counts || null, n = counts ? Object.values(counts).reduce((t, x) => t + Number(x), 0) : 0;
  const rows = [
    ['Display scan', v.leading_stage ? 'Mostly Stage ' + v.leading_stage + ' ' + STAGE[v.leading_stage] + (n ? ' (' + [1, 2, 3, 4].map((s) => s + ': ' + Math.round(Number(counts[s] || 0) / n * 100) + '%').join(', ') + ')' : '') : 'Not scanned'],
    ['Problems seen', (ck.issues || []).map((i) => ISSUES[i] || i).join(', ') || '–'],
    ['Display', (FULL[ck.fullness] || '–') + ' · sign up: ' + yn(ck.signage) + ' · clean: ' + yn(ck.display_clean)],
    ['Price', money(v.price, v.price_unit) + (v.on_sale ? ' · on sale ' + money(v.sale_price) : v.on_sale === false ? ' · not on sale' : '')],
    ['My Banana coupon sign', yn(v.coupon_sign)],
  ];
  if (v.offers_note) rows.push(['Other offers', v.offers_note]);
  if (v.note) rows.push(['Shopper note', v.note]);
  kids.push(el('div', { className: 'stack', style: 'gap:2px' }, rows.map(([k, t]) => el('div', { className: 'small' }, [el('strong', { textContent: k + ': ' }), document.createTextNode(t)]))));
  const ph = el('div', { className: 'photos' });
  (v.photos || []).concat(v.receipt ? [v.receipt] : []).forEach((p) => {
    const fig = el('figure', { style: 'margin:0' }, [el('div', { className: 'ph', textContent: 'Loading…' }), el('figcaption', { className: 'small muted', textContent: p === v.receipt ? 'Receipt' : '' })]);
    db.storage.from('mystery-photos').createSignedUrl(p, 3600).then(({ data: u }) => {
      if (u && u.signedUrl) fig.firstChild.replaceWith(el('a', { href: u.signedUrl, target: '_blank', rel: 'noopener' }, [el('img', { src: u.signedUrl, alt: p === v.receipt ? 'Receipt' : 'Display photo' })]));
      else fig.firstChild.textContent = 'Photo not available';
    });
    ph.append(fig);
  });
  kids.push(ph);
  if (v.review_note) kids.push(el('p', { className: 'small note', style: 'margin:0', textContent: 'Review note: ' + v.review_note }));
  const note = el('input', { type: 'text', maxLength: 600, placeholder: 'Review note (optional; the shopper sees it)' });
  const ok = el('button', { className: 'btn small primary', textContent: v.status === 'reviewed' ? 'Update review' : 'Mark reviewed' });
  ok.addEventListener('click', async () => { const { error: e } = await db.rpc('mystery_update_visit', { p_visit: v.id, p_action: 'review', p_note: note.value }); toast(e ? 'Could not save.' : 'Marked reviewed.', !e); redraw(); });
  const again = el('button', { className: 'btn small', textContent: 'Send back to the shopper' });
  again.addEventListener('click', async () => { if (!note.value.trim()) return toast('Write what to redo in the note first.'); const { error: e } = await db.rpc('mystery_update_visit', { p_visit: v.id, p_action: 'reopen', p_note: note.value }); toast(e ? 'Could not send back.' : 'Sent back to the shopper.', !e); redraw(); });
  kids.push(el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' }, [note, ok, again]));
  return el('div', { className: 'card stack' }, kids);
}

function download(brandName, rows) {
  const head = ['Store', 'City', 'Retailer', 'Shopper', 'Visited', 'Status', 'Leading stage', 'Problems', 'Display fullness', 'Sign up', 'Clean', 'Price', 'Unit', 'On sale', 'Sale price', 'Coupon sign', 'Other offers', 'Note', 'Review note'];
  const esc = (x) => { const s = x == null ? '' : String(x); return /^[=+\-@]/.test(s) ? "'" + s : /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [head].concat(rows.map((v) => { const c = v.checklist || {}; return [v.store, v.city, v.retailer, v.shopper, day(v.visited_at || v.submitted_at), STATUS[v.status], v.leading_stage, (c.issues || []).map((i) => ISSUES[i] || i).join('; '),
    FULL[c.fullness] || '', yn(c.signage), yn(c.display_clean), v.price, v.price_unit, yn(v.on_sale), v.sale_price, yn(v.coupon_sign), v.offers_note, v.note, v.review_note]; }));
  const url = URL.createObjectURL(new Blob(['﻿' + lines.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' }));
  const a = el('a', { href: url, download: 'mystery-shopping-' + brandName.replace(/\W+/g, '-').toLowerCase() + '-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove();
}
