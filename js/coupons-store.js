// My Banana: the store's Coupons tab (sign-in required). Banana coupons that bring shoppers in.
// Shoppers unlock a coupon by scanning the sign at the banana display, then scan the sign by the register to show the
// store's own register barcode, which the cashier scans like any store coupon. Billing comes from the store's register
// report: redemptions x the rate. All rules live in the database functions.
import { barcodeSvg, checkDigitOk } from './barcode.js';
import { redeemCard } from './redeem-store.js';

const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
const money = (v) => '$' + Number(v || 0).toFixed(2);
const day = (iso) => (iso ? new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
const longDate = (ymd) => (ymd ? new Date(ymd + 'T12:00:00').toLocaleDateString([], { dateStyle: 'medium' }) : '');
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const monthStart = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
const monthEnd = (ymd) => { const d = new Date(ymd + 'T12:00:00'); d.setMonth(d.getMonth() + 1); d.setDate(0); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const monthName = (ymd) => new Date(ymd + 'T12:00:00').toLocaleDateString([], { month: 'long', year: 'numeric' });
const STATUS = { claimed: ['Unlocked', 'navy'], shown: ['Shown at register', 'ok'], redeemed: ['Redeemed', 'ok'], expired: ['Expired unused', ''], voided: ['Voided', 'bad'] };
const KIND = { setup_payment: 'Setup fee (credit for pilot coupons)', payment: 'Payment received', monthly_fees: 'Monthly fees', trueup_charge: 'Coupon true-up', adjustment: 'Adjustment', coupon_charge: 'Coupon charge', minimum_topup: 'Monthly minimum' };
const SITE = 'https://mybanana.app/';

export async function couponsTab(db, store, view, toast, reopen) {
  const month = sessionStorage.getItem('mb.coupon.month') || monthStart(new Date());
  const { data: d, error } = await db.rpc('store_coupon_summary', { p_store: store.id, p_from: month, p_to: monthEnd(month) });
  if (error || !d) { view.append(el('div', { className: 'note err', textContent: 'Could not load coupons. Check your connection and try again.' })); return; }
  const s = d.store, manager = d.role === 'manager' || d.role === 'admin';
  const now = new Date();
  const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  const inPilot = !s.pilot_ends || today <= s.pilot_ends;

  const months = [];
  for (let i = 0; i < 6; i++) { const t = new Date(); t.setDate(1); t.setMonth(t.getMonth() - i); months.push(monthStart(t)); }
  const pick = el('select', { ariaLabel: 'Month', style: 'width:auto' }, months.map((m) => el('option', { value: m, textContent: monthName(m), selected: m === month })));
  pick.addEventListener('change', () => { sessionStorage.setItem('mb.coupon.month', pick.value); reopen(); });
  view.append(el('div', { className: 'head' }, [
    el('div', { className: 'stack' }, [el('h1', { textContent: 'Banana coupons' }),
      el('p', { className: 'muted', style: 'margin:0', textContent: 'Shoppers unlock your coupon at the banana display and show it at your register. Your register applies the discount. You pay ' + money(s.fee) + ' for each redemption on your register report.' })]),
    el('div', { className: 'tools' }, [pick])]));
  if (!s.coupons_on) view.append(el('div', { className: 'note warn', textContent: 'Coupons are not switched on for your store yet. My Banana switches them on once your setup is done.' }));
  await redeemCard(db, store, view, toast, manager);

  const bal = Number(d.balance || 0);
  const tile = (label, fig, line) => el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: label }), el('span', { className: 'fig', textContent: fig }), el('span', { className: 'small muted', textContent: line })]);
  view.append(el('div', { className: 'tiles' }, [
    tile('Coupons left now', String(d.left), 'Shoppers can unlock these'),
    tile('Unlocked', String(d.unlocked), 'At your banana display in ' + monthName(month)),
    tile('Shown at your register', String(d.shown), 'Your register report should be close to this'),
    tile(bal >= 0 ? 'Credit left' : 'Amount due', money(Math.abs(bal)), bal >= 0 ? 'Used before anything is billed' : 'Charges beyond your credit'),
  ]));

  // setup checklist
  const signs = await loadSigns(db, store);
  const steps = [
    ['Set up the coupon in your register.', 'A store coupon for up to ' + money(s.amount) + ' off bananas (PLU 4011 and your markdown codes), only with a ' + money(s.min_purchase) + ' purchase, applied at the end of the order, never more than the banana price.'],
    ['Enter its barcode number below.', s.register_barcode ? 'Done: ' + s.register_barcode : 'The 12- or 13-digit number your register gives that coupon.'],
    ['Print and post both signs.', 'One at the banana display, one by each register.'],
    ['Add coupons.', d.left > 0 ? d.left + ' available now.' : 'Add some so shoppers can unlock them.'],
  ];
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Getting set up' }),
    el('ol', { style: 'margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px' }, steps.map(([t, line]) => el('li', {}, [el('strong', { textContent: t }), ' ', el('span', { className: 'small', textContent: line })])))]));

  // settings
  const fld = (label, input, hint) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input].concat(hint ? [el('span', { className: 'small muted', textContent: hint })] : []));
  const amt = el('input', { type: 'number', id: 't-amt', min: '0.01', max: '20', step: '0.01', value: Number(s.amount).toFixed(2), disabled: !manager });
  const min = el('input', { type: 'number', id: 't-min', min: '10', step: '0.01', value: Number(s.min_purchase).toFixed(2), disabled: !manager });
  const bc = el('input', { type: 'text', id: 't-bc', inputMode: 'numeric', maxLength: 13, value: s.register_barcode || '', placeholder: '12 or 13 digits', disabled: !manager, autocomplete: 'off' });
  const preview = el('div', { style: 'background:#fff;border-radius:6px;padding:8px;display:inline-flex;align-self:flex-start' });
  const bcNote = el('span', { className: 'small' });
  const drawPreview = () => {
    preview.textContent = ''; const v = bc.value.replace(/\D/g, '');
    if (!v) { bcNote.textContent = ''; preview.hidden = true; return; }
    if (v.length !== 12 && v.length !== 13) { bcNote.textContent = 'Needs 12 or 13 digits.'; preview.hidden = true; return; }
    if (!checkDigitOk(v)) { bcNote.textContent = 'The last digit does not check out. Copy the number again from your register.'; preview.hidden = true; return; }
    preview.hidden = false; preview.append(barcodeSvg(v, 240)); bcNote.textContent = 'This is what shoppers will show your cashier. Test-scan it at a register before you post the signs.';
  };
  bc.addEventListener('input', drawPreview); drawPreview();
  const feeLine = el('p', { className: 'small muted', style: 'margin:0' });
  const showFee = () => { const m = Number(min.value || 0); feeLine.textContent = 'Rate: ' + money(Math.round(m * Number(s.fee_rate) * 100) / 100) + ' per redemption on your register report (' + Math.round(Number(s.fee_rate) * 100) + '% of your minimum purchase). The minimum can\'t be lower than $10.'; };
  min.addEventListener('input', showFee); showFee();
  const setKids = [el('h2', { textContent: 'Coupon settings' }),
    el('div', { className: 'grid-form' }, [fld('Coupon amount off bananas', amt, 'Up to the price of the bananas'), fld('Minimum purchase', min), fld('Register coupon barcode', bc, 'From the coupon you set up in your register')]),
    preview, bcNote, feeLine];
  if (manager) {
    const save = el('button', { className: 'btn primary', textContent: 'Save settings' });
    save.addEventListener('click', async () => {
      const { data: r, error: e } = await db.rpc('store_set_coupon_terms', { p_store: store.id, p_amount: Number(amt.value), p_min: Number(min.value), p_barcode: bc.value });
      if (e || !r || !r.ok) return toast(e ? 'Could not save the settings.' : r.message);
      toast('Saved. Make sure your register coupon matches these terms.', true); reopen();
    });
    setKids.push(el('div', { className: 'acts' }, [save]));
  } else setKids.push(el('p', { className: 'small muted', style: 'margin:0', textContent: 'Only a store manager can change these.' }));
  view.append(el('div', { className: 'card stack' }, setKids));

  // signs and share link
  if (signs) view.append(await signsCard(db, store, s, signs, manager, toast, reopen));

  // add coupons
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
      el('p', { className: 'muted', style: 'margin:0', textContent: 'Add as many as you want, whenever you want. Your store shows on the My Banana coupon list while you have coupons left. A coupon unlocked but not used goes back to your count the next day.' }),
      el('div', { className: 'grid-form' }, [fld('How many', qty), fld('Note for your records (optional)', note)]),
      el('div', { className: 'acts' }, [add])]));
  }

  // billing
  const billKids = [el('h2', { textContent: 'Billing' }),
    el('p', { style: 'margin:0', textContent: inPilot
      ? 'Pilot' + (s.pilot_ends ? ' through ' + longDate(s.pilot_ends) : '') + ': no monthly fee. Your $500 setup fee is credited toward coupon charges. At day 90, My Banana counts redemptions from your register report at ' + money(s.fee) + ' each; anything above the credit is billed and any credit left carries over.'
      : 'Each month: ' + money(s.monthly_fee) + ', which covers ' + money(s.monthly_fee) + ' of coupon charges. Each quarter, My Banana counts redemptions from your register report at ' + money(s.fee) + ' each and bills only charges above what your monthly fees covered. Any credit left is used first.' })];
  const tu = d.trueups || [];
  if (tu.length) {
    const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Period', 'Register report', 'Shown in app', 'Charges', 'Covered by fees', 'Billed'].map((x) => el('th', { textContent: x })))])]);
    const b = el('tbody'); t.append(b);
    tu.forEach((u) => b.append(el('tr', {}, [el('td', { textContent: (u.kind === 'pilot' ? 'Pilot ' : 'Quarter ') + longDate(u.period_start) + ' – ' + longDate(u.period_end) }),
      el('td', { textContent: String(u.register_count) }), el('td', { textContent: String(u.app_shown) }), el('td', { textContent: money(u.charges) }),
      el('td', { textContent: money(u.covered) }), el('td', { textContent: money(u.billed) })])));
    billKids.push(el('h3', { textContent: 'True-ups' }), el('div', { className: 'scroll' }, [t]));
  }
  const led = d.ledger || [];
  if (led.length) {
    const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Date', 'What', 'Amount'].map((x) => el('th', { textContent: x })))])]);
    const b = el('tbody'); t.append(b);
    led.forEach((l) => b.append(el('tr', {}, [el('td', { textContent: day(l.at) }), el('td', { textContent: (KIND[l.kind] || l.kind) + (l.note ? ' · ' + l.note : '') }), el('td', { textContent: (Number(l.amount) >= 0 ? '+' : '−') + money(Math.abs(l.amount)) })])));
    billKids.push(el('h3', { textContent: 'Account' }), el('div', { className: 'scroll' }, [t]));
  }
  billKids.push(el('p', { className: 'small muted', style: 'margin:0', textContent: 'Balance now: ' + (bal >= 0 ? money(bal) + ' credit' : money(-bal) + ' due') + '.' }));
  view.append(el('div', { className: 'card stack' }, billKids));

  // recent coupons
  const t = el('table', {}, [el('thead', {}, [el('tr', {}, ['Coupon', 'Unlocked', 'Status', 'Shown at register'].map((x) => el('th', { textContent: x })))])]);
  const b = el('tbody'); t.append(b);
  (d.recent || []).forEach((k) => {
    const [label, cls] = STATUS[k.status] || [k.status, ''];
    b.append(el('tr', {}, [el('td', { style: 'font-family:ui-monospace,Menlo,Consolas,monospace;white-space:nowrap', textContent: k.code }), el('td', { textContent: when(k.claimed_at) }),
      el('td', {}, [el('span', { className: 'chip ' + cls, textContent: label })]), el('td', { textContent: when(k.shown_at) })]));
  });
  if (!(d.recent || []).length) b.append(el('tr', {}, [el('td', { colSpan: 4, className: 'muted', textContent: 'No coupons unlocked yet.' })]));
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Recent coupons' }), el('div', { className: 'scroll' }, [t])]));
}

