// My Banana admin: banana coupons. Switch coupons on per store, set pilot dates, the rate and the monthly minimum,
// record the setup payment and other payments, close months after the pilot, and see each store's statement.

const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
const money = (v) => '$' + Number(v || 0).toFixed(2);
const monthStart = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
const monthName = (ymd) => new Date(ymd + 'T12:00:00').toLocaleDateString([], { month: 'long', year: 'numeric' });
const KIND = { setup_payment: 'Setup payment', payment: 'Payment', minimum_topup: 'Monthly minimum', adjustment: 'Adjustment' };

export async function couponsAdminTab(db, view, toast, reopen) {
  view.append(el('div', { className: 'stack' }, [el('h1', { textContent: 'Banana coupons' }),
    el('p', { className: 'muted', textContent: 'Stores pay only for redeemed coupons (the rate times their minimum purchase). The setup payment is held as credit. After the pilot, each month a store pays the greater of its monthly minimum or its coupon charges: close each month below to post the difference.' })]));
  const { data: stores, error } = await db.from('stores').select('id,name,city,state,active,coupons_on,coupon_amount,coupon_min_purchase,coupon_fee_rate,coupon_pilot_starts,coupon_pilot_ends,coupon_monthly_minimum,coupon_link,lat,lng').order('name');
  if (error) { view.append(el('div', { className: 'note err', textContent: 'Could not load stores.' })); return; }

  const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Store', 'Coupons on', 'Pilot starts', 'Pilot ends', 'Rate %', 'Monthly minimum', 'Location (lat, lng)', 'Store terms', ''].map((x) => el('th', { textContent: x })))])]);
  const b = el('tbody'); t.append(b);
  const detail = el('div', { className: 'stack' });
  (stores || []).forEach((s) => {
    const on = el('input', { type: 'checkbox', checked: s.coupons_on, ariaLabel: 'Coupons on for ' + s.name });
    const ps = el('input', { type: 'date', value: s.coupon_pilot_starts || '', ariaLabel: 'Pilot start for ' + s.name });
    const pe = el('input', { type: 'date', value: s.coupon_pilot_ends || '', ariaLabel: 'Pilot end for ' + s.name });
    const rate = el('input', { type: 'number', min: '0', max: '100', step: '0.5', value: String(Math.round(Number(s.coupon_fee_rate) * 1000) / 10), style: 'width:80px', ariaLabel: 'Rate for ' + s.name });
    const mm = el('input', { type: 'number', min: '0', step: '1', value: Number(s.coupon_monthly_minimum).toFixed(0), style: 'width:100px', ariaLabel: 'Monthly minimum for ' + s.name });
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
      toast(s.name + ' saved.', true);
    });
    const open = el('button', { className: 'btn small', textContent: 'Statement' });
    open.addEventListener('click', () => drawDetail(s));
    b.append(el('tr', {}, [el('td', {}, [el('strong', { textContent: s.name }), el('div', { className: 'small muted', textContent: [s.city, s.state].filter(Boolean).join(', ') + (s.active ? '' : ' · inactive') }), el('div', { className: 'small', textContent: 'mybanana.app/?c=' + s.coupon_link })]),
      el('td', {}, [on]), el('td', {}, [ps]), el('td', {}, [pe]), el('td', {}, [rate]), el('td', {}, [mm]), el('td', {}, [loc]),
      el('td', { className: 'small', textContent: money(s.coupon_amount) + ' off with ' + money(s.coupon_min_purchase) }),
      el('td', {}, [el('div', { className: 'acts' }, [save, open])])]));
  });
  if (!(stores || []).length) b.append(el('tr', {}, [el('td', { colSpan: 9, className: 'muted', textContent: 'No stores yet. Add them under Stores.' })]));
  view.append(el('div', { className: 'card' }, [el('div', { className: 'scroll' }, [t])]), detail);

  async function drawDetail(s, month) {
    detail.textContent = '';
    const m = month || monthStart(new Date());
    const { data: d, error: e } = await db.rpc('store_coupon_summary', { p_store: s.id, p_month: m });
    if (e || !d) { detail.append(el('div', { className: 'note err', textContent: 'Could not load the statement.' })); return; }
    const months = [];
    for (let i = 0; i < 12; i++) { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() - i); months.push(monthStart(x)); }
    const pick = el('select', { style: 'width:auto', ariaLabel: 'Month' }, months.map((x) => el('option', { value: x, textContent: monthName(x), selected: x === d.month })));
    pick.addEventListener('change', () => drawDetail(s, pick.value));
    const bal = Number(d.balance || 0);
    const owed = Math.max(0, -Number(d.balance_at_month_start || 0) - 0);
    const rows = [
      ['Coupons released', String(d.released)], ['Coupons claimed', String(d.claimed)], ['Coupons redeemed', String(d.redeemed)],
      ['Shopper spend (redeemed)', money(d.shopper_spend)], ['Banana discounts given by the store', money(d.discounts)],
      ['Coupon charges', money(d.charges)], ['Monthly minimum top-up', money(d.topup)],
      ['Credit at start of month', Number(d.balance_at_month_start) >= 0 ? money(d.balance_at_month_start) : '−' + money(owed)],
      ['Balance now', bal >= 0 ? money(bal) + ' credit' : money(-bal) + ' due'],
    ];
    const st = el('table', {}, [el('tbody', {}, rows.map(([k, v]) => el('tr', {}, [el('td', { textContent: k }), el('td', { style: 'text-align:right;font-variant-numeric:tabular-nums', textContent: v })])))]);

    // record a payment or adjustment
    const kind = el('select', { style: 'width:auto' }, [['setup_payment', 'Setup payment (adds credit)'], ['payment', 'Payment received'], ['adjustment', 'Adjustment (+ credit / − charge)']].map(([v, x]) => el('option', { value: v, textContent: x })));
    const amt = el('input', { type: 'number', step: '0.01', placeholder: '500.00', style: 'width:120px', ariaLabel: 'Amount' });
    const note = el('input', { type: 'text', maxLength: 200, placeholder: 'Check #, invoice #, reason', ariaLabel: 'Note' });
    const add = el('button', { className: 'btn small', textContent: 'Record' });
    add.addEventListener('click', async () => {
      const a = Number(amt.value);
      if (!a) return toast('Enter an amount.');
      if (kind.value !== 'adjustment' && a < 0) return toast('Payments are positive amounts.');
      const { error: er } = await db.from('coupon_ledger').insert({ store_id: s.id, kind: kind.value, amount: Math.round(a * 100) / 100, note: note.value.trim() || null });
      if (er) return toast('Could not record it.');
      toast('Recorded.', true); drawDetail(s, d.month);
    });
    const close = el('button', { className: 'btn small', textContent: 'Close ' + monthName(d.month) });
    close.addEventListener('click', async () => {
      const { data: r, error: er } = await db.rpc('admin_close_coupon_month', { p_store: s.id, p_month: d.month });
      if (er || !r) return toast('Could not close the month.');
      toast(r.message, r.ok); if (r.ok) drawDetail(s, d.month);
    });
    const led = el('table', {}, [el('thead', {}, [el('tr', {}, ['Date', 'What', 'Amount', 'Note'].map((x) => el('th', { textContent: x })))])]);
    const lb = el('tbody'); led.append(lb);
    (d.ledger || []).forEach((l) => lb.append(el('tr', {}, [el('td', { textContent: new Date(l.at).toLocaleDateString() }), el('td', { textContent: (KIND[l.kind] || l.kind) + (l.period ? ' · ' + monthName(l.period) : '') }),
      el('td', { textContent: (Number(l.amount) >= 0 ? '+' : '−') + money(Math.abs(l.amount)) }), el('td', { className: 'small', textContent: l.note || '' })])));
    if (!(d.ledger || []).length) lb.append(el('tr', {}, [el('td', { colSpan: 4, className: 'muted', textContent: 'No payments or adjustments yet. Coupon charges are counted above.' })]));
    const print = el('button', { className: 'btn small', textContent: 'Print or save as PDF' });
    print.addEventListener('click', () => window.print());
    detail.append(el('div', { className: 'card stack' }, [
      el('div', { className: 'head' }, [el('h2', { textContent: s.name + ': ' + monthName(d.month) }), el('div', { className: 'tools' }, [pick, print])]),
      el('p', { className: 'small muted', style: 'margin:0', textContent: (s.coupon_pilot_ends ? 'Pilot ' + (s.coupon_pilot_starts || '…') + ' to ' + s.coupon_pilot_ends + '. ' : 'No pilot dates set. ') +
        'Rate ' + Math.round(Number(s.coupon_fee_rate) * 1000) / 10 + '% of the minimum purchase, ' + money(d.store.fee) + ' per redeemed coupon now. Monthly minimum after the pilot ' + money(s.coupon_monthly_minimum) + '.' }),
      el('div', { className: 'scroll' }, [st]),
      el('div', { className: 'acts' }, [close]),
      el('h2', { textContent: 'Payments and adjustments' }),
      el('div', { className: 'tools' }, [kind, amt, note, add]),
      el('div', { className: 'scroll' }, [led])]));
    detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
