// Admin: Home Mode and BananaNews tabs.
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const field = (label, input) => el('label', { className: 'stack', style: 'gap:4px' }, [el('span', { className: 'small muted', textContent: label }), input]);
const tile = (label, value, sub) => el('div', { className: 'tile' }, [el('div', { className: 'label', textContent: label }), el('div', { className: 'fig', textContent: String(value) }), sub ? el('div', { className: 'small muted', textContent: sub }) : '']);
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '–');
const num = (v, min, max, w) => el('input', { type: 'number', value: v, min, max, style: 'width:' + (w || 90) + 'px' });
const table = (head, rows, empty) => {
  const tb = el('tbody');
  rows.forEach((r) => tb.append(el('tr', {}, r.map((c) => (c instanceof Node ? el('td', {}, [c]) : el('td', { textContent: c == null ? '–' : String(c) }))))));
  if (!rows.length) tb.append(el('tr', {}, [el('td', { colSpan: head.length, className: 'muted', textContent: empty || 'Nothing yet.' })]));
  return el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, head.map((h) => el('th', { textContent: h })))]), tb])]);
};
const CH = { push: 'Phone notification', email: 'Email', calendar: 'Calendar', inapp: 'In-app', app: 'In the app' };
const OUT = { as_planned: 'Eaten as planned', too_fast: 'Ripened too fast', too_slow: 'Ripened too slowly', problem: 'Problem inside the peel' };
const TRACK = { education: 'Education', school: 'Community and schools', promo: 'In-store promotion', sponsored: 'Sponsored' };
const STAGE = ['', 'Green', 'Firm Ready', 'Ripe Ready', 'Spotty'];
function download(name, rows) {
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const url = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' }));
  const a = el('a', { href: url, download: name + '-' + new Date().toISOString().slice(0, 10) + '.csv' }); document.body.append(a); a.click(); a.remove();
}
async function excel(name, sheets) {
  const XLSX = await import('./vendor/xlsx.mjs');
  const wb = XLSX.utils.book_new();
  sheets.forEach(([title, rows]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), title.slice(0, 31)));
  XLSX.writeFile(wb, name + '-' + new Date().toISOString().slice(0, 10) + '.xlsx');
}

