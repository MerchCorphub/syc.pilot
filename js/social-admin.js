// Admin: Social Media. Creators (influencers), what their links and codes bring in, what they have earned, and payouts.
// Admin only (the database refuses everyone else). No shopper data is shown: counts, coupon codes, stores and dates.
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const field = (label, input) => el('label', { className: 'stack', style: 'gap:4px' }, [el('span', { className: 'small muted', textContent: label }), input]);
const money = (v) => '$' + Number(v || 0).toFixed(2);
const PLATFORM = { tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', fiverr: 'Fiverr' };
const SITE = 'https://mybanana.app/k/';
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const slugify = (t) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
function csv(name, rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /^[=+\-@]/.test(s) ? "'" + s : /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' })), download: name + '.csv' });
  document.body.append(a); a.click(); a.remove();
}

export async function socialAdminTab(db, view, toast) {
  const { data: stores } = await db.from('stores').select('id,name,city').order('name');
  const storeName = Object.fromEntries((stores || []).map((s) => [s.id, s.name]));
  const from = el('input', { type: 'date', value: ymd(new Date(Date.now() - 30 * 86400000)) }), to = el('input', { type: 'date', value: ymd(new Date()) });
  const storeSel = el('select', { style: 'width:auto' }, [el('option', { value: '', textContent: 'All stores' })].concat((stores || []).map((s) => el('option', { value: s.id, textContent: s.name }))));
  const show = el('button', { className: 'btn', textContent: 'Show' });
  const exp = el('button', { className: 'btn', textContent: 'Export CSV' });
  const add = el('button', { className: 'btn primary', textContent: 'Add creator' });
  const editor = el('div', { className: 'stack' }), list = el('div', { className: 'stack' });
  view.append(el('div', { className: 'card stack' }, [
    el('div', { className: 'q-head' }, [el('h2', { textContent: 'Social Media' }), add]),
    el('p', { className: 'small muted', style: 'margin:0', textContent: 'Each creator gets a link (mybanana.app/k/name) and a code. A shopper who uses either gives that creator credit on their phone for 7 days; a newer link or code replaces it. App opens, scans, surveys and coupon claims in those 7 days count for the creator. Pay counts only redeemed codes at the creator\'s assigned stores, at the rate in effect when each code was redeemed, up to the monthly cap. Creators never see shopper data; only admins see this tab.' }),
    el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' }, [field('From', from), field('To', to), field('Store', storeSel), show, exp]),
    editor, list]));
  let rows = [];
  async function load() {
    list.textContent = 'Loading…';
    const { data, error } = await db.rpc('creator_stats', { p_from: from.value || null, p_to: to.value || null, p_store: storeSel.value || null });
    list.textContent = '';
    if (error || !Array.isArray(data)) { list.append(el('div', { className: 'note err', textContent: 'Could not load creators.' })); return; }
    rows = data;
    if (!rows.length) { list.append(el('p', { className: 'muted', textContent: 'No creators yet. Choose Add creator.' })); return; }
    const head = ['Creator', 'Link opens', 'Code entries', 'App opens', 'Scans', 'Surveys', 'Offers claimed', 'Codes redeemed', 'Basket totals', 'Earned to date', 'Paid', 'Owed'];
    const tb = el('tbody');
    rows.forEach((c) => {
      const owed = Number(c.earned_to_date) - Number(c.paid_to_date);
      tb.append(el('tr', {}, [el('td', {}, [el('strong', { textContent: c.name }), el('div', { className: 'small muted', textContent: PLATFORM[c.platform] + ' · ' + c.code + (c.status === 'paused' ? ' · paused' : '') })]),
        ...[c.link_opens, c.code_entries, c.app_opens, c.scans, c.surveys, c.offers_claimed, c.codes_redeemed].map((v) => el('td', { textContent: String(v) })),
        el('td', { textContent: money(c.basket_total) + (c.baskets ? ' (' + c.baskets + ')' : '') }), el('td', { textContent: money(c.earned_to_date) }), el('td', { textContent: money(c.paid_to_date) }),
        el('td', { textContent: (owed < 0 ? '−' : '') + money(Math.abs(owed)), style: owed < 0 ? 'color:#a33' : '' })]));
    });
    list.append(el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, head.map((h) => el('th', { textContent: h })))]), tb])]),
      el('p', { className: 'small muted', style: 'margin:0', textContent: 'Counts are for the dates and store above. Earned, paid and owed are all time. Basket totals add the totals stores entered (number of baskets in brackets). A redemption that is reversed stops counting.' }));
    rows.forEach((c) => list.append(creatorCard(c)));
  }
  function creatorCard(c) {
    const link = SITE + c.slug, owed = Number(c.earned_to_date) - Number(c.paid_to_date);
    const copy = el('button', { className: 'btn small', textContent: 'Copy link' });
    copy.addEventListener('click', () => navigator.clipboard.writeText(link).then(() => toast('Link copied.', true), () => prompt('Copy this link', link)));
    const edit = el('button', { className: 'btn small', textContent: 'Edit' }); edit.addEventListener('click', () => openEditor(c));
    const assigned = (c.store_ids || []).map((id) => storeName[id] || 'Unknown store');
    // payouts
    const amt = el('input', { type: 'number', min: '0.01', step: '0.01', placeholder: 'Amount', style: 'width:110px' });
    const paid = el('input', { type: 'date', value: ymd(new Date()), style: 'width:auto' });
    const method = el('input', { type: 'text', maxLength: 40, placeholder: 'Method (Zelle, PayPal, check, Fiverr)', style: 'width:auto;flex:1;min-width:200px' });
    const note = el('input', { type: 'text', maxLength: 300, placeholder: 'Note (optional)', style: 'width:auto;flex:1;min-width:160px' });
    const addPay = el('button', { className: 'btn small primary', textContent: 'Record payout' });
    addPay.addEventListener('click', async () => {
      if (!(Number(amt.value) > 0)) return toast('Enter the amount paid.');
      if (method.value.trim().length < 2) return toast('Enter how it was paid.');
      const { error } = await db.from('creator_payouts').insert({ creator_id: c.id, amount: Number(amt.value), paid_on: paid.value, method: method.value.trim(), note: note.value.trim() || null });
      toast(error ? 'Could not save the payout.' : 'Payout recorded.', !error); if (!error) load();
    });
    const pt = el('tbody');
    (c.payouts || []).forEach((p) => {
      const del = el('button', { className: 'btn small', textContent: 'Delete' });
      del.addEventListener('click', async () => { if (!confirm('Delete this payout of ' + money(p.amount) + '?')) return; const { error } = await db.from('creator_payouts').delete().eq('id', p.id); toast(error ? 'Could not delete.' : 'Deleted.', !error); load(); });
      pt.append(el('tr', {}, [p.paid_on, money(p.amount), p.method, p.note || ''].map((v) => el('td', { textContent: v })).concat([el('td', {}, [del])])));
    });
    if (!(c.payouts || []).length) pt.append(el('tr', {}, [el('td', { colSpan: 5, className: 'muted', textContent: 'No payouts yet.' })]));
    // statement
    const mon = el('input', { type: 'month', value: ymd(new Date()).slice(0, 7), style: 'width:auto' });
    const stmt = el('button', { className: 'btn small', textContent: 'Download monthly statement (CSV)' });
    stmt.addEventListener('click', async () => {
      const { data: s, error } = await db.rpc('creator_statement', { p_creator: c.id, p_month: mon.value + '-01' });
      if (error || !s) return toast('Could not make the statement.');
      const r = [['My Banana creator statement'], ['Creator', s.creator], ['Code', s.code], ['Month', s.month], ['Monthly cap', s.monthly_cap == null ? 'none' : s.monthly_cap], [],
        ['Code redeemed', 'Store', 'Redeemed at', 'Basket total', 'Counts toward pay', 'Rate']];
      (s.codes || []).forEach((k) => r.push([k.code, k.store, new Date(k.redeemed_at).toLocaleString(), k.basket_total == null ? '' : Number(k.basket_total).toFixed(2), k.pay_eligible ? 'Yes' : 'No (not an assigned store)', k.rate == null ? '' : Number(k.rate).toFixed(2)]));
      r.push([], ['Earned this month before cap', Number(s.earned_before_cap).toFixed(2)], ['Earned this month', Number(s.earned).toFixed(2)], [], ['Payouts this month'], ['Date paid', 'Amount', 'Method', 'Note']);
      (s.payouts || []).forEach((p) => r.push([p.paid_on, Number(p.amount).toFixed(2), p.method, p.note || '']));
      r.push([], ['Earned to end of month (all time)', Number(s.earned_to_date).toFixed(2)], ['Paid to end of month (all time)', Number(s.paid_to_date).toFixed(2)], ['Balance owed at end of month', (Number(s.earned_to_date) - Number(s.paid_to_date)).toFixed(2)]);
      csv('creator-statement-' + c.slug + '-' + s.month, r);
    });
    return el('details', { className: 'card' }, [
      el('summary', { style: 'cursor:pointer' }, [el('strong', { textContent: c.name }), document.createTextNode(' · ' + PLATFORM[c.platform] + ' · owed ' + money(owed))]),
      el('div', { className: 'stack', style: 'margin-top:10px' }, [
        el('div', { className: 'inline', style: 'gap:8px;flex-wrap:wrap;align-items:center' }, [el('code', { textContent: link }), copy, el('span', { className: 'small', textContent: 'Code: ' }), el('code', { textContent: c.code }), edit]),
        el('div', { className: 'small', textContent: 'Status: ' + c.status + ' · Ad disclosure confirmed: ' + (c.disclosure_confirmed ? 'yes' : 'NO') + ' · Assigned stores: ' + (assigned.length ? assigned.join(', ') : 'none (no redemptions count toward pay)') }),
        c.disclosure_confirmed ? '' : el('div', { className: 'note warn', textContent: 'Ad disclosure is not confirmed. Paid creators must clearly disclose the relationship (for example #ad) in each post.' }),
        el('div', { className: 'small', textContent: 'Pay: ' + money(c.pay_rate) + ' per redeemed code' + (c.monthly_cap != null ? ', up to ' + money(c.monthly_cap) + ' a month' : ', no monthly cap') + ' · Earned to date ' + money(c.earned_to_date) + ' · Paid ' + money(c.paid_to_date) + ' · Owed ' + money(owed) }),
        c.notes ? el('div', { className: 'small muted', textContent: c.notes }) : '',
        el('h3', { textContent: 'Payouts' }),
        el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' }, [amt, paid, method, note, addPay]),
        el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Date paid', 'Amount', 'Method', 'Note', ''].map((x) => el('th', { textContent: x })))]), pt])]),
        el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' }, [mon, stmt])])]);
  }
  function openEditor(c) {
    c = c || { platform: 'tiktok', status: 'active', store_ids: [], pay_rate: 0, disclosure_confirmed: false };
    editor.textContent = '';
    const name = el('input', { type: 'text', maxLength: 80, value: c.name || '' });
    const platform = el('select', {}, Object.entries(PLATFORM).map(([k, t]) => el('option', { value: k, textContent: t, selected: k === c.platform })));
    const slug = el('input', { type: 'text', maxLength: 32, value: c.slug || '', placeholder: 'keisha' });
    const code = el('input', { type: 'text', maxLength: 16, value: c.code || '', placeholder: 'KEISHA', autocapitalize: 'characters' });
    let slugTouched = !!c.slug, codeTouched = !!c.code;
    slug.addEventListener('input', () => { slugTouched = true; }); code.addEventListener('input', () => { codeTouched = true; });
    name.addEventListener('input', () => {
      if (!slugTouched) slug.value = slugify(name.value);
      if (!codeTouched) code.value = (name.value.split(/\s+/)[0] || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    });
    const boxes = (stores || []).map((s) => el('input', { type: 'checkbox', value: s.id, checked: (c.store_ids || []).includes(s.id) }));
    const storeList = el('div', { className: 'stack', style: 'gap:2px;max-height:160px;overflow:auto;border:1px solid #ddd;border-radius:6px;padding:6px' },
      (stores || []).map((s, i) => el('label', { className: 'opt' }, [boxes[i], el('span', { textContent: s.name + (s.city ? ' · ' + s.city : '') })])));
    const disc = el('input', { type: 'checkbox', checked: !!c.disclosure_confirmed });
    const status = el('select', {}, [['active', 'Active'], ['paused', 'Paused (link and code stop working)']].map(([k, t]) => el('option', { value: k, textContent: t, selected: k === c.status })));
    const rate = el('input', { type: 'number', min: '0', max: '100', step: '0.01', value: Number(c.pay_rate || 0).toFixed(2) });
    const cap = el('input', { type: 'number', min: '0', step: '0.01', value: c.monthly_cap == null ? '' : Number(c.monthly_cap).toFixed(2), placeholder: 'No cap' });
    const notes = el('textarea', { rows: 2, maxLength: 500, value: c.notes || '' });
    const save = el('button', { className: 'btn primary', textContent: c.id ? 'Save changes' : 'Add creator' });
    const cancel = el('button', { className: 'btn', textContent: 'Cancel' }); cancel.addEventListener('click', () => { editor.textContent = ''; });
    save.addEventListener('click', async () => {
      const row = { name: name.value.trim(), platform: platform.value, slug: slugify(slug.value), code: code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
        store_ids: boxes.filter((b) => b.checked).map((b) => b.value), disclosure_confirmed: disc.checked, status: status.value,
        pay_rate: Number(rate.value || 0), monthly_cap: cap.value === '' ? null : Number(cap.value), notes: notes.value.trim() || null, updated_at: new Date().toISOString() };
      if (row.name.length < 2) return toast('Enter the creator\'s name.');
      if (!/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(row.slug)) return toast('The link name needs 3 to 32 letters, numbers or dashes.');
      if (!/^[A-Z0-9]{3,16}$/.test(row.code)) return toast('The code needs 3 to 16 letters or numbers.');
      const { error } = c.id ? await db.from('creators').update(row).eq('id', c.id) : await db.from('creators').insert(row);
      if (error) return toast(/duplicate|unique/i.test(error.message) ? 'That link name or code is already used by another creator.' : 'Could not save: ' + error.message);
      toast(c.id ? 'Saved. A new rate applies to codes redeemed from now on.' : 'Creator added. Copy the link from the list.', true); editor.textContent = ''; load();
    });
    editor.append(el('div', { className: 'card stack', style: 'border:2px solid #e0b324' }, [el('h3', { textContent: c.id ? 'Edit ' + c.name : 'Add a creator' }),
      el('div', { className: 'grid-form' }, [field('Name', name), field('Platform', platform), field('Link name (mybanana.app/k/…)', slug), field('Code', code)]),
      field('Assigned stores (pay counts only at these)', storeList),
      el('label', { className: 'opt' }, [disc, el('span', { textContent: 'Ad disclosure confirmed (the creator agreed to label paid posts, for example #ad)' })]),
      el('div', { className: 'grid-form' }, [field('Status', status), field('Pay per redeemed code ($)', rate), field('Monthly cap ($, optional)', cap)]),
      field('Notes', notes), el('div', { className: 'inline', style: 'gap:8px' }, [save, cancel])]));
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  // store setup: how each store redeems codes and whether it enters the basket total
  const { data: setup } = await db.from('stores').select('id,name,coupons_on,redeem_method,redeem_basket').order('name');
  const stb = el('tbody');
  (setup || []).forEach((st) => {
    const m = el('select', { style: 'width:auto' }, [['register', 'At register'], ['log_later', 'Log later']].map(([k, t]) => el('option', { value: k, textContent: t, selected: k === st.redeem_method })));
    const b = el('select', { style: 'width:auto' }, [['off', 'Off'], ['optional', 'Optional'], ['required', 'Required']].map(([k, t]) => el('option', { value: k, textContent: t, selected: k === st.redeem_basket })));
    const saveIt = async () => { const { data: r, error } = await db.rpc('store_set_redeem', { p_store: st.id, p_method: m.value, p_basket: b.value }); toast(error || !r || !r.ok ? 'Could not save.' : 'Saved for ' + st.name + '.', !error && r && r.ok); };
    m.addEventListener('change', saveIt); b.addEventListener('change', saveIt);
    stb.append(el('tr', {}, [el('td', { textContent: st.name }), el('td', { textContent: st.coupons_on ? 'On' : 'Off' }), el('td', {}, [m]), el('td', {}, [b])]));
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Store setup for offer codes' }),
    el('p', { className: 'small muted', style: 'margin:0', textContent: 'At register: the cashier scans the QR on the shopper\'s screen or types the code on the store page. Log later: store staff mark codes redeemed afterward from the store page. Store managers can change these on their own Coupons page too.' }),
    el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Store', 'Coupons', 'Redemption', 'Basket total'].map((x) => el('th', { textContent: x })))]), stb])])]));
  add.addEventListener('click', () => openEditor(null));
  show.addEventListener('click', load);
  exp.addEventListener('click', () => {
    if (!rows.length) return toast('Nothing to export.');
    const store = storeSel.value ? storeName[storeSel.value] : 'All stores';
    csv('social-media-' + from.value + '-to-' + to.value, [['From', from.value, 'To', to.value, 'Store', store], [],
      ['Creator', 'Platform', 'Code', 'Link', 'Status', 'Ad disclosure', 'Link opens', 'Code entries', 'App opens', 'Scans', 'Surveys', 'Offers claimed', 'Codes redeemed', 'Basket total', 'Baskets entered', 'Pay rate', 'Monthly cap', 'Earned to date', 'Paid to date', 'Owed']]
      .concat(rows.map((c) => [c.name, PLATFORM[c.platform], c.code, SITE + c.slug, c.status, c.disclosure_confirmed ? 'yes' : 'no', c.link_opens, c.code_entries, c.app_opens, c.scans, c.surveys, c.offers_claimed, c.codes_redeemed,
        Number(c.basket_total).toFixed(2), c.baskets, Number(c.pay_rate).toFixed(2), c.monthly_cap == null ? '' : Number(c.monthly_cap).toFixed(2), Number(c.earned_to_date).toFixed(2), Number(c.paid_to_date).toFixed(2),
        (Number(c.earned_to_date) - Number(c.paid_to_date)).toFixed(2)])));
  });
  load();
}
