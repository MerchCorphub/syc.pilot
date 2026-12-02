// My Banana: the store's Coupons tab (sign-in required). Banana coupons that bring shoppers in.
// The store sets its coupon amount and minimum purchase, releases coupons, and redeems them at the register.
// It pays only for redeemed coupons, out of its setup credit first. All rules live in the database functions.

const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
const money = (v) => '$' + Number(v || 0).toFixed(2);
const day = (iso) => (iso ? new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const monthStart = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
const monthName = (ymd) => new Date(ymd + 'T12:00:00').toLocaleDateString([], { month: 'long', year: 'numeric' });
const STATUS = { claimed: ['Claimed', 'navy'], redeemed: ['Redeemed', 'ok'], expired: ['Expired', ''], voided: ['Voided', 'bad'] };
const KIND = { setup_payment: 'Setup payment (credit)', payment: 'Payment', minimum_topup: 'Monthly minimum', adjustment: 'Adjustment' };

export async function couponsTab(db, store, view, toast, reopen) {
  const month = sessionStorage.getItem('mb.coupon.month') || monthStart(new Date());
  const { data: d, error } = await db.rpc('store_coupon_summary', { p_store: store.id, p_month: month });
  if (error || !d) { view.append(el('div', { className: 'note err', textContent: 'Could not load coupons. Check your connection and try again.' })); return; }
  const s = d.store, manager = d.role === 'manager' || d.role === 'admin';
  const inPilot = s.pilot_ends && new Date().toISOString().slice(0, 10) <= s.pilot_ends;

  // header with month picker
  const months = [];
  for (let i = 0; i < 6; i++) { const t = new Date(); t.setDate(1); t.setMonth(t.getMonth() - i); months.push(monthStart(t)); }
  const pick = el('select', { ariaLabel: 'Month', style: 'width:auto' }, months.map((m) => el('option', { value: m, textContent: monthName(m), selected: m === d.month })));
  pick.addEventListener('change', () => { sessionStorage.setItem('mb.coupon.month', pick.value); reopen(); });
  view.append(el('div', { className: 'head' }, [
    el('div', { className: 'stack' }, [el('h1', { textContent: 'Banana coupons' }),
      el('p', { className: 'muted', style: 'margin:0', textContent: 'Shoppers claim your coupons in My Banana and use them at your register with a ' + money(s.min_purchase) + ' purchase. You pay ' + money(s.fee) + ' only when a coupon is redeemed.' })]),
    el('div', { className: 'tools' }, [pick])]));
  if (!s.coupons_on) view.append(el('div', { className: 'note warn', textContent: 'Coupons are not switched on for your store yet. My Banana switches them on once your setup is done.' }));

  // numbers
  const bal = Number(d.balance || 0);
  const tile = (label, fig, line) => el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: label }), el('span', { className: 'fig', textContent: fig }), el('span', { className: 'small muted', textContent: line })]);
  view.append(el('div', { className: 'tiles' }, [
    tile('Coupons left now', String(d.left), 'Shoppers can claim these'),
    tile('Redeemed', String(d.redeemed), d.claimed + ' claimed in ' + monthName(d.month)),
    tile('Shopper spend', money(d.shopper_spend), 'From redeemed coupons'),
    tile('Banana discounts', money(d.discounts), 'Given at your register'),
    tile('Coupon charges', money(d.charges), d.topup > 0 ? '+ ' + money(d.topup) + ' monthly minimum' : money(s.fee) + ' per redeemed coupon'),
    tile(bal >= 0 ? 'Credit left' : 'Amount due', money(Math.abs(bal)), bal >= 0 ? 'Used before anything is billed' : 'Charges beyond your credit'),
  ]));

  // redeem
  const code = el('input', { type: 'text', id: 'r-code', maxLength: 14, placeholder: 'BN-1234-ABCD', autocapitalize: 'characters', autocomplete: 'off', style: 'text-transform:uppercase' });
  const total = el('input', { type: 'number', id: 'r-total', min: '0', step: '0.01', inputMode: 'decimal', placeholder: money(s.min_purchase).slice(1) });
  const rMsg = el('div', { className: 'note', hidden: true });
  const rBtn = el('button', { className: 'btn primary', textContent: 'Redeem coupon' });
  rBtn.addEventListener('click', async () => {
    rMsg.hidden = true;
    if (!code.value.trim()) { rMsg.className = 'note err'; rMsg.textContent = 'Enter the coupon code from the shopper\'s phone.'; rMsg.hidden = false; return; }
    if (!total.value) { rMsg.className = 'note err'; rMsg.textContent = 'Enter the purchase total before the coupon.'; rMsg.hidden = false; return; }
    rBtn.disabled = true;
    const { data: r, error: e } = await db.rpc('store_coupon_redeem', { p_store: store.id, p_code: code.value.trim(), p_basket: Number(total.value) });
    rBtn.disabled = false;
    rMsg.className = 'note ' + (!e && r && r.ok ? 'ok' : 'err');
    rMsg.textContent = e ? 'Could not redeem right now. Check your connection.' : r.message;
    rMsg.hidden = false;
    if (!e && r && r.ok) { code.value = ''; total.value = ''; setTimeout(reopen, 2500); }
  });
  const fld = (label, input, hint) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input].concat(hint ? [el('span', { className: 'small muted', textContent: hint })] : []));
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Redeem at the register' }),
    el('ol', { style: 'margin:0;padding-left:20px' }, [
      el('li', { textContent: 'Ring up the bananas the usual way (PLU or your markdown code).' }),
      el('li', { textContent: 'Check the purchase is at least ' + money(s.min_purchase) + ' before the coupon.' }),
      el('li', { textContent: 'Enter the code and total here, then take the coupon off as a discount line.' })]),
    el('div', { className: 'grid-form' }, [fld('Coupon code', code), fld('Purchase total before coupon', total)]),
    el('div', { className: 'acts' }, [rBtn]), rMsg,
    el('p', { className: 'small muted', style: 'margin:0', textContent: s.pin_set ? 'Cashiers without a login can also redeem on the shopper\'s phone with your store PIN.' : 'Set a store PIN below so cashiers without a login can redeem on the shopper\'s phone.' })]));

  // share link and QR sign: how shoppers find this store's coupon
  view.append(await shareCard(db, store, s, toast));

  // release coupons (managers)
  if (manager) {
    const qty = el('input', { type: 'number', id: 'c-qty', min: '1', max: '1000', step: '1', value: '10', inputMode: 'numeric' });
    const note = el('input', { type: 'text', id: 'c-note', maxLength: 120, placeholder: 'Overripe bunches, extra stock, slow day' });
    const add = el('button', { className: 'btn primary', textContent: 'Add coupons', disabled: !s.coupons_on });
    add.addEventListener('click', async () => {
      const n = Math.round(Number(qty.value));
      if (!n || n < 1 || n > 1000) return toast('Add between 1 and 1,000 coupons at a time.');
      add.disabled = true;
      const { data: r, error: e } = await db.rpc('store_release_coupons', { p_store: store.id, p_quantity: n, p_note: note.value });
      add.disabled = false;
      if (e || !r || !r.ok) return toast(e ? 'Could not add coupons right now.' : r.message);
      toast(n + ' coupons added. ' + r.left + ' are now available to shoppers.', true); reopen();
    });
    view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Add coupons' }),
      el('p', { className: 'muted', style: 'margin:0', textContent: 'Add as many as you want, whenever you want. Your store shows on the My Banana coupon list while you have coupons left. A claimed coupon that expires unused goes back to your count.' }),
      el('div', { className: 'grid-form' }, [fld('How many', qty), fld('Note for your records (optional)', note)]),
      el('div', { className: 'acts' }, [add])]));
  }

  // terms
  const amt = el('input', { type: 'number', id: 't-amt', min: '0.01', max: '20', step: '0.01', value: Number(s.amount).toFixed(2), disabled: !manager });
  const min = el('input', { type: 'number', id: 't-min', min: '10', step: '0.01', value: Number(s.min_purchase).toFixed(2), disabled: !manager });
  const days = el('select', { id: 't-days', disabled: !manager }, [1, 2, 3, 4, 5, 6, 7].map((n) => el('option', { value: n, selected: n === Number(s.valid_days), textContent: n === 1 ? 'Same day only' : 'Through day ' + n })));
  const feeLine = el('p', { className: 'small muted', style: 'margin:0' });
  const showFee = () => { const m = Number(min.value || 0); feeLine.textContent = 'Our charge per redeemed coupon: ' + money(Math.round(m * Number(s.fee_rate) * 100) / 100) + ' (' + Math.round(Number(s.fee_rate) * 100) + '% of your minimum purchase). The minimum can\'t be lower than $10.'; };
  min.addEventListener('input', showFee); showFee();
  const termKids = [el('h2', { textContent: 'Your coupon terms' }),
    el('div', { className: 'grid-form' }, [fld('Coupon amount off bananas', amt, 'Up to the price of the bananas'), fld('Minimum purchase', min), fld('A claimed coupon is good', days)]), feeLine];
  if (manager) {
    const saveT = el('button', { className: 'btn', textContent: 'Save terms' });
    saveT.addEventListener('click', async () => {
      const { data: r, error: e } = await db.rpc('store_set_coupon_terms', { p_store: store.id, p_amount: Number(amt.value), p_min: Number(min.value), p_valid_days: Number(days.value) });
      if (e || !r || !r.ok) return toast(e ? 'Could not save the terms.' : r.message);
      toast('Terms saved. New coupons use them; coupons already claimed keep their terms.', true); reopen();
    });
    termKids.push(el('div', { className: 'acts' }, [saveT]));
  } else termKids.push(el('p', { className: 'small muted', style: 'margin:0', textContent: 'Only a store manager can change the terms.' }));
  view.append(el('div', { className: 'card stack' }, termKids));

  // PIN (managers)
  if (manager) {
    const pin = el('input', { type: 'password', id: 'p-pin', inputMode: 'numeric', maxLength: 6, autocomplete: 'new-password', placeholder: '4 to 6 digits' });
    const setP = el('button', { className: 'btn', textContent: s.pin_set ? 'Change PIN' : 'Set PIN' });
    setP.addEventListener('click', async () => {
      const { data: r, error: e } = await db.rpc('store_set_coupon_pin', { p_store: store.id, p_pin: pin.value });
      if (e || !r || !r.ok) return toast(e ? 'Could not save the PIN.' : r.message);
      pin.value = ''; toast('Store PIN saved. Share it only with cashiers.', true); reopen();
    });
    view.append(el('div', { className: 'card stack' }, [el('div', { className: 'q-head' }, [el('h2', { textContent: 'Store PIN for cashiers' }), el('span', { className: 'chip ' + (s.pin_set ? 'ok' : ''), textContent: s.pin_set ? 'PIN set' : 'No PIN yet' })]),
      el('p', { className: 'muted', style: 'margin:0', textContent: 'A cashier types this PIN and the purchase total on the shopper\'s phone to mark the coupon used. Five wrong tries lock that coupon for 15 minutes.' }),
      el('div', { className: 'grid-form' }, [fld('New PIN', pin)]), el('div', { className: 'acts' }, [setP])]));
  }

  // billing
  const billKids = [el('h2', { textContent: 'Billing' }),
    el('p', { style: 'margin:0', textContent: s.pilot_ends
      ? (inPilot ? 'Pilot through ' + new Date(s.pilot_ends + 'T12:00:00').toLocaleDateString([], { dateStyle: 'medium' }) + ': no monthly fee. Coupon charges come off your setup credit.'
        : 'After the pilot: each month you pay the greater of ' + money(s.monthly_minimum) + ' or your coupon charges. Any credit left is used first.')
      : 'Coupon charges come off your setup credit first. My Banana will confirm your pilot dates.' })];
  const led = d.ledger || [];
  if (led.length) {
    const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Date', 'What', 'Amount'].map((x) => el('th', { textContent: x })))])]);
    const b = el('tbody'); t.append(b);
    led.forEach((l) => b.append(el('tr', {}, [el('td', { textContent: day(l.at) }), el('td', { textContent: (KIND[l.kind] || l.kind) + (l.note ? ' · ' + l.note : '') }), el('td', { textContent: (Number(l.amount) >= 0 ? '+' : '−') + money(Math.abs(l.amount)) })])));
    billKids.push(el('div', { className: 'scroll' }, [t]));
  }
  billKids.push(el('p', { className: 'small muted', style: 'margin:0', textContent: 'Coupon charges this month: ' + money(d.charges) + ' for ' + d.redeemed + ' redeemed coupons. Balance now: ' + (bal >= 0 ? money(bal) + ' credit' : money(-bal) + ' due') + '.' }));
  view.append(el('div', { className: 'card stack' }, billKids));

  // recent coupons
  const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Code', 'Claimed', 'Status', 'Purchase', 'Off', 'Charge', 'By'].map((x) => el('th', { textContent: x })))])]);
  const b = el('tbody'); t.append(b);
  (d.recent || []).forEach((k) => {
    const [label, cls] = STATUS[k.status] || [k.status, ''];
    b.append(el('tr', {}, [el('td', { style: 'font-family:ui-monospace,Menlo,Consolas,monospace;white-space:nowrap', textContent: k.code }), el('td', { textContent: when(k.claimed_at) }),
      el('td', {}, [el('span', { className: 'chip ' + cls, textContent: label })]),
      el('td', { textContent: k.basket_total != null ? money(k.basket_total) : '' }), el('td', { textContent: k.status === 'redeemed' ? money(k.amount) : '' }),
      el('td', { textContent: k.status === 'redeemed' ? money(k.fee) : '' }), el('td', { className: 'small', textContent: k.redeemed_by_email || (k.status === 'redeemed' ? 'Cashier PIN' : '') })]));
  });
  if (!(d.recent || []).length) b.append(el('tr', {}, [el('td', { colSpan: 7, className: 'muted', textContent: 'No coupons claimed yet.' })]));
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Recent coupons' }), el('div', { className: 'scroll' }, [t])]));
}

