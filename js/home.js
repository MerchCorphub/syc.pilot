// Home Mode and BananaNews for the shopper app.
// Home Mode: follow a bunch from the store to the kitchen. Reminders (in-app, calendar, email, phone notification)
// bring the shopper back for a quick home scan; each check-in shows the stage, the change since the store, a storage
// tip, and earns points. Home scans never count toward store reports, ratings or the public ranking.
// BananaNews: "In a Banana Minute" pieces on the home screen, the result screen, home check-ins and the BananaNews page.
import { STAGES } from './config.js';

// Web push public key (the private key stays on the server).
const VAPID_PUBLIC = 'BKBPwLq07Li_klKGkEsVXeuud_7zjBGwOsIvuHeSHvMPZbI8kRXQOg0zoQ3ePQoC80Y4iwBlbB1kAJfHCHmypR4';
// Mirrors the default reminder schedule (admin can change the server one): [first after N days, then every N days]
const SCHEDULE = { 1: [2, 2], 2: [1, 1], 3: [1, 1], 4: [0, 0] };
const PLAN_DAYS = { today: 0, tomorrow: 1, '2_3_days': 2.5, later_this_week: 5 };
const OUTCOME = { as_planned: 'Eaten as planned', too_fast: 'Ripened too fast', too_slow: 'Ripened too slowly', problem: 'Problem inside the peel' };
const TIP = {
  fast: 'Ripening too fast: keep bananas away from apples and avocados. Once ripe, put them in the fridge. The peel darkens, but the fruit inside stays good.',
  slow: 'Ripening too slowly: put them in a paper bag with an apple, at room temperature.',
  green: 'Green bananas: keep them out of the fridge until they are ripe. Cold stops them ripening properly.',
  ready: 'Ready to eat. To keep them a few more days, put them in the fridge. The peel darkens, but the fruit inside stays good.',
  spotty: 'Spotty bananas are at their sweetest. Great for banana bread, smoothies and pancakes, or peel and freeze them for later.',
};
const SOON = { 1: 'about 3 to 5 days to Ripe Ready at room temperature', 2: 'about 1 to 2 days to Ripe Ready at room temperature' };

