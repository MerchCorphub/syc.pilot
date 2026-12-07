// "Ask MyBanana Insights" for the chain (retailer) and brand (producer) partner pages.
// The database checks access on every call (ask_insights_chain / ask_insights_brand); nothing is filtered only here.
// Counts are shopper-reported and anonymous: sessions are anonymous sessions, not people.
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const ISSUE = { bruising: 'Bruising', scarring: 'Scarring or marks', too_green: 'Too green', too_ripe: 'Too ripe or soft', split: 'Split peel', mold: 'Mold or rot', damaged: 'Broken or damaged', taste: 'Taste or texture inside', other: 'Something else' };
const CAT = { stages: 'Ripeness stages', choosing: 'Choosing', storage: 'Storage', appearance: 'Appearance', recipes: 'Uses and recipes', features: 'App features', store: 'Store', producer: 'Producer', offers: 'Offers', quality: 'Quality', food_safety: 'Food safety (not answered)', other: 'Other' };
const PLAN = { today: 'Today', few_days: 'Next few days', later_week: 'Later this week' };
const USE = { fresh: 'Eat fresh', lunches: 'Lunches', smoothies: 'Smoothies', baking: 'Baking' };
const STAGE = ['', 'Green', 'Firm Ready', 'Ripe Ready', 'Spotty'];
const STATUS = { new: 'New', reviewing: 'Reviewing', resolved: 'Resolved', closed: 'Closed' };
const tile = (label, fig, sub) => el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: label }), el('span', { className: 'fig', textContent: String(fig) }), sub ? el('span', { className: 'small muted', textContent: sub }) : '']);
const bars = (title, obj, names) => {
  const total = Object.values(obj || {}).reduce((t, n) => t + Number(n), 0);
  const rows = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]);
  return el('div', { className: 'stack', style: 'gap:4px' }, [el('strong', { className: 'small', textContent: title }),
    rows.length ? el('div', { className: 'stack', style: 'gap:4px' }, rows.map(([k, n]) => el('div', { className: 'small', style: 'display:grid;grid-template-columns:150px 1fr 40px;gap:8px;align-items:center' }, [
      el('span', { textContent: (names && names[k]) || k }), el('span', { style: 'height:10px;border-radius:5px;background:var(--brass, #e0b324);width:' + Math.max(2, Math.round(n / total * 100)) + '%' }), el('span', { textContent: String(n) })])))
      : el('span', { className: 'small muted', textContent: 'None yet.' })]);
};
function summaryBlock(s) {
  const rated = (s.helpful_yes || 0) + (s.helpful_no || 0);
  return [el('div', { className: 'tiles' }, [
    tile('Assistant sessions', s.sessions, 'anonymous sessions, not people'), tile('Interactions', s.interactions, 'all recorded actions'),
    tile('Questions asked', s.questions, s.questions ? Math.round(s.answered / s.questions * 100) + '% answered from the guide' : ''),
    tile('Recommendations completed', s.recommendations), tile('Rated helpful', rated ? Math.round(s.helpful_yes / rated * 100) + '%' : '–', rated + ' ratings')]),
  el('div', { className: 'grid-form', style: 'align-items:start' }, [bars('Question categories', s.categories, CAT),
    bars('Recommended stages', Object.fromEntries(Object.entries(s.stages || {}).map(([k, n]) => ['Stage ' + k + ' ' + STAGE[k], n]))),
    bars('When shoppers plan to eat them', s.plans, PLAN), bars('Intended uses', s.uses, USE)])];
}
export function reportCard(db, r, toast, canUpdate, onDone) {
  const kids = [el('div', { className: 'q-head' }, [el('strong', { textContent: ISSUE[r.category] || r.category }), el('span', { className: 'chip ' + (r.status === 'new' ? 'brass' : r.status === 'resolved' ? 'ok' : ''), textContent: STATUS[r.status] })]),
    el('div', { className: 'small muted', textContent: [r.store, r.brand ? 'Brand: ' + r.brand : null, new Date(r.at).toLocaleDateString([], { dateStyle: 'medium' })].filter(Boolean).join(' · ') })];
  if (r.description) kids.push(el('p', { className: 'small', style: 'margin:0', textContent: r.description }));
  if (r.contact) kids.push(el('p', { className: 'small', style: 'margin:0' }, [el('strong', { textContent: 'Shopper asked for a reply: ' }), document.createTextNode(r.contact)]));
  if (r.photo) { const box = el('div', { className: 'photos' }, [el('div', { className: 'ph', textContent: 'Loading…' })]); db.storage.from('ask-photos').createSignedUrl(r.photo, 3600).then(({ data: u }) => { box.textContent = ''; box.append(u && u.signedUrl ? el('a', { href: u.signedUrl, target: '_blank', rel: 'noopener' }, [el('img', { src: u.signedUrl, alt: 'Shopper photo' })]) : el('div', { className: 'ph', textContent: 'Photo not available' })); }); kids.push(box); }
  if (r.resolution) kids.push(el('p', { className: 'small note', style: 'margin:0', textContent: 'Resolution: ' + r.resolution }));
  if (canUpdate) {
    const st = el('select', { style: 'width:auto' }, Object.entries(STATUS).map(([k, t]) => el('option', { value: k, textContent: t, selected: k === r.status })));
    const note = el('input', { type: 'text', maxLength: 600, placeholder: 'Resolution note', value: r.resolution || '' });
    const save = el('button', { className: 'btn small', textContent: 'Save' });
    save.addEventListener('click', async () => { const { data, error } = await db.rpc('ask_report_status', { p_report: r.id, p_status: st.value, p_resolution: note.value }); toast(error || !data ? 'Could not save.' : 'Saved.', !error && !!data); if (!error && data) onDone(); });
    kids.push(el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' }, [st, note, save]));
  }
  return el('div', { className: 'card stack' }, kids);
}

export async function askChain(db, retailer, box, toast, days) {
  box.textContent = '';
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Ask MyBanana Insights' }),
    el('p', { className: 'small muted', textContent: 'What shoppers asked the Ask MyBanana assistant in your stores, and the issues they reported. Shopper-reported information; it shows interest and concerns, not a confirmed cause of a quality problem or a change in sales.' })]);
  box.append(card);
  const { data: d, error } = await db.rpc('ask_insights_chain', { p_retailer: retailer, p_days: Math.max(days, 7) });
  if (error || !d) { card.append(el('div', { className: 'note err', textContent: 'Could not load Ask MyBanana Insights.' })); return; }
  card.append(...summaryBlock(d));
  if (d.coupons_on && d.coupon_activity) card.append(el('p', { className: 'small', textContent: 'Coupon buttons shown in the assistant: ' + d.coupon_activity.shown + ' · opened: ' + d.coupon_activity.opened + '. Claims and redemptions are counted in the coupon reports.' }));
  card.append(el('h3', { textContent: 'Shopper issue reports (' + d.reports.length + ')' }));
  if (!d.reports.length) card.append(el('p', { className: 'muted', textContent: 'No reports in this period.' }));
  d.reports.forEach((r) => card.append(reportCard(db, r, toast, true, () => askChain(db, retailer, box, toast, days))));
}