// ---------- share link and printable QR sign ----------
const SITE = 'https://mybanana.app/';
let qrLib = null;
async function qrDataUrl(text, px) {
  if (!qrLib) qrLib = (await import('./vendor/qrcode.mjs')).default;
  const q = qrLib(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), quiet = 4, scale = Math.max(4, Math.floor(px / (n + quiet * 2)));
  const c = document.createElement('canvas'); c.width = c.height = (n + quiet * 2) * scale;
  const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000000';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (q.isDark(r, col)) g.fillRect((col + quiet) * scale, (r + quiet) * scale, scale, scale);
  return c.toDataURL('image/png');
}
const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
async function shareCard(db, store, s, toast) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Help shoppers find your coupon' })]);
  const { data: code } = await db.rpc('store_coupon_link', { p_store: store.id });
  if (!code) { card.append(el('p', { className: 'muted', textContent: 'Your coupon link is not ready yet.' })); return card; }
  const link = SITE + '?c=' + code;
  const qr = await qrDataUrl(link, 360);
  const copy = el('button', { className: 'btn', textContent: 'Copy link' });
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copied. Paste it in your posts, texts and flyers.', true); }
    catch (e) { toast('Could not copy. Press and hold the link to copy it.'); }
  });
  const sign = el('button', { className: 'btn primary', textContent: 'Print the banana display sign' });
  sign.addEventListener('click', () => {
    const w = window.open('', '_blank');
    if (!w) return toast('Allow pop-ups for this page to print the sign.');
    const offer = '$' + Number(s.amount).toFixed(2) + ' off bananas';
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Banana coupon sign: ' + esc(store.name) + '</title><style>' +
      '@page{size:letter;margin:.5in}body{font-family:Arial,Helvetica,sans-serif;color:#1b2a4e;text-align:center;margin:0}' +
      '.sign{border:6px solid #f5c400;border-radius:18px;padding:.45in .4in;max-width:6.5in;margin:0 auto}' +
      'h1{font-size:44px;line-height:1.05;margin:0 0 10px}.offer{font-size:30px;font-weight:700;margin:0}.min{font-size:20px;margin:6px 0 18px}' +
      'img{width:3.2in;height:3.2in}.scan{font-size:24px;font-weight:700;margin:10px 0 4px}.url{font-size:16px;margin:0}.fine{font-size:12px;color:#555;margin-top:16px}' +
      '</style></head><body><div class="sign"><h1>Banana coupon</h1><p class="offer">' + esc(offer) + '</p><p class="min">with a $' + Number(s.min_purchase).toFixed(2) + ' purchase at ' + esc(store.name) + '</p>' +
      '<img src="' + qr + '" alt="QR code"><p class="scan">Scan with your phone camera</p><p class="url">' + esc(link.replace('https://', '')) + '</p>' +
      '<p class="fine">While coupons last. One per phone each week. Show the coupon at the register. Not exchangeable for cash.</p></div>' +
      '<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>');
    w.document.close();
  });
  card.append(
    el('p', { className: 'muted', style: 'margin:0', textContent: 'Put the QR sign on your banana display, and share your link anywhere shoppers see you: Facebook, flyers, texts, receipts. It opens My Banana straight to your coupon.' }),
    el('div', { className: 'cols', style: 'align-items:center' }, [
      el('img', { src: qr, alt: 'QR code for your coupon link', style: 'width:180px;height:180px;flex:0 0 180px;border:1px solid var(--line);border-radius:6px' }),
      el('div', { className: 'stack' }, [el('span', { className: 'label', textContent: 'Your coupon link' }),
        el('a', { href: link, target: '_blank', rel: 'noopener', textContent: link, style: 'word-break:break-all;font-weight:600' }),
        el('div', { className: 'acts' }, [sign, copy])])]));
  return card;
}