// ---------- signs ----------
async function loadSigns(db, store) {
  const { data } = await db.rpc('store_coupon_signs', { p_store: store.id });
  return data || null;
}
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
function printSign(toast, title, head, lines, qr, scanLine, fine) {
  const w = window.open('', '_blank');
  if (!w) return toast('Allow pop-ups for this page to print the sign.');
  w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' +
    '@page{size:letter;margin:.5in}body{font-family:Arial,Helvetica,sans-serif;color:#1b2a4e;text-align:center;margin:0}' +
    '.sign{border:6px solid #f5c400;border-radius:18px;padding:.45in .4in;max-width:6.5in;margin:0 auto}' +
    'h1{font-size:44px;line-height:1.05;margin:0 0 10px}.l1{font-size:30px;font-weight:700;margin:0}.l2{font-size:20px;margin:6px 0 18px}' +
    'img{width:3.4in;height:3.4in}.scan{font-size:26px;font-weight:700;margin:10px 0 4px}.fine{font-size:12px;color:#555;margin-top:16px}.brand{font-size:14px;margin-top:8px;color:#555}' +
    '</style></head><body><div class="sign"><h1>' + esc(head) + '</h1><p class="l1">' + esc(lines[0]) + '</p><p class="l2">' + esc(lines[1]) + '</p>' +
    '<img src="' + qr + '" alt="QR code"><p class="scan">' + esc(scanLine) + '</p><p class="fine">' + esc(fine) + '</p><p class="brand">My Banana · mybanana.app</p></div>' +
    '<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body></html>');
  w.document.close();
}
async function signsCard(db, store, s, signs, manager, toast, reopen) {
  const shareLink = SITE + '?c=' + signs.link;
  const unlockLink = shareLink + '&u=' + signs.unlock;
  const checkoutLink = SITE + '?k=' + signs.checkout;
  const [qrShare, qrUnlock, qrCheckout] = await Promise.all([qrDataUrl(shareLink, 360), qrDataUrl(unlockLink, 400), qrDataUrl(checkoutLink, 400)]);
  const offer = '$' + Number(s.amount).toFixed(2) + ' off bananas';
  const minLine = 'with a $' + Number(s.min_purchase).toFixed(2) + ' purchase at ' + store.name;

  const banana = el('button', { className: 'btn primary', textContent: 'Print the banana display sign' });
  banana.addEventListener('click', () => printSign(toast, 'Banana display sign: ' + store.name, 'Banana coupon', [offer, minLine], qrUnlock,
    'Scan to unlock today\'s coupon', 'While coupons last. One per phone each week. Good the day you unlock it. At checkout, scan the sign by the register. Not exchangeable for cash.'));
  const register = el('button', { className: 'btn primary', textContent: 'Print the register sign' });
  register.addEventListener('click', () => printSign(toast, 'Register sign: ' + store.name, 'Banana coupon?', ['Scan here at checkout', 'to show your coupon barcode to the cashier'], qrCheckout,
    'Then hand your phone to the cashier', 'The cashier scans the barcode on your phone. The coupon goes on at the end of your order.'));
  const copy = el('button', { className: 'btn', textContent: 'Copy share link' });
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(shareLink); toast('Link copied. Paste it in your posts, texts and flyers.', true); }
    catch (e) { toast('Could not copy. Press and hold the link to copy it.'); }
  });
  const qrImg = (src, alt) => el('img', { src, alt, style: 'width:150px;height:150px;border:1px solid var(--line);border-radius:6px' });
  const kids = [el('h2', { textContent: 'Signs and share link' }),
    el('div', { className: 'cols', style: 'align-items:flex-start' }, [
      el('div', { className: 'stack' }, [el('strong', { textContent: '1. Banana display sign' }), qrImg(qrUnlock, 'QR code that unlocks the coupon'),
        el('span', { className: 'small muted', textContent: 'Shoppers scan it to unlock today\'s coupon. Post it at your bananas only.' }), banana]),
      el('div', { className: 'stack' }, [el('strong', { textContent: '2. Register sign' }), qrImg(qrCheckout, 'QR code that shows the coupon barcode'),
        el('span', { className: 'small muted', textContent: 'At checkout, shoppers scan it and their coupon barcode opens for your cashier. Post one by each register.' }), register]),
      el('div', { className: 'stack' }, [el('strong', { textContent: 'Share link' }), qrImg(qrShare, 'QR code for your share link'),
        el('a', { href: shareLink, target: '_blank', rel: 'noopener', textContent: shareLink, style: 'word-break:break-all;font-weight:600' }),
        el('span', { className: 'small muted', textContent: 'For Facebook, flyers, texts and receipts. It shows your offer; shoppers still unlock it in your store.' }), copy])])];
  if (manager) {
    const newCode = (which, label) => {
      const btn = el('button', { className: 'btn small', textContent: 'Replace the ' + label });
      btn.addEventListener('click', async () => {
        if (!window.confirm('Replace the ' + label + '? The sign you posted now will stop working, so print and post the new one right away.')) return;
        const { data: r, error: e } = await db.rpc('store_new_sign_code', { p_store: store.id, p_which: which });
        if (e || !r || !r.ok) return toast(e ? 'Could not replace the sign.' : r.message);
        toast('Done. Print the new ' + label + ' now.', true); reopen();
      });
      return btn;
    };
    kids.push(el('p', { className: 'small muted', style: 'margin:0', textContent: 'If someone posts a photo of a sign online, replace it. The old one stops working.' }),
      el('div', { className: 'acts' }, [newCode('unlock', 'banana display sign'), newCode('checkout', 'register sign')]));
  }
  return el('div', { className: 'card stack' }, kids);
}
