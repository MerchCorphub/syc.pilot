// My Banana admin: banana coupons. Switch coupons on per store; set pilot dates, the rate, the monthly fee and the map
// location; record the $500 setup fee and payments; post the pilot and quarterly true-ups from each store's register report.

const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
const money = (v) => '$' + Number(v || 0).toFixed(2);
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const longDate = (s) => (s ? new Date(s + 'T12:00:00').toLocaleDateString([], { dateStyle: 'medium' }) : '');
const KIND = { setup_payment: 'Setup fee', payment: 'Payment', monthly_fees: 'Monthly fees', trueup_charge: 'True-up', adjustment: 'Adjustment', coupon_charge: 'Coupon charge', minimum_topup: 'Monthly minimum' };

export async function couponsAdminTab(db, view, toast) {
  view.append(el('div', { className: 'stack' }, [el('h1', { textContent: 'Banana coupons' }),
    el('p', { className: 'muted', textContent: 'Pilot: no monthly fee; the $500 setup fee is credited toward coupon charges; true-up at day 90 from the store\'s register report. After the pilot: the monthly fee covers that much in coupon charges, and each quarter you post a true-up for charges above it. Charges = redemptions on the register report x the rate (a % of the store\'s minimum purchase).' })]));
  const { data: stores, error } = await db.from('stores').select('id,name,city,state,active,coupons_on,coupon_amount,coupon_min_purchase,coupon_fee_rate,coupon_pilot_starts,coupon_pilot_ends,coupon_monthly_minimum,coupon_link,lat,lng,coupon_register_barcode').order('name');
  if (error) { view.append(el('div', { className: 'note err', textContent: 'Could not load stores.' })); return; }

  const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Store', 'Coupons on', 'Pilot starts', 'Pilot ends', 'Rate %', 'Monthly fee', 'Location (lat, lng)', 'Store setup', ''].map((x) => el('th', { textContent: x })))])]);
  const b = el('tbody'); t.append(b);
  const detail = el('div', { className: 'stack' });
  (stores || []).forEach((s) => {
    const on = el('input', { type: 'checkbox', checked: s.coupons_on, ariaLabel: 'Coupons on for ' + s.name });
    const ps = el('input', { type: 'date', value: s.coupon_pilot_starts || '', ariaLabel: 'Pilot start for ' + s.name });
    const pe = el('input', { type: 'date', value: s.coupon_pilot_ends || '', ariaLabel: 'Pilot end for ' + s.name });
    ps.addEventListener('change', () => { if (ps.value && !pe.value) pe.value = addDays(ps.value, 89); });
    const rate = el('input', { type: 'number', min: '0', max: '100', step: '0.5', value: String(Math.round(Number(s.coupon_fee_rate) * 1000) / 10), style: 'width:80px', ariaLabel: 'Rate for ' + s.name });
    const mm = el('input', { type: 'number', min: '0', step: '1', value: Number(s.coupon_monthly_minimum).toFixed(0), style: 'width:100px', ariaLabel: 'Monthly fee for ' + s.name });
    const loc = el('input', { type: 'text', value: s.lat != null && s.lng != null ? s.lat + ', ' + s.lng : '', placeholder: '33.6223, -84.3691', style: 'width:170px', ariaLabel: 'Map location for ' + s.name,
      title: 'In Google Maps, right-click the store and click the numbers at the top to copy them.' });
    const save = el('button', { className: 'btn small', textContent: 'Save' });
    save.addEventListener('click', async () => {
      if (ps.value && pe.value && pe.value < ps.value) return toast('The pilot end is before its start.');
      let lat = null, lng = null;
      if (loc.value.trim()) {
        const m = loc.value.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
        if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) return toast('Paste the location as two numbers, like 33.6223, -84.3691.');
        lat = Math.round(+m[1] * 1e6) / 1e6; lng = Math.round(+m[2] * 1e6) / 1e6;
      }
      const { error: e } = await db.from('stores').update({ coupons_on: on.checked, coupon_pilot_starts: ps.value || null, coupon_pilot_ends: pe.value || null,
        coupon_fee_rate: Math.max(0, Math.min(100, Number(rate.value || 0))) / 100, coupon_monthly_minimum: Math.max(0, Number(mm.value || 0)), lat, lng }).eq('id', s.id);
      if (e) return toast('Could not save ' + s.name + '.');
      Object.assign(s, { coupons_on: on.checked, coupon_pilot_starts: ps.value || null, coupon_pilot_ends: pe.value || null, coupon_fee_rate: Number(rate.value || 0) / 100, coupon_monthly_minimum: Number(mm.value || 0), lat, lng });
      toast(s.name + ' saved.', true);
    });
    const open = el('button', { className: 'btn small', textContent: 'Billing' });
    open.addEventListener('click', () => drawDetail(s));
    b.append(el('tr', {}, [el('td', {}, [el('strong', { textContent: s.name }), el('div', { className: 'small muted', textContent: [s.city, s.state].filter(Boolean).join(', ') + (s.active ? '' : ' · inactive') }), el('div', { className: 'small', textContent: 'mybanana.app/?c=' + s.coupon_link })]),
      el('td', {}, [on]), el('td', {}, [ps]), el('td', {}, [pe]), el('td', {}, [rate]), el('td', {}, [mm]), el('td', {}, [loc]),
      el('td', { className: 'small', textContent: money(s.coupon_amount) + ' off with ' + money(s.coupon_min_purchase) + (s.coupon_register_barcode ? ' · barcode set' : ' · no barcode yet') }),
      el('td', {}, [el('div', { className: 'acts' }, [save, open])])]));
  });
  if (!(stores || []).length) b.append(el('tr', {}, [el('td', { colSpan: 9, className: 'muted', textContent: 'No stores yet. Add them under Stores.' })]));
  view.append(el('div', { className: 'card' }, [el('div', { className: 'scroll' }, [t])]), detail);

  async function drawDetail(s) {
    detail.textContent = '';
    const { data: d, error: e } = await db.rpc('store_coupon_summary', { p_store: s.id, p_from: s.coupon_pilot_starts || null, p_to: null });
    if (e || !d) { detail.append(el('div', { className: 'note err', textContent: 'Could not load billing.' })); return; }
    const bal = Number(d.balance || 0);
    const tu = d.trueups || [];

    // suggest the next period: the pilot first, then 3-month quarters after it
    let kind = 'pilot', start = s.coupon_pilot_starts || '', end = s.coupon_pilot_ends || '';
    if (tu.length) { const last = tu[0]; kind = 'quarter'; start = addDays(last.period_end, 1); const q = new Date(start + 'T12:00:00'); q.setMonth(q.getMonth() + 3); q.setDate(q.getDate() - 1); end = ymd(q); }
    const kSel = el('select', { style: 'width:auto', ariaLabel: 'True-up type' }, [['pilot', 'Pilot (day 90)'], ['quarter', 'Quarter']].map(([v, x]) => el('option', { value: v, textContent: x, selected: v === kind })));
    const from = el('input', { type: 'date', value: start, ariaLabel: 'From' });
    const to = el('input', { type: 'date', value: end, ariaLabel: 'To' });
    const count = el('input', { type: 'number', min: '0', step: '1', placeholder: 'Redemptions', style: 'width:130px', ariaLabel: 'Redemptions on the register report' });
    const note = el('input', { type: 'text', maxLength: 200, placeholder: 'Report name or date', ariaLabel: 'Note' });
    const preview = el('p', { className: 'small', style: 'margin:0' });
    const fee = Math.round(Number(s.coupon_min_purchase) * Number(s.coupon_fee_rate) * 100) / 100;
    const showPreview = () => {
      const n = Math.round(Number(count.value || 0)); const charges = n * fee;
      if (!count.value) { preview.textContent = 'Rate now ' + money(fee) + ' per redemption.'; return; }
      if (kSel.value === 'pilot') preview.textContent = n + ' x ' + money(fee) + ' = ' + money(charges) + ', taken from the credit (' + money(Math.max(0, bal)) + ' now).';
      else { const covered = 3 * Number(s.coupon_monthly_minimum); preview.textContent = n + ' x ' + money(fee) + ' = ' + money(charges) + '. Monthly fees cover ' + money(covered) + '. Above that: ' + money(Math.max(0, charges - covered)) + '.'; }
    };
    [kSel, count].forEach((x) => x.addEventListener('input', showPreview)); showPreview();
    const post = el('button', { className: 'btn primary small', textContent: 'Post true-up' });
    post.addEventListener('click', async () => {
      if (!from.value || !to.value || count.value === '') return toast('Fill in the dates and the register report count.');
      if (!window.confirm('Post this true-up for ' + s.name + '? It adds the charges to the store\'s account.')) return;
      const { data: r, error: er } = await db.rpc('admin_coupon_trueup', { p_store: s.id, p_kind: kSel.value, p_start: from.value, p_end: to.value, p_register_count: Math.round(Number(count.value)), p_note: note.value });
      if (er || !r) return toast('Could not post the true-up.');
      toast(r.message + (r.ok ? ' App counts for the period: ' + r.app_unlocked + ' unlocked, ' + r.app_shown + ' shown at the register.' : ''), r.ok);
      if (r.ok) drawDetail(s);
    });

    // payments
    const pKind = el('select', { style: 'width:auto' }, [['setup_payment', 'Setup fee received ($500 credit)'], ['payment', 'Payment received'], ['adjustment', 'Adjustment (+ credit / − charge)']].map(([v, x]) => el('option', { value: v, textContent: x })));
    const pAmt = el('input', { type: 'number', step: '0.01', placeholder: '500.00', style: 'width:120px', ariaLabel: 'Amount' });
    const pNote = el('input', { type: 'text', maxLength: 200, placeholder: 'Check #, invoice #, reason', ariaLabel: 'Note' });
    const pAdd = el('button', { className: 'btn small', textContent: 'Record' });
    pAdd.addEventListener('click', async () => {
      const a = Number(pAmt.value);
      if (!a) return toast('Enter an amount.');
      if (pKind.value !== 'adjustment' && a < 0) return toast('Payments are positive amounts.');
      const { error: er } = await db.from('coupon_ledger').insert({ store_id: s.id, kind: pKind.value, amount: Math.round(a * 100) / 100, note: pNote.value.trim() || null });
      if (er) return toast('Could not record it.');
      toast('Recorded.', true); drawDetail(s);
    });

    const tt = el('table', {}, [el('thead', {}, [el('tr', {}, ['Period', 'Register report', 'Unlocked in app', 'Shown in app', 'Charges', 'Covered by fees', 'Billed'].map((x) => el('th', { textContent: x })))])]);
    const tb = el('tbody'); tt.append(tb);
    tu.forEach((u) => {
      const gap = u.register_count > u.app_shown * 1.2 + 5;
      tb.append(el('tr', {}, [el('td', { textContent: (u.kind === 'pilot' ? 'Pilot ' : 'Quarter ') + longDate(u.period_start) + ' – ' + longDate(u.period_end) }),
        el('td', {}, [String(u.register_count), gap ? el('span', { className: 'chip bad', style: 'margin-left:6px', textContent: 'Check' }) : '']),
        el('td', { textContent: String(u.app_unlocked) }), el('td', { textContent: String(u.app_shown) }), el('td', { textContent: money(u.charges) }), el('td', { textContent: money(u.covered) }), el('td', { textContent: money(u.billed) })]));
    });
    if (!tu.length) tb.append(el('tr', {}, [el('td', { colSpan: 7, className: 'muted', textContent: 'No true-ups yet.' })]));
    const lt = el('table', {}, [el('thead', {}, [el('tr', {}, ['Date', 'What', 'Amount', 'Note'].map((x) => el('th', { textContent: x })))])]);
    const lb = el('tbody'); lt.append(lb);
    (d.ledger || []).forEach((l) => lb.append(el('tr', {}, [el('td', { textContent: new Date(l.at).toLocaleDateString() }), el('td', { textContent: KIND[l.kind] || l.kind }),
      el('td', { textContent: (Number(l.amount) >= 0 ? '+' : '−') + money(Math.abs(l.amount)) }), el('td', { className: 'small', textContent: l.note || '' })])));
    if (!(d.ledger || []).length) lb.append(el('tr', {}, [el('td', { colSpan: 4, className: 'muted', textContent: 'Nothing recorded yet. Start with the $500 setup fee.' })]));
    const print = el('button', { className: 'btn small', textContent: 'Print or save as PDF' });
    print.addEventListener('click', () => window.print());

    detail.append(el('div', { className: 'card stack' }, [
      el('div', { className: 'head' }, [el('h2', { textContent: s.name + ': billing' }), el('div', { className: 'tools' }, [print])]),
      el('div', { className: 'tiles' }, [
        el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: bal >= 0 ? 'Credit left' : 'Amount due' }), el('span', { className: 'fig', textContent: money(Math.abs(bal)) })]),
        el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: 'Unlocked since pilot start' }), el('span', { className: 'fig', textContent: String(d.unlocked) })]),
        el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: 'Shown at register since pilot start' }), el('span', { className: 'fig', textContent: String(d.shown) })])]),
      el('h3', { textContent: 'Post a true-up from the register report' }),
      el('div', { className: 'tools' }, [kSel, from, to, count, note, post]), preview,
      el('p', { className: 'small muted', style: 'margin:0', textContent: 'A "Check" mark means the register report is well above the coupons shown in the app. Ask the store how the extra redemptions happened before you bill.' }),
      el('div', { className: 'scroll' }, [tt]),
      el('h3', { textContent: 'Payments and account' }),
      el('div', { className: 'tools' }, [pKind, pAmt, pNote, pAdd]),
      el('div', { className: 'scroll' }, [lt])]));
    detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
