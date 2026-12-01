// Quality concerns, shared by the store page and the partner page.
// A store manager or chain buyer sends a concern to the quality team of the brand the store carries;
// the database attaches that store's shopper photos and counts for the dates. The brand replies and sets a status.
import { PHOTO_BUCKET } from './config.js';

const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
export const ISSUES = { bruising: 'Bruising or soft spots', too_many_spots: 'Too many brown spots', split_peel: 'Split or broken peel', color_off: 'Color looks uneven or off', stem_damage: 'Damaged stems', other: 'Something else' };
const STATUS = { new: ['New', 'brass'], looking: ['Looking into it', 'navy'], resolved: ['Resolved', 'ok'] };
const day = (d) => { const x = d || new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const fmt = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// Email notice; never blocks. Returns a short line to show the sender.
async function notify(db, id, event) {
  try {
    const { data, error } = await db.functions.invoke('notify-concern', { body: { concern_id: id, event } });
    if (error) return 'The email notice could not be sent.';
    if (data && data.sent) return event === 'new' ? 'The brand quality team was emailed.' : 'The sender was emailed.';
    return data && data.reason ? data.reason : '';
  } catch (e) { return 'The email notice could not be sent.'; }
}

function photoGrid(db, paths) {
  const grid = el('div', { className: 'photos' });
  (paths || []).forEach((p) => {
    const box = el('div', { className: 'ph', textContent: 'Loading photo…' });
    grid.append(box);
    db.storage.from(PHOTO_BUCKET).createSignedUrl(p, 3600).then(({ data }) => {
      if (data && data.signedUrl) box.replaceWith(el('img', { src: data.signedUrl, alt: 'Shopper photo attached to the concern', loading: 'lazy' }));
      else box.textContent = 'Photo not available';
    });
  });
  return grid;
}
function countsLine(c) {
  const k = c.counts || {}, r = k.reports || {};
  const bits = [(k.scans || 0) + ' shopper scans'];
  Object.keys(ISSUES).forEach((i) => { if (r[i]) bits.push(r[i] + ' × ' + ISSUES[i].toLowerCase()); });
  if (k.walked_away_condition) bits.push(k.walked_away_condition + ' walked away for condition');
  return bits.join(' · ');
}

// The form a store manager or chain buyer fills in.
export function concernForm(db, store, toast, onSent) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Send a quality concern to ' + store.brand_name + ' quality' }),
    el('p', { className: 'small muted', textContent: 'Goes only to the quality team of ' + store.brand_name + ', the brand this store carries. My Banana attaches this store\'s shopper photos and counts for the dates you pick. Sending names this store to the brand for this concern only.' })]);
  const boxes = Object.keys(ISSUES).map((k) => el('input', { type: 'checkbox', value: k }));
  const from = el('input', { type: 'date', id: 'qc-from-' + store.id, value: day(new Date(Date.now() - 6 * 86400000)) });
  const to = el('input', { type: 'date', id: 'qc-to-' + store.id, value: day() });
  const note = el('textarea', { id: 'qc-note-' + store.id, rows: 3, maxLength: 1000, placeholder: 'What you saw, when, and anything the brand should know.' });
  const send = el('button', { className: 'btn primary', textContent: 'Send to ' + store.brand_name + ' quality' });
  const fld = (label, input) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input]);
  send.addEventListener('click', async () => {
    const issues = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!issues.length) return toast('Pick at least one problem.');
    if (!from.value || !to.value || to.value < from.value) return toast('Check the dates.');
    send.disabled = true;
    const { data, error } = await db.from('quality_concerns').insert({ store_id: store.id, issues, date_from: from.value, date_to: to.value, note: note.value.trim() || null }).select('id').single();
    if (error) { send.disabled = false; return toast(/no banana brand/i.test(error.message || '') ? 'This store has no banana brand set yet.' : 'Could not send the concern.'); }
    const line = await notify(db, data.id, 'new');
    send.disabled = false;
    toast('Concern sent to ' + store.brand_name + ' quality.' + (line ? ' ' + line : ''), true);
    boxes.forEach((b) => { b.checked = false; }); note.value = '';
    if (onSent) onSent();
  });
  card.append(el('fieldset', {}, [el('legend', { className: 'label', textContent: 'Problem' }), el('div', { className: 'checks' }, boxes.map((b) => el('label', {}, [b, el('span', { textContent: ISSUES[b.value] })])))]),
    el('div', { className: 'grid-form' }, [fld('From', from), fld('To', to)]), fld('Note', note), el('div', { className: 'acts' }, [send]));
  return card;
}

