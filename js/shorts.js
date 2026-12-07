// Shorts: short video ads in the shopper app. A row of Shorts on the home screen; tapping one opens a full-screen
// vertical player with the Short's button (for example "Scan my bananas").
// Counted: view (played 2 seconds or more), complete (played to the end), click (tapped the Short's button).
export function initShorts(ctx) {
  const { db, $, el, state } = ctx;
  let list = [], idx = 0, viewed = false, done = false, loadedAt = 0;
  const url = (p) => (p ? db.storage.from('shorts').getPublicUrl(p).data.publicUrl : null);
  const count = (s, ev) => db.rpc('short_event', { p_short: s.id, p_device: state.deviceId || null, p_store: (state.store && state.store.id) || null, p_event: ev }).then(() => {}, () => {});
  const player = $('short-player'), video = $('short-video');

  async function drawRow() {
    const card = $('shorts-card');
    if (!list.length || Date.now() - loadedAt > 300000) {
      try { const { data } = await db.rpc('shorts_feed'); list = Array.isArray(data) ? data : []; loadedAt = Date.now(); } catch (e) { /* keep the last list */ }
    }
    card.hidden = !list.length;
    const row = $('shorts-row'); row.textContent = '';
    list.forEach((s, i) => {
      const thumb = s.poster ? el('img', { src: url(s.poster), alt: '', loading: 'lazy' })
        : el('video', { src: url(s.video) + '#t=0.5', muted: true, playsInline: true, preload: 'metadata', ariaHidden: 'true' });
      const b = el('button', { className: 'short-thumb', ariaLabel: 'Play ' + s.title }, [thumb, el('span', { className: 'short-play', textContent: '▶', ariaHidden: 'true' }), el('span', { className: 'short-title', textContent: s.title })]);
      b.addEventListener('click', () => open(i));
      row.append(b);
    });
  }

  function open(i) {
    idx = (i + list.length) % list.length;
    const s = list[idx];
    viewed = false; done = false;
    $('short-title').textContent = s.title;
    $('short-caption').textContent = s.caption || '';
    $('short-sponsor').textContent = s.sponsor ? 'Sponsored · ' + s.sponsor : '';
    $('short-sponsor').hidden = !s.sponsor;
    $('short-cta').textContent = s.cta_label;
    $('short-next').hidden = list.length < 2;
    video.src = url(s.video);
    video.poster = s.poster ? url(s.poster) : '';
    player.hidden = false; document.body.style.overflow = 'hidden';
    video.currentTime = 0;
    video.play().catch(() => { /* the shopper taps play */ });
  }
  function close() { video.pause(); video.removeAttribute('src'); video.load(); player.hidden = true; document.body.style.overflow = ''; }
  video.addEventListener('timeupdate', () => {
    const s = list[idx]; if (!s) return;
    if (!viewed && video.currentTime >= 2) { viewed = true; count(s, 'view'); }
    if (!done && video.duration && video.currentTime >= video.duration - 0.5) { done = true; count(s, 'complete'); }
  });
  video.addEventListener('ended', () => { const s = list[idx]; if (s && !done) { done = true; count(s, 'complete'); } });
  $('short-close').addEventListener('click', close);
  $('short-next').addEventListener('click', () => open(idx + 1));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !player.hidden) close(); });
  $('short-cta').addEventListener('click', () => {
    const s = list[idx]; if (!s) return;
    count(s, 'click');
    if (s.cta_target === 'link' && s.cta_url) { window.open(s.cta_url, '_blank', 'noopener'); return; }
    close();
    const go = { scan: state.store ? 'eat' : 'store', ask: 'ask', news: 'news', coupons: 'coupons', home: 'welcome' }[s.cta_target] || 'welcome';
    ctx.go(go);
  });
  return { drawRow };
}
