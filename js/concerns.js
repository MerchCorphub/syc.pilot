// Quality concerns, shared by the store page and the partner page.
// A store manager or chain buyer sends a concern to the quality team of the brand the store carries;
// the database attaches that store's shopper photos and counts for the dates. The brand replies and sets a status.
import { PHOTO_BUCKET } from './config.js';

const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  [].concat(kids).forEach((k) => n.append(k));
  return n;
};
export const ISSUES = { over_ripe: 'Over-ripe', under_ripe: 'Under-ripe (too green)', scarring: 'Shoulder or neck scarring', bruising: 'Bruising or soft spots', too_many_spots: 'Too many brown spots', split_peel: 'Split or broken peel', color_off: 'Color looks uneven or off', stem_damage: 'Damaged stems', other: 'Something else' };
const QA_STATUS = { new: ['New at QA', 'brass'], checking: ['QA checking at the DC', 'navy'], done: ['QA finished', 'ok'] };
const EVIDENCE_BUCKET = 'concern-evidence';
const SENDER = { store: 'store manager', chain: 'chain buyer', fieldspec: 'FieldSpec', admin: 'My Banana' };
const STATUS = { new: ['New', 'brass'], looking: ['Looking into it', 'navy'], resolved: ['Resolved', 'ok'] };
const day = (d) => { const x = d || new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const fmt = (iso) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// Email notice; never blocks. Returns a short line to show the sender.
async function notify(db, id, event) {
  try {
    const { data, error } = await db.functions.invoke('notify-concern', { body: { concern_id: id, event } });
    if (error) return 'The email notice could not be sent.';
    if (data && data.sent) return data.summary || (event === 'new' ? 'The quality teams were emailed.' : 'The sender was emailed.');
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
function evidenceGrid(db, c) {
  const paths = [].concat(c.barcode_path ? [c.barcode_path] : [], c.evidence_paths || []);
  if (!paths.length) return '';
  const grid = el('div', { className: 'photos' });
  paths.forEach((p, i) => {
    const box = el('div', { className: 'ph', textContent: 'Loading photo…' });
    grid.append(box);
    db.storage.from(EVIDENCE_BUCKET).createSignedUrl(p, 3600).then(({ data }) => {
      const label = i === 0 && c.barcode_path ? 'Case barcode' : 'Hands out of the box';
      if (data && data.signedUrl) box.replaceWith(el('a', { href: data.signedUrl, target: '_blank', rel: 'noopener', style: 'display:block' }, [el('img', { src: data.signedUrl, alt: label, loading: 'lazy' }), el('span', { className: 'small muted', textContent: label })]));
      else box.textContent = 'Photo not available';
    });
  });
  return el('div', { className: 'stack', style: 'gap:6px' }, [el('span', { className: 'label', textContent: 'Staff evidence' }), grid]);
}
// Shrink a phone photo to at most 1600 px on the long side, as JPEG.
function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      cv.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read the photo.'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the photo.')); };
    img.src = url;
  });
}
function checksLine(c) {
  const ch = (c.counts || {}).checks || [];
  if (!ch.length) return '';
  return 'Daily display checks: ' + ch.map((x) => { const n = x.readings || 0, k = x.counts || {}; return new Date(x.at).toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' stage ' + x.leading + (n ? ' (' + [1, 2, 3, 4].map((s) => Math.round((Number(k[s] || 0) / n) * 100) + '%').join('/') + ')' : ''); }).join(' · ');
}
function countsLine(c) {
  const k = c.counts || {}, r = k.reports || {};
  const bits = [(k.scans || 0) + ' shopper scans'];
  Object.keys(ISSUES).forEach((i) => { if (r[i]) bits.push(r[i] + ' × ' + ISSUES[i].toLowerCase()); });
  if (k.walked_away_condition) bits.push(k.walked_away_condition + ' walked away for condition');
  return bits.join(' · ');
}

