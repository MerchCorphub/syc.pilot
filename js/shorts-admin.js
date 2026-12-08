// Admin: Shorts. Upload short video ads, choose the button each one shows, put them live, and see views and
// click-throughs into the app. Views = played 2 seconds or more; clicks = taps on the Short's button.
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const field = (label, input) => el('label', { className: 'stack', style: 'gap:4px' }, [el('span', { className: 'small muted', textContent: label }), input]);
const tile = (label, fig, sub) => el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: label }), el('span', { className: 'fig', textContent: String(fig) }), sub ? el('span', { className: 'small muted', textContent: sub }) : '']);
const pct = (a, b) => (b ? (Math.round((a / b) * 1000) / 10) + '%' : '–');
const TARGET = { scan: 'Scan my bananas (start a scan)', ask: 'Ask MyBanana', news: 'BananaNews', coupons: 'Coupons', home: 'Home screen', link: 'A web link (https)' };
const MAX = 50 * 1024 * 1024;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
function csv(name, rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /^[=+\-@]/.test(s) ? "'" + s : /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const a = el('a', { href: URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' })), download: name + '-' + new Date().toISOString().slice(0, 10) + '.csv' });
  document.body.append(a); a.click(); a.remove();
}

export async function shortsAdminTab(db, view, toast) {
  const pub = (p) => (p ? db.storage.from('shorts').getPublicUrl(p).data.publicUrl : null);
  // ---------- report ----------
  const today = new Date().toISOString().slice(0, 10), monthAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const from = el('input', { type: 'date', value: monthAgo }), to = el('input', { type: 'date', value: today });
  const run = el('button', { className: 'btn', textContent: 'Show' });
  const out = el('div', { className: 'stack' });
  const resultsCard = el('div', { className: 'card stack' }, [el('div', { className: 'q-head' }, [el('h2', { textContent: 'Shorts results' }), el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' }, [from, to, run])]),
    el('p', { className: 'small muted', style: 'margin:0', textContent: 'A view is counted when a Short\'s link plays the video for 2 seconds; a click-through when the viewer taps the Short\'s button into the app. Each phone counts once per Short per 30 minutes. Phones are counted, not people.' }), out]);
  let stats = {};
  async function report() {
    out.textContent = 'Loading…';
    const { data, error } = await db.rpc('shorts_report', { p_from: from.value || null, p_to: to.value || null });
    out.textContent = '';
    if (error || !data) { out.append(el('div', { className: 'note err', textContent: 'Could not load Shorts results.' })); return; }
    stats = Object.fromEntries((data.shorts || []).map((s) => [s.id, s]));
    const tot = (data.shorts || []).reduce((t, s) => ({ v: t.v + s.views, c: t.c + s.clicks, d: t.d + s.completes }), { v: 0, c: 0, d: 0 });
    const head = ['Short', 'Status', 'Views', 'Phones', 'Watched to end', 'Click-throughs', 'Click-through rate'];
    const rows = (data.shorts || []).map((s) => [s.title, s.status, s.views, s.phones, s.completes, s.clicks, pct(s.clicks, s.views)]);
    const dl = el('button', { className: 'btn small no-print', textContent: 'Download CSV' }); dl.addEventListener('click', () => csv('shorts-results', [head].concat(rows)));
    const pr = el('button', { className: 'btn small no-print', textContent: 'Print or save as PDF' }); pr.addEventListener('click', () => window.print());
    out.append(el('div', { className: 'tiles' }, [tile('Views', tot.v), tile('Click-throughs', tot.c), tile('Click-through rate', pct(tot.c, tot.v), 'clicks ÷ views'), tile('Watched to the end', pct(tot.d, tot.v), tot.d + ' completes')]),
      el('div', { className: 'inline', style: 'gap:8px' }, [dl, pr]), tbl(head, rows, 'No Shorts yet.'),
      el('div', { className: 'grid-form', style: 'align-items:start' }, [
        el('div', { className: 'stack' }, [el('strong', { className: 'small', textContent: 'By day' }), tbl(['Day', 'Views', 'Clicks'], (data.by_day || []).map((d) => [d.day, d.views, d.clicks]), 'No views in this period.')]),
        el('div', { className: 'stack' }, [el('strong', { className: 'small', textContent: 'By store (the store set on the phone)' }), tbl(['Store', 'Views', 'Clicks'], (data.by_store || []).map((d) => [d.store, d.views, d.clicks]), 'No views in this period.')])]));
    loadList();
  }
  run.addEventListener('click', report);

  // ---------- upload ----------
  const file = el('input', { type: 'file', accept: 'video/mp4,video/webm,video/quicktime' });
  const poster = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
  const title = el('input', { type: 'text', maxLength: 80, placeholder: 'For example: Pick the right banana in 3 seconds' });
  const caption = el('input', { type: 'text', maxLength: 200, placeholder: 'One line under the video (optional)' });
  const cta = el('input', { type: 'text', maxLength: 40, value: 'Scan my bananas' });
  const target = el('select', {}, Object.entries(TARGET).map(([k, t]) => el('option', { value: k, textContent: t })));
  const link = el('input', { type: 'text', placeholder: 'https://…', hidden: true });
  const sponsor = el('input', { type: 'text', maxLength: 80, placeholder: 'Sponsor name, if paid (shows "Sponsored")' });
  const status = el('select', {}, [['live', 'Live: the link works'], ['draft', 'Draft: the link shows "not available"']].map(([k, t]) => el('option', { value: k, textContent: t })));
  const starts = el('input', { type: 'date' }), ends = el('input', { type: 'date' });
  const line = el('p', { className: 'small muted', style: 'margin:0' });
  const up = el('button', { className: 'btn primary', textContent: 'Upload Short' });
  target.addEventListener('change', () => { link.hidden = target.value !== 'link'; });
  up.addEventListener('click', async () => {
    const f = file.files[0];
    if (!f) return toast('Choose a video file.');
    if (f.size > MAX) return toast('That video is ' + Math.round(f.size / 1048576) + ' MB. The limit is 50 MB: shorten or compress it first.');
    if (title.value.trim().length < 2) return toast('Add a title.');
    if (target.value === 'link' && !/^https:\/\//.test(link.value.trim())) return toast('The link must start with https://');
    up.disabled = true; line.textContent = 'Uploading video… keep this page open.';
    const ext = (f.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp4';
    const vpath = 'v/' + uid() + '.' + ext;
    const v = await db.storage.from('shorts').upload(vpath, f, { contentType: f.type || 'video/mp4', upsert: false });
    if (v.error) { up.disabled = false; line.textContent = ''; return toast('Upload failed: ' + v.error.message); }
    let ppath = null;
    if (poster.files[0]) { const p = 'p/' + uid() + '.' + (poster.files[0].type.split('/')[1] || 'jpg'); const r = await db.storage.from('shorts').upload(p, poster.files[0], { contentType: poster.files[0].type, upsert: false }); if (!r.error) ppath = p; }
    const { error } = await db.from('shorts').insert({ title: title.value.trim(), caption: caption.value.trim() || null, video_path: vpath, poster_path: ppath, cta_label: cta.value.trim() || 'Scan my bananas',
      cta_target: target.value, cta_url: target.value === 'link' ? link.value.trim() : null, sponsor_name: sponsor.value.trim() || null, status: status.value, starts_on: starts.value || null, ends_on: ends.value || null });
    up.disabled = false; line.textContent = '';
    if (error) { await db.storage.from('shorts').remove([vpath].concat(ppath ? [ppath] : [])); return toast('Could not save: ' + error.message); }
    toast(status.value === 'live' ? 'Uploaded. Copy its link from Your Shorts below.' : 'Uploaded as a draft. Set it live before you share the link.', true);
    [file, poster, title, caption, sponsor, link, starts, ends].forEach((x) => { x.value = ''; });
    report();
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Upload a Short' }),
    el('p', { className: 'small muted', style: 'margin:0', textContent: 'Vertical video (9:16) works best, 15 to 60 seconds, MP4, up to 50 MB. Each Short gets its own link to post on social media, in texts or as a QR code. The link plays the video with your button into the app. Paid placements show "Sponsored" and the sponsor\'s name. No brand or retailer logos without written permission.' }),
    el('div', { className: 'grid-form' }, [field('Video file', file), field('Cover image (optional)', poster), field('Title', title), field('Caption', caption)]),
    el('div', { className: 'grid-form' }, [field('Button text', cta), field('Button opens', target), field('Link', link), field('Sponsor', sponsor)]),
    el('div', { className: 'grid-form' }, [field('Status', status), field('Show from (optional)', starts), field('Show until (optional)', ends)]), up, line]));

  // ---------- library ----------
  const lib = el('div', { className: 'stack' });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Your Shorts' }), lib]));
  async function loadList() {
    const { data, error } = await db.from('shorts').select('*').order('sort').order('created_at', { ascending: false });
    lib.textContent = '';
    if (error) { lib.append(el('div', { className: 'note err', textContent: 'Could not load Shorts.' })); return; }
    if (!data.length) { lib.append(el('p', { className: 'muted', textContent: 'No Shorts yet. Upload one above.' })); return; }
    data.forEach((s) => {
      const st = stats[s.id] || { views: 0, clicks: 0, completes: 0 };
      const vid = el('video', { src: pub(s.video_path), poster: pub(s.poster_path) || '', controls: true, playsInline: true, preload: 'metadata', style: 'width:120px;height:213px;object-fit:cover;border-radius:10px;background:#000;flex:none' });
      const acts = el('div', { className: 'inline', style: 'gap:6px;flex-wrap:wrap' });
      const b = (t, fn) => { const x = el('button', { className: 'btn small', textContent: t }); x.addEventListener('click', fn); acts.append(x); };
      const set = async (row, msg) => { const { error: e } = await db.from('shorts').update({ ...row, updated_at: new Date().toISOString() }).eq('id', s.id); toast(e ? 'Could not change.' : msg, !e); report(); };
      const share = 'https://mybanana.app/s/?id=' + s.id;
      b('Copy link', () => { navigator.clipboard.writeText(share).then(() => toast(s.status === 'live' ? 'Link copied.' : 'Link copied. Set this Short live before you share it.', true), () => prompt('Copy this link', share)); });
      if (s.status !== 'live') b('Go live', () => set({ status: 'live' }, 'Live: the link works.'));
      if (s.status === 'live') b('Pause', () => set({ status: 'paused' }, 'Paused: the link shows "not available".'));
      b('Edit text', async () => {
        const t = prompt('Title', s.title); if (t === null) return;
        const c = prompt('Button text', s.cta_label); if (c === null) return;
        const cap = prompt('Caption (leave blank for none)', s.caption || ''); if (cap === null) return;
        set({ title: t.trim().slice(0, 80) || s.title, cta_label: c.trim().slice(0, 40) || s.cta_label, caption: cap.trim().slice(0, 200) || null }, 'Saved.');
      });
      b('Delete', async () => {
        if (!confirm('Delete "' + s.title + '" and its results?')) return;
        const { error: e } = await db.from('shorts').delete().eq('id', s.id);
        if (!e) await db.storage.from('shorts').remove([s.video_path].concat(s.poster_path ? [s.poster_path] : []));
        toast(e ? 'Could not delete.' : 'Deleted.', !e); report();
      });
      lib.append(el('div', { className: 'card', style: 'display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap' }, [vid, el('div', { className: 'stack', style: 'flex:1;min-width:220px' }, [
        el('div', { className: 'q-head' }, [el('strong', { textContent: s.title }), el('span', { className: 'chip ' + (s.status === 'live' ? 'ok' : 'brass'), textContent: s.status })]),
        s.caption ? el('span', { className: 'small', textContent: s.caption }) : '',
        el('span', { className: 'small muted', textContent: 'Button: "' + s.cta_label + '" → ' + (TARGET[s.cta_target] || s.cta_target) + (s.cta_url ? ' (' + s.cta_url + ')' : '') + (s.sponsor_name ? ' · Sponsored by ' + s.sponsor_name : '') }),
        el('code', { className: 'small', style: 'word-break:break-all', textContent: 'https://mybanana.app/s/?id=' + s.id }),
        el('span', { className: 'small muted', textContent: (s.starts_on || s.ends_on ? 'Shows ' + (s.starts_on || 'now') + ' to ' + (s.ends_on || 'no end date') : 'No date limits') }),
        el('div', { className: 'tiles' }, [tile('Views', st.views), tile('Click-throughs', st.clicks), tile('Rate', pct(st.clicks, st.views))]), acts])]));
    });
  }
  function tbl(head, rows, empty) {
    return el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, head.map((h) => el('th', { textContent: h })))]),
      el('tbody', {}, rows.length ? rows.map((r) => el('tr', {}, r.map((c) => el('td', { textContent: c == null ? '–' : String(c) })))) : [el('tr', {}, [el('td', { colSpan: head.length, className: 'muted', textContent: empty })])])])]);
  }
  view.append(resultsCard);
  report();
}