export function initHome(ctx) {
  const { db, $, el, state, toast } = ctx;
  let status = null;           // last home_status
  let followBunch = null;      // bunch on the reminders screen
  let closeBunch = null;       // bunch being finished
  let closePhoto = null;       // Blob for "problem inside the peel"
  let newsCache = null, newsAt = 0;
  const seen = new Set();      // minute views logged this visit
  const stageOf = (n) => STAGES.find((s) => s.num === Number(n)) || STAGES[0];
  const dayCount = (iso) => Math.max(0, (Date.now() - new Date(iso).getTime()) / 86400000);
  const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const pushReady = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  // ---------- home screen card ----------
  async function refresh() {
    const card = $('home-card');
    try { const { data } = await db.rpc('home_status', { p_device: state.deviceId }); status = data || null; } catch (e) { /* keep the last */ }
    if (!status || !status.on) { card.hidden = true; return status; }
    const list = $('home-list'); list.textContent = '';
    const open = status.open || [];
    card.hidden = !open.length;
    open.forEach((b) => {
      const st = stageOf(b.last_stage);
      const day = Math.floor(dayCount(b.started_at));
      const check = el('button', { className: 'btn primary small', textContent: 'Check now' });
      check.addEventListener('click', () => { const rid = (status.inapp || {})[b.id]; if (rid) db.rpc('home_opened', { p_reminder: rid }).then(() => {}, () => {}); startCheckin(b); });
      const rem = el('button', { className: 'btn small', textContent: 'Reminders' });
      rem.addEventListener('click', () => openFollow(b));
      const fin = el('button', { className: 'btn small', textContent: 'Finished' });
      fin.addEventListener('click', () => openClose(b));
      list.append(el('div', { className: 'stack', style: 'gap:8px;border-top:1px solid var(--line, #e6e1d3);padding-top:10px' }, [
        el('div', { className: 'list-item', style: 'border:0;padding:0' }, [
          el('i', { style: 'background:' + st.fill }),
          el('div', { style: 'flex:1' }, [
            el('div', { style: 'font-weight:600', textContent: 'Stage ' + st.num + ': ' + st.name + (b.checkins ? '' : ' at the store') }),
            el('div', { className: 'small muted', textContent: (day ? 'Day ' + day : 'Bought today') + (b.store ? ' · ' + b.store : '') + (b.brand ? ' · ' + b.brand : '') })]),
          b.due ? el('span', { className: 'chip brass', textContent: 'Time to check' }) : '']),
        el('div', { className: 'inline', style: 'gap:8px;flex-wrap:wrap' }, [check, rem, fin])]));
    });
    if (open.length && !standalone()) {
      const tip = el('button', { className: 'btn link small', textContent: 'Save My Banana to your home screen so reminders work like an app' });
      tip.addEventListener('click', () => ctx.go('install'));
      list.append(tip);
    }
    return status;
  }

  // ---------- follow a bunch (thank-you screen) ----------
  function offerFollow(scan) {
    const card = $('follow-card');
    card.hidden = !(scan && scan.takeHome === 'yes' && (!status || status.on !== false));
    $('follow-btn').disabled = false;
    $('follow-btn').onclick = async () => {
      $('follow-btn').disabled = true;
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
      const { data, error } = await db.rpc('home_start', { p_device: state.deviceId, p_scan: scan.scanId, p_tz: tz });
      $('follow-btn').disabled = false;
      if (error || !data || !data.ok) { toast((data && data.message) || 'Could not start Home Mode. Check your connection and try again.'); return; }
      ctx.logEvent('home_started', { stage: scan.stage.num });
      card.hidden = true;
      openFollow(data.bunch, true);
    };
  }

  // ---------- reminders for one bunch ----------
  function openFollow(b, fresh) {
    followBunch = b;
    ctx.go('homefollow');
    const st = stageOf(b.stage_start);
    $('hf-title').textContent = fresh ? 'Following your bunch' : 'Reminders for this bunch';
    $('hf-line').textContent = 'Bought at Stage ' + st.num + ': ' + st.name + (b.store ? ' at ' + b.store : '') + '. '
      + (b.reminders_on && b.next_remind_at ? 'Next reminder: ' + when(b.next_remind_at) + '.' : b.reminders_on ? 'No more reminders are planned for this bunch.' : 'Reminders are off for this bunch.');
    const ch = (status && status.channels) || { push: true, email: true, calendar: true, inapp: true };
    // save to home screen
    const inst = $('hf-install');
    inst.hidden = standalone();
    $('hf-install-line').textContent = isIOS()
      ? 'Tap the Share button, then Add to Home Screen. On iPhone this is also what lets My Banana send you notifications.'
      : 'Keep My Banana one tap away, like an app on your phone. Nothing to download.';
    $('hf-install-btn').hidden = !ctx.canInstall();
    $('hf-install-btn').onclick = () => ctx.install();
    // phone notifications
    const canPush = ch.push && pushReady() && (!isIOS() || standalone());
    $('hf-push').hidden = !ch.push;
    $('hf-push-btn').hidden = !canPush;
    $('hf-push-line').textContent = !pushReady() && !isIOS() ? 'This browser cannot show notifications. Use email or calendar reminders instead.'
      : isIOS() && !standalone() ? 'On iPhone, save My Banana to your home screen first (above), open it from there, then turn on notifications.'
      : status && status.push ? 'Notifications are on for this phone.' : 'Get a notification when it is time to check.';
    $('hf-push-btn').textContent = status && status.push ? 'Notifications are on' : 'Turn on notifications';
    $('hf-push-btn').disabled = !!(status && status.push);
    // email
    $('hf-email').hidden = !ch.email;
    $('hf-email-in').value = '';
    $('hf-email-line').textContent = b.email ? 'Email reminders are on for this bunch.' : '';
    // calendar
    $('hf-cal').hidden = !ch.calendar;
    $('hf-off').textContent = b.reminders_on ? 'Turn off reminders for this bunch' : 'Turn reminders back on';
  }
  async function setPrefs(on, email) {
    const { data, error } = await db.rpc('home_prefs', { p_device: state.deviceId, p_bunch: followBunch.id, p_on: on, p_email: email });
    if (error || !data || !data.ok) { toast((data && data.message) || 'Could not save. Check your connection and try again.'); return null; }
    followBunch = data.bunch; return data.bunch;
  }
  $('hf-email-btn').addEventListener('click', async () => {
    const v = $('hf-email-in').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { toast('Check the email address.'); return; }
    if (await setPrefs(null, v)) { $('hf-email-line').textContent = 'Email reminders are on for this bunch.'; $('hf-email-in').value = ''; toast('Email reminders are on.', true); }
  });
  $('hf-off').addEventListener('click', async () => {
    const b = await setPrefs(!followBunch.reminders_on, null);
    if (b) { toast(b.reminders_on ? 'Reminders are on.' : 'Reminders are off for this bunch.', true); openFollow(b); }
  });
  $('hf-push-btn').addEventListener('click', async () => {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { toast('Notifications were not allowed. You can still use email or calendar reminders.'); return; }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
      const j = sub.toJSON();
      const { data } = await db.rpc('push_subscribe', { p_device: state.deviceId, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
      if (!data) throw new Error('save');
      if (status) status.push = true;
      $('hf-push-btn').textContent = 'Notifications are on'; $('hf-push-btn').disabled = true;
      $('hf-push-line').textContent = 'Notifications are on for this phone.';
      ctx.logEvent('home_push_on');
    } catch (e) { toast('Could not turn on notifications on this phone. Use email or calendar reminders instead.'); }
  });
  $('hf-cal-btn').addEventListener('click', async () => {
    const b = followBunch;
    let rid = null;
    try { const { data } = await db.rpc('home_calendar', { p_device: state.deviceId, p_bunch: b.id }); rid = data; } catch (e) { /* the file still works */ }
    const blob = new Blob([ics(b, rid)], { type: 'text/calendar' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'my-bananas.ics' });
    document.body.append(a); a.click(); a.remove();
    toast('Open the file to add the reminders to your calendar.', true);
  });
  function ics(b, rid) {
    const [first, every] = SCHEDULE[b.stage_start] || [1, 1];
    const start = b.next_remind_at ? new Date(b.next_remind_at) : new Date(Date.now() + Math.max(first, 0) * 86400000);
    const end = new Date(b.started_at).getTime() + 7 * 86400000;
    const times = [];
    for (let t = start.getTime(); t <= end && times.length < 7; t += Math.max(every, 1) * 86400000) { if (t > Date.now()) times.push(new Date(t)); if (!every) break; }
    if (!times.length) times.push(new Date(Date.now() + 3600000));
    const z = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const url = location.origin + location.pathname + '?home=' + b.id + (rid ? '&r=' + rid : '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//My Banana//Home Mode//EN', 'CALSCALE:GREGORIAN'];
    times.forEach((t, i) => lines.push('BEGIN:VEVENT', 'UID:' + b.id + '-' + i + '@mybanana.app', 'DTSTAMP:' + z(new Date()), 'DTSTART:' + z(t),
      'DTEND:' + z(new Date(t.getTime() + 10 * 60000)), 'SUMMARY:Check my bananas (My Banana)',
      'DESCRIPTION:A quick scan at home shows how fast your bunch is ripening. ' + url, 'URL:' + url,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Check my bananas', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'));
    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }

  // ---------- home check-in ----------
  function startCheckin(b) { ctx.startHomeScan(b); }
  async function finishCheckin(bunch, pick, readings, how) {
    const stage = STAGES.find((s) => s.key === pick.m.key) || STAGES[0];
    const values = { hue: Math.round(pick.sm.hue * 10) / 10, spot: Math.round(pick.sm.spot * 10) / 10, confidence: Math.round(pick.m.conf * 100) / 100,
      decided: how, readings: readings.length, low_light: !!pick.m.dim };
    const { data, error } = await db.rpc('home_checkin', { p_device: state.deviceId, p_bunch: bunch.id, p_stage: stage.num, p_values: values });
    if (error || !data || !data.ok) { toast((data && data.message) || 'Could not save this check-in. Check your connection and try again.'); ctx.go('welcome'); return; }
    ctx.logEvent('home_checkin', { stage: stage.num });
    showCheck(data.bunch, stage, data.days);
    if (data.points > 0) toast('+' + data.points + ' points for checking at home', true);
    ctx.loadPoints();
  }
  function showCheck(b, stage, days) {
    ctx.go('homecheck');
    const from = stageOf(b.stage_start);
    $('hc-swatch').style.background = stage.fill;
    $('hc-num').textContent = 'Stage ' + stage.num + ' at home';
    $('hc-name').textContent = stage.name;
    const d = Math.round(days * 10) / 10;
    $('hc-change').textContent = 'Bought at Stage ' + from.num + ': ' + from.name + (b.store ? ' at ' + b.store : '') + ', ' + (d < 1 ? 'earlier today' : d + ' day' + (d === 1 ? '' : 's') + ' ago') + '.'
      + (stage.num > from.num ? ' Up ' + (stage.num - from.num) + ' stage' + (stage.num - from.num === 1 ? '' : 's') + ' since the store.' : stage.num === from.num ? ' Same stage as at the store.' : '');
    const plan = PLAN_DAYS[b.eating_time];
    const left = plan === undefined ? null : plan - days;
    let track = '', tip = '';
    if (stage.num === 4) { track = left !== null && left > 1 ? 'Ripening faster than you planned.' : 'Spotty and sweet: eat soon.'; tip = left !== null && left > 1 ? TIP.fast : TIP.spotty; }
    else if (stage.num === 3) { track = left !== null && left > 2 ? 'Ripe ahead of your plan.' : 'Ripe Ready: good to eat now.'; tip = left !== null && left > 2 ? TIP.fast : TIP.ready; }
    else {
      track = left !== null && left <= 0 ? 'Ripening slower than you planned. Usually ' + SOON[stage.num] + '.' : 'On its way. Usually ' + SOON[stage.num] + '.';
      tip = left !== null && left <= 0 ? TIP.slow : stage.num === 1 ? TIP.green : TIP.slow;
    }
    $('hc-track').textContent = track;
    $('hc-tip').textContent = tip;
    $('hc-finish').onclick = () => openClose(b);
    $('hc-reminders').onclick = () => openFollow(b);
    drawMinute($('hc-minute'), 'checkin', stage.num);
  }

  // ---------- finish a bunch ----------
  function openClose(b) {
    closeBunch = b; closePhoto = null;
    ctx.go('homeclose');
    document.querySelectorAll('input[name=hout]').forEach((i) => { i.checked = false; });
    $('hclose-problem').hidden = true; $('hclose-note').value = ''; $('hclose-photo-line').textContent = '';
  }
  document.querySelectorAll('input[name=hout]').forEach((i) => i.addEventListener('change', () => {
    $('hclose-problem').hidden = (document.querySelector('input[name=hout]:checked') || {}).value !== 'problem';
  }));
  $('hclose-photo-btn').addEventListener('click', () => $('hclose-photo').click());
  $('hclose-photo').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    closePhoto = await shrink(f);
    $('hclose-photo-line').textContent = closePhoto ? 'Photo added.' : 'Could not read that photo.';
  });
  $('hclose-send').addEventListener('click', async () => {
    const out = (document.querySelector('input[name=hout]:checked') || {}).value;
    if (!out) { toast('Choose how the bunch turned out.'); return; }
    $('hclose-send').disabled = true;
    let path = null;
    if (out === 'problem' && closePhoto) {
      path = 'home/' + state.deviceId + '/' + closeBunch.id + '.jpg';
      const up = await db.storage.from('home-photos').upload(path, closePhoto, { contentType: 'image/jpeg', upsert: false });
      if (up.error) path = null;
    }
    const { data, error } = await db.rpc('home_close', { p_device: state.deviceId, p_bunch: closeBunch.id, p_outcome: out, p_note: out === 'problem' ? $('hclose-note').value : null, p_photo: path });
    $('hclose-send').disabled = false;
    if (error || !data || !data.ok) { toast('Could not save. Check your connection and try again.'); return; }
    ctx.logEvent('home_closed', { outcome: out });
    toast('Thanks. This bunch is closed.', true);
    ctx.go('welcome');
  });
  async function shrink(file) {
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    } catch (e) { return null; }
  }

  // ---------- timeline on My scans ----------
  function drawTimeline() {
    const wrap = $('home-timeline-wrap'), box = $('home-timeline'); box.textContent = '';
    const all = status ? [...(status.open || []), ...(status.closed || [])] : [];
    wrap.hidden = !all.length;
    all.forEach((b) => {
      const strip = el('div', { className: 'inline', style: 'gap:6px;flex-wrap:wrap;margin-top:6px' });
      const step = (n, label) => strip.append(el('span', { className: 'chip', style: 'background:' + stageOf(n).fill + ';color:#1d2a1d', textContent: label }));
      step(b.stage_start, 'Store: Stage ' + b.stage_start);
      (b.history || []).forEach((h) => step(h.stage, new Date(h.at).toLocaleDateString([], { weekday: 'short' }) + ': Stage ' + h.stage));
      box.append(el('div', { className: 'stack', style: 'gap:4px;padding:10px 0;border-bottom:1px solid var(--line, #e6e1d3)' }, [
        el('div', { style: 'font-weight:600', textContent: (b.store || 'Bunch') + ' · ' + new Date(b.started_at).toLocaleDateString([], { dateStyle: 'medium' }) }),
        strip,
        el('div', { className: 'small muted', textContent: b.closed_at ? (b.outcome ? OUTCOME[b.outcome] : 'Closed') : 'Following now' })]));
    });
  }

  // ---------- links from reminders ----------
  async function handleLink(params) {
    const bunch = params.get('home'); if (!/^[0-9a-f-]{36}$/i.test(bunch || '')) return;
    const off = params.get('off'), rid = params.get('r');
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
    if (off) {
      const { data } = await db.rpc('home_off', { p_bunch: bunch, p_via: off });
      toast(data ? 'Reminders are off for this bunch.' : 'Reminders for this bunch were already off.', true);
      return;
    }
    if (/^[0-9a-f-]{36}$/i.test(rid || '')) db.rpc('home_opened', { p_reminder: rid }).then(() => {}, () => {});
    const s = await refresh();
    const b = s && (s.open || []).find((x) => x.id === bunch);
    if (b) toast('Tap Check now to scan your bunch at home.', true);
  }

  // ---------- BananaNews ----------
  async function loadNews(stage) {
    if (newsCache && Date.now() - newsAt < 120000 && stage == null) return newsCache;
    try {
      const { data } = await db.rpc('news_feed', { p_device: state.deviceId, p_store: state.store && state.store.id ? state.store.id : null, p_stage: stage == null ? null : stage });
      if (stage == null) { newsCache = data || []; newsAt = Date.now(); }
      return data || [];
    } catch (e) { return newsCache || []; }
  }
  const trackLabel = (x) => x.track === 'sponsored' ? 'Sponsored · ' + x.sponsor : x.track === 'promo' ? (x.store ? x.store + ' offer' : 'Store offer') : x.brand ? 'From ' + x.brand : '';
  function minuteEl(x, via) {
    if (!seen.has(x.id + via)) { seen.add(x.id + via); db.rpc('news_event', { p_device: state.deviceId, p_item: x.id, p_store: state.store && state.store.id ? state.store.id : null, p_event: 'view', p_via: via }).then(() => {}, () => {}); }
    const kids = [];
    const lab = trackLabel(x);
    kids.push(el('div', { className: 'q-head' }, [el('strong', { textContent: x.title }), lab ? el('span', { className: 'chip ' + (x.track === 'sponsored' ? 'brass' : x.track === 'promo' ? 'navy' : ''), textContent: lab }) : '']));
    if (x.image_url) kids.push(el('img', { src: x.image_url, alt: '', loading: 'lazy', style: 'width:100%;border-radius:12px;max-height:220px;object-fit:cover' }));
    if (x.body) kids.push(el('p', { className: 'small', style: 'margin:0;white-space:pre-line', textContent: x.body }));
    if (x.media === 'audio' && x.media_url) kids.push(el('audio', { controls: true, preload: 'none', src: x.media_url, style: 'width:100%' }));
    if (x.media === 'video' && x.media_url) {
      if (/\.(mp4|webm|m4v)(\?|$)/i.test(x.media_url)) kids.push(el('video', { controls: true, preload: 'none', playsInline: true, src: x.media_url, style: 'width:100%;border-radius:12px' }));
      else kids.push(linkBtn(x, x.media_url, 'Watch the video', via));
    }
    const row = el('div', { className: 'inline', style: 'gap:8px;flex-wrap:wrap' });
    if (x.link_url) row.append(linkBtn(x, x.link_url, x.link_label || 'Learn more', via));
    const done = el('button', { className: 'btn small', textContent: x.done ? 'Finished ✓' : 'I finished this minute', disabled: !!x.done });
    done.addEventListener('click', async () => {
      done.disabled = true;
      const { data } = await db.rpc('news_event', { p_device: state.deviceId, p_item: x.id, p_store: state.store && state.store.id ? state.store.id : null, p_event: 'done', p_via: via });
      x.done = true; done.textContent = 'Finished ✓';
      if (data && data.points > 0) { toast('+' + data.points + ' points for finishing a minute', true); ctx.loadPoints(); }
    });
    row.append(done);
    kids.push(row);
    return el('div', { className: 'card stack' }, kids);
  }
  function linkBtn(x, url, label, via) {
    const a = el('a', { className: 'btn small', href: url, target: '_blank', rel: 'noopener', textContent: label });
    a.addEventListener('click', () => { db.rpc('news_event', { p_device: state.deviceId, p_item: x.id, p_store: state.store && state.store.id ? state.store.id : null, p_event: 'tap', p_via: via }).then(() => {}, () => {}); });
    return a;
  }
  async function drawFeatured() {
    const card = $('minute-card');
    const list = await loadNews(null);
    const x = list.find((n) => n.track === 'promo') || list.find((n) => n.featured && !n.done) || list.find((n) => !n.done) || list[0];
    card.hidden = !x;
    const box = $('minute-body'); box.textContent = '';
    if (x) { const m = minuteEl(x, 'home'); m.className = 'stack'; box.append(m); }
  }
  async function drawMinute(box, via, stage) {
    box.textContent = ''; box.hidden = true;
    const list = await loadNews(stage);
    const x = list.find((n) => (n.stages || []).includes(stage) && !n.done) || list.find((n) => n.track === 'education' && !n.done);
    if (!x) return;
    box.append(el('span', { className: 'label', textContent: 'In a Banana Minute' }), minuteEl(x, via));
    box.hidden = false;
  }
  async function showNews() {
    const box = $('news-list'); box.textContent = '';
    box.append(el('p', { className: 'muted', textContent: 'Loading…' }));
    newsCache = null;
    const list = await loadNews(null);
    box.textContent = '';
    if (!list.length) { box.append(el('p', { className: 'muted', textContent: 'No minutes yet. Check back soon.' })); return; }
    list.forEach((x) => box.append(minuteEl(x, 'page')));
  }

  return { refresh, offerFollow, finishCheckin, drawTimeline, handleLink, drawFeatured, drawMinute, showNews, getStatus: () => status };
}

function keyBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