// The form a store manager, chain buyer or FieldSpec fills in.
// opts.evidence: 'required' (FieldSpec: case barcode photo + at least 3 photos of hands out of the box, and the
// before-sending checklist) or 'optional' (store managers and buyers may add them). The concern goes to the
// retailer's QA team and to the quality team of the brand the store carries.
export function concernForm(db, store, toast, onSent, opts = {}) {
  const need = opts.evidence === 'required';
  const goesTo = [store.retailer ? store.retailer + ' QA' : null, store.brand_name ? store.brand_name + ' quality' : null].filter(Boolean);
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Send a quality concern: ' + store.name }),
    el('p', { className: 'small muted', textContent: 'Goes to ' + (goesTo.join(' and ') || 'the quality team') + '. My Banana attaches this store\'s shopper photos, counts and daily display checks for the dates you pick. Sending names this store to them for this concern only.' })]);
  const boxes = Object.keys(ISSUES).map((k) => el('input', { type: 'checkbox', value: k }));
  const from = el('input', { type: 'date', id: 'qc-from-' + store.id, value: day(new Date(Date.now() - 6 * 86400000)) });
  const to = el('input', { type: 'date', id: 'qc-to-' + store.id, value: day() });
  const note = el('textarea', { id: 'qc-note-' + store.id, rows: 3, maxLength: 1000, placeholder: 'What you saw, when, and anything QA should know.' });
  const send = el('button', { className: 'btn primary', textContent: 'Send concern' });
  const fld = (label, input) => el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: input.id, textContent: label }), input]);
  // staff evidence
  const barcode = el('input', { type: 'file', accept: 'image/*', id: 'qc-bar-' + store.id });
  barcode.setAttribute('capture', 'environment');
  const hands = el('input', { type: 'file', accept: 'image/*', multiple: true, id: 'qc-hands-' + store.id });
  const preview = el('div', { className: 'photos' });
  const showPreview = () => {
    preview.textContent = '';
    [].concat(barcode.files && barcode.files[0] ? [[barcode.files[0], 'Case barcode']] : [], [...(hands.files || [])].slice(0, 7).map((f) => [f, 'Hands out of the box'])).forEach(([fl, label]) => {
      const u = URL.createObjectURL(fl);
      preview.append(el('div', {}, [el('img', { src: u, alt: label }), el('span', { className: 'small muted', textContent: label })]));
    });
  };
  barcode.addEventListener('change', showPreview); hands.addEventListener('change', showPreview);
  const checks = [['readable', 'The barcode is readable in the photo'], ['out', 'All banana hands were out of the box for the photos'], ['multiple', 'The photos show several different hands with the problem, not one']]
    .map(([k, t]) => [el('input', { type: 'checkbox', value: k }), t]);
  const evidence = el('fieldset', { className: 'stack' }, [el('legend', { className: 'label', textContent: need ? 'Photos (required)' : 'Staff photos (optional)' }),
    el('ol', { className: 'small', style: 'margin:0;padding-left:20px' }, [el('li', { textContent: 'Photograph the barcode label on the banana case.' }),
      el('li', { textContent: 'Take the banana hands out of the box before taking photos. Do not photograph fruit inside the box.' }),
      el('li', { textContent: 'Photograph several different hands showing the problem' + (need ? ' (at least 3).' : '.') })]),
    fld('1. Case barcode photo', barcode), fld('2 and 3. Photos of hands out of the box (up to 7)', hands), preview,
    need ? el('div', { className: 'stack', style: 'gap:6px' }, [el('span', { className: 'label', textContent: 'Before sending' })].concat(checks.map(([b, t]) => el('label', { className: 'opt' }, [b, el('span', { textContent: t })])))) : '']);
  send.addEventListener('click', async () => {
    const issues = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!issues.length) return toast('Pick at least one problem.');
    if (!from.value || !to.value || to.value < from.value) return toast('Check the dates.');
    const bar = barcode.files && barcode.files[0], hs = [...(hands.files || [])].slice(0, 7);
    if (need && !bar) return toast('Add the photo of the case barcode.');
    if (need && hs.length < 3) return toast('Add at least 3 photos of different hands out of the box.');
    if (need && checks.some(([b]) => !b.checked)) return toast('Tick each item under "Before sending".');
    send.disabled = true; send.textContent = (bar || hs.length) ? 'Uploading photos…' : 'Sending…';
    let barcodePath = null; const evidencePaths = [];
    try {
      if (bar || hs.length) {
        const { data: me } = await db.auth.getUser();
        const uid = me && me.user && me.user.id; if (!uid) throw new Error('Sign in again, then send.');
        const stamp = Date.now();
        const up = async (fl, name) => { const blob = await shrink(fl); const path = uid + '/' + stamp + '-' + name + '.jpg';
          const { error: e } = await db.storage.from(EVIDENCE_BUCKET).upload(path, blob, { contentType: 'image/jpeg' }); if (e) throw new Error('A photo did not upload. Check your connection and try again.'); return path; };
        if (bar) barcodePath = await up(bar, 'barcode');
        for (let k = 0; k < hs.length; k++) evidencePaths.push(await up(hs[k], 'hands-' + (k + 1)));
      }
    } catch (e) { send.disabled = false; send.textContent = 'Send concern'; return toast(e.message || 'A photo did not upload.'); }
    send.textContent = 'Sending…';
    const { data, error } = await db.from('quality_concerns').insert({ store_id: store.id, issues, date_from: from.value, date_to: to.value, note: note.value.trim() || null,
      barcode_path: barcodePath, evidence_paths: evidencePaths }).select('id').single();
    if (error) { send.disabled = false; send.textContent = 'Send concern'; return toast(/no banana brand/i.test(error.message || '') ? 'This store has no brand or retailer set yet.' : 'Could not send the concern.'); }
    const line = await notify(db, data.id, 'new');
    send.disabled = false; send.textContent = 'Send concern';
    toast('Concern sent to ' + (goesTo.join(' and ') || 'the quality team') + '.' + (line ? ' ' + line : ''), true);
    boxes.forEach((b) => { b.checked = false; }); note.value = ''; barcode.value = ''; hands.value = ''; preview.textContent = ''; checks.forEach(([b]) => { b.checked = false; });
    if (onSent) onSent();
  });
  card.append(el('fieldset', {}, [el('legend', { className: 'label', textContent: 'Problem' }), el('div', { className: 'checks' }, boxes.map((b) => el('label', {}, [b, el('span', { textContent: ISSUES[b.value] })])))]),
    el('div', { className: 'grid-form' }, [fld('From', from), fld('To', to)]), fld('Note', note), opts.evidence ? evidence : '', el('div', { className: 'acts' }, [send]));
  return card;
}