export async function askBrand(db, brand, box, toast, days) {
  box.textContent = '';
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Ask MyBanana Insights' }),
    el('p', { className: 'small muted', textContent: 'Feedback from the Ask MyBanana assistant where the shopper confirmed the brand as ' + brand.name + '. Reports with an unknown brand are never counted here. Shopper-reported information, not inspection results.' })]);
  box.append(card);
  const { data: d, error } = await db.rpc('ask_insights_brand', { p_brand: brand.id, p_days: Math.max(days, 7) });
  if (error || !d) { card.append(el('div', { className: 'note err', textContent: 'Could not load Ask MyBanana Insights.' })); return; }
  const s = d.summary || {};
  card.append(el('div', { className: 'tiles' }, [tile('Brand-confirmed reports', d.reports.length), tile('Sessions with brand-confirmed actions', s.sessions || 0, 'anonymous sessions')]),
    el('div', { className: 'grid-form', style: 'align-items:start' }, [bars('Reported issue categories', d.issues, ISSUE),
      bars('Reports by location', Object.fromEntries((d.locations || []).map((l) => [l.store + (l.region ? ' · ' + l.region : ''), l.reports])))]));
  if ((d.education || []).length) card.append(el('h3', { textContent: 'Your BananaNews pieces' }), el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Piece', 'Views', 'Finished'].map((x) => el('th', { textContent: x })))]),
    el('tbody', {}, d.education.map((x) => el('tr', {}, [x.title, String(x.views), String(x.done)].map((t) => el('td', { textContent: t })))))])]));
  card.append(el('h3', { textContent: 'Reports' }));
  if (!d.reports.length) card.append(el('p', { className: 'muted', textContent: 'No brand-confirmed reports in this period.' }));
  d.reports.forEach((r) => card.append(reportCard(db, r, toast, true, () => askBrand(db, brand, box, toast, days))));
}