// ======================= Home Mode =======================
export async function homeAdminTab(db, view, toast) {
  const { data: cfg, error } = await db.from('home_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !cfg) { view.append(el('div', { className: 'note err', textContent: 'Could not load the Home Mode settings.' })); return; }
  const chk = (v) => el('input', { type: 'checkbox', checked: !!v });
  const f = { on: chk(cfg.home_on), push: chk(cfg.ch_push), email: chk(cfg.ch_email), cal: chk(cfg.ch_calendar), inapp: chk(cfg.ch_inapp),
    pts: num(cfg.pts_home, 0, 1000), qa: num(cfg.qa_min_bunches, 1, 100000), days: num(cfg.max_days, 1, 30), hour: num(cfg.remind_hour, 8, 19) };
  const sch = {};
  [1, 2, 3, 4].forEach((s) => { const v = (cfg.schedule || {})[s] || [1, 1]; sch[s] = [num(v[0], 0, 14, 70), num(v[1], 0, 14, 70)]; });
  const save = el('button', { className: 'btn primary', textContent: 'Save Home Mode settings' });
  save.addEventListener('click', async () => {
    const schedule = {}; [1, 2, 3, 4].forEach((s) => { schedule[s] = [Number(sch[s][0].value), Number(sch[s][1].value)]; });
    const { error: e } = await db.from('home_settings').update({ home_on: f.on.checked, ch_push: f.push.checked, ch_email: f.email.checked, ch_calendar: f.cal.checked, ch_inapp: f.inapp.checked,
      pts_home: Number(f.pts.value), qa_min_bunches: Number(f.qa.value), max_days: Number(f.days.value), remind_hour: Number(f.hour.value), schedule, updated_at: new Date().toISOString() }).eq('id', 1);
    toast(e ? 'Could not save. Check the numbers.' : 'Home Mode settings saved.', !e);
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Home Mode settings' }),
    el('p', { className: 'small muted', textContent: 'Shoppers who take a bunch home can follow it. Home scans never count toward store reports, ratings or the public ranking. Reminders go out once a day at most, between 8 a.m. and 8 p.m. local time, and stop after the last day or two ignored reminders.' }),
    el('label', { className: 'opt' }, [f.on, el('span', { textContent: 'Home Mode on' })]),
    el('div', { className: 'inline', style: 'gap:14px;flex-wrap:wrap' }, [
      el('label', { className: 'opt' }, [f.push, el('span', { textContent: 'Phone notifications' })]), el('label', { className: 'opt' }, [f.email, el('span', { textContent: 'Email' })]),
      el('label', { className: 'opt' }, [f.cal, el('span', { textContent: 'Calendar' })]), el('label', { className: 'opt' }, [f.inapp, el('span', { textContent: 'In-app' })])]),
    el('div', { className: 'grid-form' }, [field('Points per home check-in (once a day)', f.pts), field('Bunches a brand needs before its QA sees results', f.qa),
      field('Stop reminders after (days)', f.days), field('Reminder hour, local time (8 to 19)', f.hour)]),
    el('strong', { textContent: 'Reminder schedule by stage at purchase' }),
    table(['Bought at', 'First reminder after (days, 0 = same evening)', 'Then every (days, 0 = only once)'], [1, 2, 3, 4].map((s) => ['Stage ' + s + ' ' + STAGE[s], sch[s][0], sch[s][1]])),
    save]));

  // stores
  const { data: stores } = await db.from('stores').select('id,name,city,active,home_mode_on').order('name');
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Home Mode by store' }),
    el('p', { className: 'small muted', textContent: 'Untick a store to stop shoppers starting Home Mode from its scans.' }),
    table(['Store', 'City', 'Home Mode'], (stores || []).map((s) => {
      const c = el('input', { type: 'checkbox', checked: s.home_mode_on !== false, ariaLabel: 'Home Mode at ' + s.name });
      c.addEventListener('change', async () => { const { error: e } = await db.from('stores').update({ home_mode_on: c.checked }).eq('id', s.id); if (e) { c.checked = !c.checked; toast('Could not change.'); } });
      return [s.name + (s.active ? '' : ' (hidden)'), s.city || '', c];
    }), 'No stores yet.')]));

  // tracking
  const days = el('select', { style: 'width:auto' }, [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last year']].map(([d, t]) => el('option', { value: d, textContent: t, selected: d === 30 })));
  const out = el('div', { className: 'stack' });
  view.append(el('div', { className: 'card stack' }, [el('div', { className: 'q-head' }, [el('h2', { textContent: 'Home Mode tracking' }), days]), out]));
  const draw = async () => {
    out.textContent = 'Loading…';
    const [{ data: a, error: e1 }, { data: r }] = await Promise.all([db.rpc('home_admin', { p_days: Number(days.value) }), db.rpc('home_report', { p_brand: null, p_days: Number(days.value) })]);
    out.textContent = '';
    if (e1 || !a) { out.append(el('div', { className: 'note err', textContent: 'Could not load Home Mode tracking.' })); return; }
    const closed = a.closed || {};
    const answered = (r && r.closed_with_answer) || 0, planned = ((r && r.outcomes) || {}).as_planned || 0;
    out.append(el('div', { className: 'tiles' }, [tile('Bunches followed', a.started), tile('Checked at home', a.checked, pct(a.checked, a.started) + ' of followed'),
      tile('Closed with an answer', closed.done || 0), tile('"Eaten as planned"', pct(planned, answered), answered + ' answers'), tile('Phones with notifications on', a.push_phones)]));
    const rem = a.reminders || {}, off = a.turned_off || {};
    out.append(el('h3', { textContent: 'Reminders by channel' }), table(['Channel', 'Sent', 'Opened', 'Failed', 'Turned off from here'],
      ['inapp', 'push', 'email', 'calendar'].map((c) => [CH[c], (rem[c] || {}).sent || 0, (rem[c] || {}).opened || 0, (rem[c] || {}).failed || 0, off[c] || 0]).concat([[CH.app, '', '', '', off.app || 0]])));
    out.append(el('p', { className: 'small muted', textContent: 'Closed without an answer: ' + (closed.expired || 0) + ' after the last day, ' + (closed.ignored || 0) + ' after two ignored reminders, ' + (closed.user || 0) + ' replaced by a newer bunch. Still open: ' + (closed.open || 0) + '.' }));
    out.append(el('h3', { textContent: 'By brand' }), table(['Brand', 'Bunches', 'Answered', 'Eaten as planned', 'Avg days to Ripe Ready'],
      (a.by_brand || []).map((b) => [b.brand, b.bunches, b.answered, pct(b.as_planned, b.answered), b.days_to_ripe])));
    const need = (r && r.needed) || 30;
    out.append(el('h3', { textContent: 'Brand QA access' }), el('p', { className: 'small muted', textContent: 'A brand\'s QA sees "From store to home" once it has ' + need + ' followed bunches in total.' }),
      table(['Brand', 'Followed in total', 'QA sees results'], (a.brand_totals || []).map((b) => [b.brand, b.followed, b.followed >= need ? 'Yes' : 'Not yet'])));
    if (r && !r.locked) {
      const dtr = r.days_to_ripe || {};
      out.append(el('h3', { textContent: 'From store to home (all brands)' }),
        table(['Bought at', 'Avg days to Ripe Ready', 'Bunches behind the figure'], [1, 2].map((s) => ['Stage ' + s + ' ' + STAGE[s], (dtr[s] || {}).days, (dtr[s] || {}).n || 0])),
        table(['Store', 'Bunches', 'Answered', 'Eaten as planned', 'Problems', 'Avg days to Ripe Ready'], (r.stores || []).map((s) => [s.store, s.bunches, s.answered, pct(s.as_planned, s.answered), s.problems, s.days_to_ripe])),
        el('p', { className: 'small muted', textContent: 'Outcomes: ' + Object.keys(OUT).map((k) => OUT[k] + ' ' + (((r.outcomes || {})[k]) || 0)).join(' · ') + '. Shopper observations, not inspections; home temperatures vary.' }));
      const probs = r.problems || [];
      if (probs.length) {
        const grid = el('div', { className: 'photos' });
        probs.forEach((p) => {
          const box = el('figure', { className: 'stack', style: 'margin:0' }, [el('figcaption', { className: 'small', textContent: [p.store, p.brand, 'bought at Stage ' + p.stage_start, p.note].filter(Boolean).join(' · ') })]);
          if (p.photo) db.storage.from('home-photos').createSignedUrl(p.photo, 3600).then(({ data: u }) => { if (u && u.signedUrl) box.prepend(el('img', { src: u.signedUrl, alt: 'Problem found at home', style: 'width:100%;height:160px;object-fit:cover;border-radius:6px' })); });
          grid.append(box);
        });
        out.append(el('h3', { textContent: 'Problems found at home' }), grid);
      }
    }
  };
  days.addEventListener('change', draw);
  draw();
}

// ======================= BananaNews =======================
export async function newsAdminTab(db, view, toast) {
  const [{ data: cfg }, { data: brands }, { data: stores }] = await Promise.all([
    db.from('home_settings').select('news_on,pts_minute').eq('id', 1).maybeSingle(),
    db.from('brands').select('id,name').order('name'),
    db.from('stores').select('id,name,retailer,active').order('name')]);
  // settings + class link
  const on = el('input', { type: 'checkbox', checked: !cfg || cfg.news_on !== false }), pts = num(cfg ? cfg.pts_minute : 2, 0, 1000);
  const save = el('button', { className: 'btn primary', textContent: 'Save' });
  save.addEventListener('click', async () => {
    const { error: e } = await db.from('home_settings').update({ news_on: on.checked, pts_minute: Number(pts.value), updated_at: new Date().toISOString() }).eq('id', 1);
    toast(e ? 'Could not save.' : 'BananaNews settings saved.', !e);
  });
  const base = 'https://mybanana.app/news/';
  const linkRow = (label, url) => {
    const b = el('button', { className: 'btn small', textContent: 'Copy' });
    b.addEventListener('click', () => { navigator.clipboard.writeText(url).then(() => toast('Link copied.', true), () => toast(url, true)); });
    return el('div', { className: 'inline', style: 'gap:8px;flex-wrap:wrap' }, [el('span', { className: 'small', textContent: label + ': ' }), el('code', { textContent: url }), b]);
  };
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'BananaNews and In a Banana Minute' }),
    el('label', { className: 'opt' }, [on, el('span', { textContent: 'BananaNews on' })]),
    el('div', { className: 'grid-form' }, [field('Points for finishing a minute (once per piece, inside the daily cap; never for schools)', pts), save]),
    el('strong', { textContent: 'Class links (school segment)' }),
    el('p', { className: 'small muted', textContent: 'A teacher shares a link or prints it as a QR code. It opens the school minutes only: no sign-in, no points, nothing stored about students. Sponsors may be credited ("Brought to you by…") but may not advertise products to students.' }),
    linkRow('Middle school', base + '?level=middle'), linkRow('High school', base + '?level=high'), linkRow('College', base + '?level=college'), linkRow('All', base)]));

  // library
  const lib = el('div', { className: 'stack' });
  const editor = el('div', { className: 'stack' });
  const add = el('button', { className: 'btn primary', textContent: 'New piece' });
  add.addEventListener('click', () => edit(null));
  view.append(el('div', { className: 'card stack' }, [el('div', { className: 'q-head' }, [el('h2', { textContent: 'Content library' }), add]), editor, lib]));
  async function loadLib() {
    lib.textContent = 'Loading…';
    const { data, error } = await db.from('news_items').select('*').order('updated_at', { ascending: false });
    lib.textContent = '';
    if (error) { lib.append(el('div', { className: 'note err', textContent: 'Could not load the library.' })); return; }
    lib.append(table(['Title', 'Track', 'Status', 'Dates', ''], (data || []).map((x) => {
      const acts = el('div', { className: 'inline', style: 'gap:6px;flex-wrap:wrap' });
      const b = (t, fn) => { const k = el('button', { className: 'btn small', textContent: t }); k.addEventListener('click', fn); acts.append(k); };
      b('Edit', () => edit(x));
      if (x.status !== 'live') b('Go live', () => setStatus(x, 'live'));
      if (x.status === 'live') b('Pause', () => setStatus(x, 'paused'));
      b('Delete', async () => { if (!confirm('Delete "' + x.title + '" and its counts?')) return; const { error: e } = await db.from('news_items').delete().eq('id', x.id); toast(e ? 'Could not delete.' : 'Deleted.', !e); loadLib(); });
      return [x.title + (x.featured ? ' ★' : ''), TRACK[x.track] + (x.sponsor_name ? ' · ' + x.sponsor_name : ''), x.status, [x.starts_on, x.ends_on].filter(Boolean).join(' to ') || 'Always', acts];
    }), 'No pieces yet. Choose New piece.'));
  }
  async function setStatus(x, status) {
    const { error: e } = await db.from('news_items').update({ status, updated_at: new Date().toISOString() }).eq('id', x.id);
    toast(e ? 'Could not change.' : status === 'live' ? 'Live for shoppers.' : 'Paused.', !e); loadLib();
  }
  function edit(x) {
    x = x || { track: 'education', media: 'card', status: 'draft' };
    editor.textContent = '';
    const i = (v, ph, max) => el('input', { type: 'text', value: v || '', placeholder: ph || '', maxLength: max || 300 });
    const ta = (v, rows, max) => el('textarea', { value: v || '', rows, maxLength: max || 1500 });
    const sel = (v, opts) => el('select', {}, opts.map(([k, t]) => el('option', { value: k, textContent: t, selected: k === v })));
    const f = {
      track: sel(x.track, Object.entries(TRACK)), title: i(x.title, 'Short title', 120), body: ta(x.body, 4),
      media: sel(x.media, [['card', 'Card (text and photo)'], ['audio', 'Audio clip'], ['video', 'Video']]),
      media_url: i(x.media_url, 'https://… (audio or video file or page)'), image_url: i(x.image_url, 'https://… photo'),
      link_url: i(x.link_url, 'https://…'), link_label: i(x.link_label, 'Button text, e.g. Get the recipe', 40), sponsor: i(x.sponsor_name, 'Sponsor name', 80),
      brand: sel(x.brand_id || '', [['', 'No brand']].concat((brands || []).map((b) => [b.id, b.name]))),
      retailer: i(x.retailer, 'Retailer (blank = all)', 80),
      guide: ta(x.teacher_guide, 3), questions: ta((x.questions || []).join('\n'), 2, 1000),
      starts: el('input', { type: 'date', value: x.starts_on || '' }), ends: el('input', { type: 'date', value: x.ends_on || '' }),
      featured: el('input', { type: 'checkbox', checked: !!x.featured }), status: sel(x.status, [['draft', 'Draft'], ['live', 'Live'], ['paused', 'Paused']]),
    };
    const stageBoxes = [1, 2, 3, 4].map((s) => el('input', { type: 'checkbox', value: s, checked: (x.stages || []).includes(s) }));
    const levelBoxes = ['middle', 'high', 'college'].map((l) => el('input', { type: 'checkbox', value: l, checked: (x.school_levels || []).includes(l) }));
    const storeBoxes = (stores || []).map((s) => el('input', { type: 'checkbox', value: s.id, checked: (x.store_ids || []).includes(s.id) }));
    const storeList = el('div', { className: 'stack', style: 'gap:2px;max-height:180px;overflow:auto;border:1px solid #ddd;border-radius:6px;padding:6px' },
      (stores || []).map((s, k) => el('label', { className: 'opt' }, [storeBoxes[k], el('span', { textContent: s.name + (s.retailer ? ' · ' + s.retailer : '') })])));
    const rule = el('p', { className: 'small note', style: 'margin:0' });
    const schoolOnly = el('div', { className: 'stack' }, [el('strong', { textContent: 'School segment' }), el('div', { className: 'inline', style: 'gap:12px' }, levelBoxes.map((b, k) => el('label', { className: 'opt' }, [b, el('span', { textContent: ['Middle school', 'High school', 'College'][k] })]))),
      field('Teacher guide', f.guide), field('Discussion questions (one per line, up to two is best)', f.questions)]);
    const linkPart = el('div', { className: 'grid-form' }, [field('Link', f.link_url), field('Link button text', f.link_label)]);
    const showRules = () => {
      const t = f.track.value;
      schoolOnly.hidden = t !== 'school'; linkPart.hidden = t === 'school';
      rule.textContent = t === 'school' ? 'Education only. No product ads, no links to buy, no sign-in or points. A sponsor may be credited by name.'
        : t === 'sponsored' ? 'Every sponsored piece shows "Sponsored" and the sponsor\'s name. Sponsors never change scan results, stages or tips. No health or weight-loss claims.'
        : t === 'promo' ? 'Pick the store or stores running the offer. Only those stores\' shoppers see it.'
        : 'No medical or weight-loss claims. No brand or retailer logos without written permission.';
    };
    f.track.addEventListener('change', showRules); showRules();
    const saveBtn = el('button', { className: 'btn primary', textContent: x.id ? 'Save changes' : 'Add piece' });
    const cancel = el('button', { className: 'btn', textContent: 'Cancel' }); cancel.addEventListener('click', () => { editor.textContent = ''; });
    saveBtn.addEventListener('click', async () => {
      const t = f.track.value;
      const row = { track: t, title: f.title.value.trim(), body: f.body.value.trim() || null, media: f.media.value,
        media_url: f.media_url.value.trim() || null, image_url: f.image_url.value.trim() || null,
        link_url: t === 'school' ? null : f.link_url.value.trim() || null, link_label: t === 'school' ? null : f.link_label.value.trim() || null,
        sponsor_name: f.sponsor.value.trim() || null, brand_id: f.brand.value || null, retailer: f.retailer.value.trim() || null,
        stages: stageBoxes.filter((b) => b.checked).map((b) => Number(b.value)),
        school_levels: t === 'school' ? levelBoxes.filter((b) => b.checked).map((b) => b.value) : null,
        teacher_guide: t === 'school' ? f.guide.value.trim() || null : null,
        questions: t === 'school' ? f.questions.value.split('\n').map((q) => q.trim()).filter(Boolean) : null,
        store_ids: storeBoxes.filter((b) => b.checked).map((b) => b.value),
        starts_on: f.starts.value || null, ends_on: f.ends.value || null, featured: f.featured.checked, status: f.status.value, updated_at: new Date().toISOString() };
      if (!row.title) return toast('Add a title.');
      if (t === 'sponsored' && !row.sponsor_name) return toast('Sponsored pieces need the sponsor\'s name.');
      if (t === 'promo' && !row.store_ids.length) return toast('Pick the store running the offer.');
      for (const u of [row.media_url, row.image_url, row.link_url]) if (u && !/^https:\/\//.test(u)) return toast('Links must start with https://');
      if (!row.store_ids.length) row.store_ids = null;
      if (!row.stages.length) row.stages = null;
      const q = x.id ? db.from('news_items').update(row).eq('id', x.id) : db.from('news_items').insert(row);
      const { error: e } = await q;
      if (e) return toast('Could not save: ' + e.message);
      toast('Saved.', true); editor.textContent = ''; loadLib();
    });
    editor.append(el('div', { className: 'card stack', style: 'border:2px solid #e0b324' }, [el('h3', { textContent: x.id ? 'Edit piece' : 'New piece' }), rule,
      el('div', { className: 'grid-form' }, [field('Track', f.track), field('Status', f.status), field('Title', f.title), field('Format', f.media)]),
      field('Text (a minute to read: about 150 words or fewer)', f.body),
      el('div', { className: 'grid-form' }, [field('Audio or video link', f.media_url), field('Photo link', f.image_url), field('Sponsor (shown by name)', f.sponsor), field('From brand', f.brand)]),
      linkPart, schoolOnly,
      el('strong', { textContent: 'Who sees it' }),
      el('div', { className: 'inline', style: 'gap:12px;flex-wrap:wrap' }, [el('span', { className: 'small muted', textContent: 'Stages (none = all):' })].concat(stageBoxes.map((b, k) => el('label', { className: 'opt' }, [b, el('span', { textContent: 'Stage ' + (k + 1) })])))),
      el('div', { className: 'grid-form' }, [field('Retailer', f.retailer), field('Starts', f.starts), field('Ends', f.ends), el('label', { className: 'opt' }, [f.featured, el('span', { textContent: 'Feature on the home screen' })])]),
      field('Stores (none = all stores)', storeList),
      el('div', { className: 'inline', style: 'gap:8px' }, [saveBtn, cancel])]));
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  loadLib();

  // reports
  const today = new Date().toISOString().slice(0, 10), monthAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const from = el('input', { type: 'date', value: monthAgo }), to = el('input', { type: 'date', value: today });
  const out = el('div', { className: 'stack' });
  const run = el('button', { className: 'btn', textContent: 'Show' });
  view.append(el('div', { className: 'card stack' }, [el('div', { className: 'q-head' }, [el('h2', { textContent: 'BananaNews reports' }),
    el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' }, [from, to, run])]), out]));
  let last = null;
  const draw = async () => {
    out.textContent = 'Loading…';
    const { data, error } = await db.rpc('news_report', { p_from: from.value || null, p_to: to.value || null });
    out.textContent = '';
    if (error || !data) { out.append(el('div', { className: 'note err', textContent: 'Could not load the report.' })); return; }
    last = data;
    const items = data.items || [], sp = data.sponsor || [];
    const itemRows = items.map((x) => [x.title, TRACK[x.track], x.sponsor || '', x.status, x.views, x.viewers, x.done, x.taps, x.points]);
    const spRows = sp.map((r) => [r.sponsor, TRACK[r.track], r.month, r.store, r.region || '', r.views, r.done, r.taps]);
    const tools = el('div', { className: 'inline no-print', style: 'gap:8px;flex-wrap:wrap' });
    const tb = (t, fn) => { const b = el('button', { className: 'btn small', textContent: t }); b.addEventListener('click', fn); tools.append(b); };
    const H1 = ['Title', 'Track', 'Sponsor', 'Status', 'Views', 'Phones', 'Finished', 'Taps', 'Points given'];
    const H2 = ['Sponsor', 'Track', 'Month', 'Store', 'Region', 'Views', 'Finished', 'Taps'];
    tb('Download Excel', () => excel('banananews-report', [['Pieces', [H1].concat(itemRows)], ['Sponsor report', [H2].concat(spRows)]]));
    tb('Download CSV (sponsor report)', () => download('banananews-sponsor-report', [H2].concat(spRows)));
    tb('Print or save as PDF', () => window.print());
    out.append(tools, el('h3', { textContent: 'Each piece' }), table(H1, itemRows, 'No pieces yet.'),
      el('h3', { textContent: 'Sponsor report (sponsored, store promotions and schools), by month and store' }), table(H2, spRows, 'No views in this period.'),
      el('p', { className: 'small muted', textContent: 'Counts only: a piece was seen, finished or tapped on a phone. School views are counted with nothing about the student.' }));
  };
  run.addEventListener('click', draw);
  draw();
}