// What the sender sees: their concerns, the status and the brand's reply.
export async function sentList(db, filter, title) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: title || 'Quality concerns sent' })]);
  let q = db.from('quality_concerns').select('id,store_name,retailer,brand_id,issues,date_from,date_to,note,status,reply,replied_at,created_at,sender_email,barcode_path,evidence_paths').order('created_at', { ascending: false }).limit(50);
  if (filter.store_id) q = q.eq('store_id', filter.store_id);
  if (filter.retailer) q = q.ilike('retailer', filter.retailer);
  if (filter.sender_email) q = q.ilike('sender_email', filter.sender_email);
  const { data, error } = await q;
  if (error) { card.append(el('p', { className: 'muted', textContent: 'Could not load concerns.' })); return card; }
  if (!(data || []).length) { card.append(el('p', { className: 'muted', textContent: 'No concerns sent yet.' })); return card; }
  const { data: qaRows } = await db.from('concern_qa').select('*').in('concern_id', data.map((c) => c.id));
  const qaBy = Object.fromEntries((qaRows || []).map((r) => [r.concern_id, r]));
  data.forEach((c) => {
    const qa = qaBy[c.id];
    const [qLabel, qKind] = QA_STATUS[(qa && qa.status) || 'new'];
    const [label, kind] = STATUS[c.status] || [c.status, ''];
    card.append(el('div', { className: 'list-item', style: 'align-items:flex-start' }, [el('div', { className: 'stack', style: 'flex:1;gap:4px' }, [
      el('div', { className: 'q-head' }, [el('strong', { textContent: c.store_name + ' · ' + c.issues.map((i) => ISSUES[i] || i).join(', ') }), el('span', { className: 'chip ' + kind, textContent: label })]),
      el('span', { className: 'small muted', textContent: 'Sent ' + fmt(c.created_at) + ' by ' + (c.sender_email || 'unknown') + ' · dates ' + c.date_from + ' to ' + c.date_to }),
      c.note ? el('span', { className: 'small', textContent: 'Note: ' + c.note }) : '',
      c.retailer ? el('div', { className: 'q-head' }, [el('span', { className: 'small', textContent: c.retailer + ' QA:' }), el('span', { className: 'chip ' + qKind, textContent: qLabel })]) : '',
      qa && qa.findings ? el('div', { className: 'note' }, [el('strong', { textContent: 'DC findings (' + fmt(qa.updated_at) + '): ' }), qa.findings]) : '',
      c.brand_id ? (c.reply ? el('div', { className: 'note' }, [el('strong', { textContent: 'Brand reply' + (c.replied_at ? ' (' + fmt(c.replied_at) + ')' : '') + ': ' }), c.reply]) : el('span', { className: 'small muted', textContent: 'No brand reply yet.' })) : '',
      (c.barcode_path || (c.evidence_paths || []).length) ? el('span', { className: 'small muted', textContent: 'Staff photos: ' + ((c.barcode_path ? 1 : 0) + (c.evidence_paths || []).length) }) : ''])]));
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
      el('span', { className: 'small muted', textContent: 'From ' + SENDER[c.sender_kind || 'admin'] + ' ' + (c.sender_email || '') }),
      c.note ? el('p', { textContent: c.note }) : '',
      el('span', { className: 'small', textContent: countsLine(c) }),
      checksLine(c) ? el('span', { className: 'small', textContent: checksLine(c) }) : '',
      evidenceGrid(db, c),
      (c.photo_paths || []).length ? photoGrid(db, c.photo_paths) : el('span', { className: 'small muted', textContent: 'No shopper photos matched these dates and problems.' }),
      el('div', { className: 'grid-form' }, [el('div', { className: 'field' }, [el('span', { className: 'label', textContent: 'Status' }), status]), el('div', { className: 'field', style: 'grid-column:span 2' }, [el('span', { className: 'label', textContent: 'Reply' }), reply]), save])]));
  });
  return card;
}