// What the sender sees: their concerns, the status and the brand's reply.
export async function sentList(db, filter, title) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: title || 'Quality concerns sent' })]);
  let q = db.from('quality_concerns').select('id,store_name,retailer,issues,date_from,date_to,note,status,reply,replied_at,created_at,sender_email').order('created_at', { ascending: false }).limit(50);
  if (filter.store_id) q = q.eq('store_id', filter.store_id);
  if (filter.retailer) q = q.ilike('retailer', filter.retailer);
  const { data, error } = await q;
  if (error) { card.append(el('p', { className: 'muted', textContent: 'Could not load concerns.' })); return card; }
  if (!(data || []).length) { card.append(el('p', { className: 'muted', textContent: 'No concerns sent yet.' })); return card; }
  data.forEach((c) => {
    const [label, kind] = STATUS[c.status] || [c.status, ''];
    card.append(el('div', { className: 'list-item', style: 'align-items:flex-start' }, [el('div', { className: 'stack', style: 'flex:1;gap:4px' }, [
      el('div', { className: 'q-head' }, [el('strong', { textContent: c.store_name + ' · ' + c.issues.map((i) => ISSUES[i] || i).join(', ') }), el('span', { className: 'chip ' + kind, textContent: label })]),
      el('span', { className: 'small muted', textContent: 'Sent ' + fmt(c.created_at) + ' by ' + (c.sender_email || 'unknown') + ' · dates ' + c.date_from + ' to ' + c.date_to }),
      c.note ? el('span', { className: 'small', textContent: 'Note: ' + c.note }) : '',
      c.reply ? el('div', { className: 'note' }, [el('strong', { textContent: 'Reply' + (c.replied_at ? ' (' + fmt(c.replied_at) + ')' : '') + ': ' }), c.reply]) : el('span', { className: 'small muted', textContent: 'No reply yet.' })])]));
  });
  return card;
}

// What the brand's quality team sees, with status and reply.
export async function producerInbox(db, brandId, brandName, toast) {
  const card = el('div', { className: 'card stack' });
  const { data, error } = await db.from('quality_concerns').select('*').eq('brand_id', brandId).order('created_at', { ascending: false }).limit(100);
  const list = error ? [] : (data || []);
  const fresh = list.filter((c) => c.status === 'new').length;
  card.append(el('div', { className: 'q-head' }, [el('h2', { textContent: 'Concerns from buyers and stores' }), fresh ? el('span', { className: 'chip brass', textContent: fresh + ' new' }) : el('span', { className: 'chip ok', textContent: 'All read' })]),
    el('p', { className: 'small muted', textContent: 'Sent by chain buyers and store managers about ' + brandName + ' bananas at their stores, with the shopper photos and counts for the dates they picked. Shopper reports are opinions with photos, not inspections.' }));
  if (error) { card.append(el('p', { className: 'muted', textContent: 'Could not load concerns.' })); return card; }
  if (!list.length) { card.append(el('p', { className: 'muted', textContent: 'No concerns yet.' })); return card; }
  list.forEach((c) => {
    const status = el('select', { ariaLabel: 'Status', style: 'width:auto' }, Object.entries(STATUS).map(([k, [t]]) => el('option', { value: k, textContent: t, selected: c.status === k })));
    const reply = el('textarea', { rows: 2, maxLength: 1000, value: c.reply || '', ariaLabel: 'Reply to ' + (c.sender_email || 'the sender'), placeholder: 'Your reply to the sender' });
    const save = el('button', { className: 'btn primary small', textContent: 'Save and notify sender' });
    save.addEventListener('click', async () => {
      save.disabled = true;
      const { error: e } = await db.rpc('answer_concern', { p_id: c.id, p_status: status.value, p_reply: reply.value });
      if (e) { save.disabled = false; return toast('Could not save.'); }
      const line = await notify(db, c.id, 'reply');
      save.disabled = false;
      toast('Saved.' + (line ? ' ' + line : ''), true);
    });
    card.append(el('div', { className: 'card stack', style: c.status === 'new' ? 'border-color:var(--brass)' : '' }, [
      el('div', { className: 'q-head' }, [el('strong', { textContent: c.store_name + (c.retailer ? ' · ' + c.retailer : '') }), el('span', { className: 'small muted', textContent: fmt(c.created_at) })]),
      el('span', { textContent: c.issues.map((i) => ISSUES[i] || i).join(', ') + ' · ' + c.date_from + ' to ' + c.date_to }),
      el('span', { className: 'small muted', textContent: 'From ' + (c.sender_kind === 'store' ? 'store manager' : c.sender_kind === 'chain' ? 'chain buyer' : 'My Banana') + ' ' + (c.sender_email || '') }),
      c.note ? el('p', { textContent: c.note }) : '',
      el('span', { className: 'small', textContent: countsLine(c) }),
      (c.photo_paths || []).length ? photoGrid(db, c.photo_paths) : el('span', { className: 'small muted', textContent: 'No shopper photos matched these dates and problems.' }),
      el('div', { className: 'grid-form' }, [el('div', { className: 'field' }, [el('span', { className: 'label', textContent: 'Status' }), status]), el('div', { className: 'field', style: 'grid-column:span 2' }, [el('span', { className: 'label', textContent: 'Reply' }), reply]), save])]));
  });
  return card;
}
