// "Teach the coach": store staff and FieldSpecs add photos of bananas at a known stage (1 to 4).
// Each photo is measured on the phone (same reader as shopper scans), uploaded, and waits for My Banana to approve it.
// Only approved photos are added to the reference pictures the coach grades against.
import { PHOTO_BUCKET, STAGES, SCAN } from './config.js';
import { readSource } from './reader.js';

const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const fmt = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const STATUS = { pending: ['Waiting for review', 'brass'], approved: ['Teaching the coach', 'ok'], rejected: ['Not used', ''] };

function loadImage(file) {
  return new Promise((res, rej) => { const url = URL.createObjectURL(file), im = new Image(); im.onload = () => res([im, url]); im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('unreadable')); }; im.src = url; });
}

export function teachCard(db, store, toast) {
  const card = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Teach the coach: stage photos' + (store ? ' · ' + store.name : '') }),
    el('p', { className: 'small muted', textContent: 'The coach grades color by comparing with real photos of each stage. Add photos of bananas you are sure of. My Banana checks every photo before the coach learns from it.' })]);
  let stage = null;
  const stageBtns = STAGES.map((s) => {
    const b = el('button', { className: 'btn', type: 'button', style: 'justify-content:flex-start;gap:10px;text-align:left' }, [
      el('span', { className: 'swatch', style: 'width:28px;height:28px;flex:none;border-radius:4px;background:' + s.fill }),
      el('span', {}, [el('strong', { textContent: 'Stage ' + s.num + ': ' + s.name }), el('span', { className: 'small muted', style: 'display:block', textContent: s.desc })])]);
    b.addEventListener('click', () => { stage = s; stageBtns.forEach((x) => { x.removeAttribute('aria-pressed'); x.style.outline = ''; x.style.background = ''; }); b.setAttribute('aria-pressed', 'true'); b.style.outline = '3px solid var(--navy)'; b.style.background = 'var(--navy-tint)'; input.disabled = false; msg.textContent = 'Stage ' + s.num + ' picked. Now take or choose the photos.'; });
    return b;
  });
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, disabled: true, id: 'teach-files' });
  const msg = el('p', { className: 'small', textContent: '' });
  const thumbs = el('div', { className: 'photos' });
  input.addEventListener('change', async () => {
    const files = [...(input.files || [])].slice(0, 12);
    if (!files.length || !stage || !store) return;
    const { data: me } = await db.auth.getUser();
    const uid = me && me.user && me.user.id;
    if (!uid) return toast('Sign in again, then add the photos.');
    input.disabled = true; let ok = 0, noBanana = 0, failed = 0;
    for (let i = 0; i < files.length; i++) {
      msg.textContent = 'Checking photo ' + (i + 1) + ' of ' + files.length + '…';
      let url;
      try {
        const [img, u] = await loadImage(files[i]); url = u;
        const w = img.naturalWidth, h = img.naturalHeight;
        const r = readSource(img, w, h, true, true);
        if (!r || !r.ok) { noBanana++; URL.revokeObjectURL(url); continue; }
        const sc = Math.min(1, SCAN.photoMaxSide / Math.max(w, h));
        const cv = el('canvas', { width: Math.round(w * sc), height: Math.round(h * sc) });
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const blob = await new Promise((res) => cv.toBlob((b) => res(b), 'image/jpeg', 0.8));
        const path = 'reference/sub/' + uid + '/' + crypto.randomUUID() + '.jpg';
        const up = await db.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
        if (up.error) { failed++; URL.revokeObjectURL(url); continue; }
        const { error } = await db.from('reference_submissions').insert({ store_id: store.id, stage: stage.num, hue: r.hue, spot: r.spot || 0, l: r.L || 0, chroma: r.chroma || 0, cct: (r.light && r.light.cct) || 0, photo_path: path });
        if (error) { failed++; URL.revokeObjectURL(url); continue; }
        ok++;
        thumbs.append(el('div', {}, [el('img', { src: url, alt: 'Stage ' + stage.num + ' photo' }), el('span', { className: 'small muted', textContent: 'Stage ' + stage.num + ' · sent' })]));
      } catch (e) { failed++; if (url) URL.revokeObjectURL(url); }
    }
    input.value = ''; input.disabled = false;
    msg.textContent = ok + ' of ' + files.length + ' sent for review as Stage ' + stage.num + '.' + (noBanana ? ' ' + noBanana + ' had no clear banana: fill the frame with the fruit.' : '') + (failed ? ' ' + failed + ' did not upload: check the connection and try again.' : '');
    toast(ok ? ok + ' photo' + (ok > 1 ? 's' : '') + ' sent for review. Thank you.' : 'No photos were sent.', ok > 0);
    drawMine();
  });
  const mine = el('div', { className: 'stack' });
  const drawMine = async () => {
    const { data } = await db.from('reference_submissions').select('stage,status,created_at').order('created_at', { ascending: false }).limit(500);
    const rows = data || [];
    mine.textContent = '';
    if (!rows.length) return;
    const c = { pending: 0, approved: 0, rejected: 0 }; rows.forEach((r) => { c[r.status]++; });
    mine.append(el('div', { className: 'q-head' }, [el('span', { className: 'label', textContent: 'Your photos' }),
      el('span', { className: 'small', textContent: c.approved + ' teaching the coach · ' + c.pending + ' waiting for review' + (c.rejected ? ' · ' + c.rejected + ' not used' : '') })]),
      el('p', { className: 'small muted', textContent: 'Last sent ' + fmt(rows[0].created_at) + '. By stage: ' + STAGES.map((s) => 'Stage ' + s.num + ' ' + rows.filter((r) => r.stage === s.num && r.status !== 'rejected').length).join(' · ') }));
  };
  card.append(
    el('span', { className: 'label', textContent: '1. Pick the stage the bananas are' }),
    el('div', { className: 'stack', style: 'gap:8px' }, stageBtns),
    el('div', { className: 'field' }, [el('label', { className: 'label', htmlFor: 'teach-files', textContent: '2. Take or choose photos (up to 12 at a time)' }), input]),
    el('ul', { className: 'small muted', style: 'margin:0;padding-left:20px' }, [
      el('li', { textContent: 'One stage per batch. If a bunch is between stages, skip it.' }),
      el('li', { textContent: 'Fill the frame with the bananas, in the store\'s normal light. No flash.' }),
      el('li', { textContent: 'Different bunches and different days help the coach most.' })]),
    msg, thumbs, mine);
  if (!store) { input.disabled = true; stageBtns.forEach((b) => { b.disabled = true; }); }
  drawMine();
  return card;
}