// Retailer QA inbox: every concern from this retailer's stores, with the DC findings and a response timer.
export async function qaInbox(db, retailer, toast) {
  const card = el('div', { className: 'card stack' });
  const [{ data, error }, { data: setRows }] = await Promise.all([
    db.from('quality_concerns').select('*').ilike('retailer', retailer).order('created_at', { ascending: false }).limit(150),
    db.from('retailer_qa_settings').select('response_hours').eq('retailer', retailer.toLowerCase())]);
  const hours = ((setRows || [])[0] || {}).response_hours || 48;
  const list = error ? [] : (data || []);
  const { data: qaRows } = list.length ? await db.from('concern_qa').select('*').in('concern_id', list.map((c) => c.id)) : { data: [] };
  const qaBy = Object.fromEntries((qaRows || []).map((r) => [r.concern_id, r]));
  const late = (c) => { const q = qaBy[c.id]; return (!q || q.status === 'new') && Date.now() - new Date(c.created_at).getTime() > hours * 3600000; };
  const open = list.filter((c) => !qaBy[c.id] || qaBy[c.id].status !== 'done').length, overdue = list.filter(late).length;
  card.append(el('div', { className: 'q-head' }, [el('h2', { textContent: retailer + ' QA: concerns from stores' }),
    overdue ? el('span', { className: 'chip bad', textContent: overdue + ' past ' + hours + ' hours' }) : el('span', { className: open ? 'chip brass' : 'chip ok', textContent: open ? open + ' open' : 'All finished' })]),
    el('p', { className: 'small muted', textContent: 'Sent by FieldSpecs, buyers and store managers. Check the product at the DC, then record your findings: the sender and copied people are emailed. Findings are not shown to the brand. Concerns not picked up within ' + hours + ' hours are flagged.' }));
  if (error) { card.append(el('p', { className: 'muted', textContent: 'Could not load concerns.' })); return card; }
  if (!list.length) { card.append(el('p', { className: 'muted', textContent: 'No concerns yet.' })); return card; }
  list.forEach((c) => {
    const q = qaBy[c.id] || { status: 'new' };
    const status = el('select', { ariaLabel: 'QA status', style: 'width:auto' }, Object.entries(QA_STATUS).map(([k, [t]]) => el('option', { value: k, textContent: t, selected: q.status === k })));
    const findings = el('textarea', { rows: 3, maxLength: 2000, value: q.findings || '', ariaLabel: 'DC findings', placeholder: 'What QA found at the DC: lot, case count checked, condition, action taken.' });
    const save = el('button', { className: 'btn primary small', textContent: 'Save and notify sender' });
    save.addEventListener('click', async () => {
      save.disabled = true;
      const { error: e } = await db.rpc('answer_concern_qa', { p_id: c.id, p_status: status.value, p_findings: findings.value });
      if (e) { save.disabled = false; return toast('Could not save.'); }
      const line = await notify(db, c.id, 'qa');
      save.disabled = false;
      toast('Saved.' + (line ? ' ' + line : ''), true);
    });
    card.append(el('div', { className: 'card stack', style: late(c) ? 'border-color:var(--bad, #b42318)' : q.status === 'new' ? 'border-color:var(--brass)' : '' }, [
      el('div', { className: 'q-head' }, [el('strong', { textContent: c.store_name }), el('span', { className: 'small muted', textContent: fmt(c.created_at) + (late(c) ? ' · past ' + hours + ' hours' : '') })]),
      el('span', { textContent: c.issues.map((i) => ISSUES[i] || i).join(', ') + ' · ' + c.date_from + ' to ' + c.date_to }),
      el('span', { className: 'small muted', textContent: 'From ' + SENDER[c.sender_kind || 'admin'] + ' ' + (c.sender_email || '') + (c.brand_id ? ' · also sent to the brand' : '') }),
      c.note ? el('p', { textContent: c.note }) : '',
      evidenceGrid(db, c),
      el('span', { className: 'small', textContent: countsLine(c) }),
      checksLine(c) ? el('span', { className: 'small', textContent: checksLine(c) }) : '',
      (c.photo_paths || []).length ? el('div', { className: 'stack', style: 'gap:6px' }, [el('span', { className: 'label', textContent: 'Shopper photos' }), photoGrid(db, c.photo_paths)]) : '',
      c.reply ? el('div', { className: 'note' }, [el('strong', { textContent: 'Brand reply: ' }), c.reply]) : '',
      el('div', { className: 'grid-form' }, [el('div', { className: 'field' }, [el('span', { className: 'label', textContent: 'QA status' }), status]), el('div', { className: 'field', style: 'grid-column:span 2' }, [el('span', { className: 'label', textContent: 'DC findings' }), findings]), save])]));
  });
  return card;
}
