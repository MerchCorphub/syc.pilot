// Store page: mark banana coupon codes redeemed. "At register": the cashier scans the QR on the shopper's screen or
// types the code. "Log later": staff mark codes redeemed afterward from the list. Basket total is off, optional or
// required (set per store). Staff can undo a redemption the same day; My Banana can any time.
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const money = (v) => (v == null ? '' : '$' + Number(v).toFixed(2));
const STATUS = { claimed: ['Not redeemed', 'navy'], expired: ['Not redeemed (expired)', ''], redeemed: ['Redeemed', 'ok'], voided: ['Voided', 'bad'] };

export async function redeemCard(db, store, view, toast, manager) {
  const card = el('div', { className: 'card stack' });
  view.append(card);
  async function draw() {
    stop();
    card.textContent = '';
    const { data: d, error } = await db.rpc('store_codes', { p_store: store.id });
    if (error || !d) { card.append(el('div', { className: 'note err', textContent: 'Could not load coupon codes.' })); return; }
    const basketMode = d.redeem_basket, method = d.redeem_method;
    card.append(el('h2', { textContent: 'Redeem coupon codes' }),
      el('p', { className: 'small muted', style: 'margin:0', textContent: method === 'register'
        ? 'At the register: scan the QR on the shopper\'s screen, or type the code. Each code works once.'
        : 'Log later: mark codes redeemed from the list below after the shopper has paid. Each code works once.' }));

    // settings (manager)
    if (manager) {
      const m = el('select', { style: 'width:auto' }, [['register', 'At register (scan or type now)'], ['log_later', 'Log later (from the list)']].map(([k, t]) => el('option', { value: k, textContent: t, selected: k === method })));
      const b = el('select', { style: 'width:auto' }, [['off', 'Basket total: off'], ['optional', 'Basket total: optional'], ['required', 'Basket total: required']].map(([k, t]) => el('option', { value: k, textContent: t, selected: k === basketMode })));
      const save = el('button', { className: 'btn small', textContent: 'Save' });
      save.addEventListener('click', async () => {
        const { data: r, error: e } = await db.rpc('store_set_redeem', { p_store: store.id, p_method: m.value, p_basket: b.value });
        if (e || !r || !r.ok) return toast('Could not save.');
        toast('Saved.', true); draw();
      });
      card.append(el('div', { className: 'inline', style: 'gap:8px;flex-wrap:wrap' }, [m, b, save]));
    }

    // scan or type
    const code = el('input', { type: 'text', placeholder: 'BN-XXXX-XXXX', autocomplete: 'off', autocapitalize: 'characters', ariaLabel: 'Coupon code', style: 'flex:1;min-width:160px' });
    const basket = el('input', { type: 'number', min: '0', step: '0.01', inputMode: 'decimal', placeholder: basketMode === 'required' ? 'Basket total (required)' : 'Basket total (optional)', ariaLabel: 'Basket total', style: 'width:180px', hidden: basketMode === 'off' });
    const go = el('button', { className: 'btn primary', textContent: 'Redeem' });
    const scanBtn = el('button', { className: 'btn', textContent: 'Scan QR' });
    const video = el('video', { playsInline: true, muted: true, hidden: true, style: 'width:100%;max-width:360px;border-radius:8px;background:#000' });
    const msg = el('p', { className: 'small', style: 'margin:0', ariaLive: 'polite' });
    go.addEventListener('click', () => redeem(code.value, basket.value, method));
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') redeem(code.value, basket.value, method); });
    scanBtn.addEventListener('click', () => (stream ? stop() : startScan(video, (text) => { code.value = text; msg.textContent = 'Code read: ' + text + (basketMode === 'off' ? '' : '. Enter the basket total, then Redeem.'); if (basketMode === 'off') redeem(text, '', method); else basket.focus(); }, msg, scanBtn)));
    card.append(el('div', { className: 'inline', style: 'gap:8px;flex-wrap:wrap' }, [code, basket, scanBtn, go]), video, msg);

    async function redeem(c, bsk, how) {
      if (!c.trim()) return toast('Scan or type a code.');
      if (basketMode === 'required' && !bsk) return toast('Enter the basket total.');
      go.disabled = true;
      const { data: r, error: e } = await db.rpc('store_redeem_code', { p_store: store.id, p_code: c, p_basket: bsk === '' || bsk == null ? null : Number(bsk), p_how: how });
      go.disabled = false;
      if (e || !r) return toast('Could not redeem. Check your connection and try again.');
      if (!r.ok) { msg.textContent = r.message; return toast(r.message); }
      toast(r.message, true); draw();
    }

    // list
    const codes = d.codes || [];
    const tb = el('tbody');
    codes.forEach((k) => {
      const [label, cls] = STATUS[k.status] || [k.status, ''];
      const act = el('div', { className: 'inline', style: 'gap:6px;flex-wrap:wrap' });
      if (k.status === 'claimed' || k.status === 'expired') {
        const bIn = el('input', { type: 'number', min: '0', step: '0.01', placeholder: 'Basket', style: 'width:100px', hidden: basketMode === 'off', ariaLabel: 'Basket total for ' + k.code });
        const mark = el('button', { className: 'btn small', textContent: 'Mark redeemed' });
        mark.addEventListener('click', () => redeem(k.code, bIn.value, 'log_later'));
        act.append(bIn, mark);
      }
      if (k.can_undo) {
        const undo = el('button', { className: 'btn small', textContent: 'Undo' });
        undo.addEventListener('click', async () => {
          if (!confirm('Undo the redemption of ' + k.code + '?')) return;
          const { data: r, error: e } = await db.rpc('store_reverse_redemption', { p_store: store.id, p_code: k.code });
          if (e || !r || !r.ok) return toast((r && r.message) || 'Could not undo.');
          toast(r.message, true); draw();
        });
        act.append(undo);
      }
      tb.append(el('tr', {}, [el('td', { style: 'font-family:ui-monospace,Menlo,Consolas,monospace;white-space:nowrap', textContent: k.code }), el('td', { textContent: when(k.claimed_at) }),
        el('td', {}, [el('span', { className: 'chip ' + cls, textContent: label })]), el('td', { textContent: when(k.redeemed_at) }), el('td', { textContent: money(k.basket_total) }), el('td', {}, [act])]));
    });
    if (!codes.length) tb.append(el('tr', {}, [el('td', { colSpan: 6, className: 'muted', textContent: 'No codes in the last 30 days.' })]));
    card.append(el('h3', { textContent: 'Codes from the last 30 days' }),
      el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, ['Code', 'Claimed', 'Status', 'Redeemed', 'Basket', ''].map((x) => el('th', { textContent: x })))]), tb])]),
      el('p', { className: 'small muted', style: 'margin:0', textContent: 'Undo works the same day. For an older correction, ask My Banana.' }));
  }

  // ---- QR scanning (BarcodeDetector where available, else jsQR) ----
  let stream = null, timer = null, detector = null, jsqr = null;
  function stop() { if (timer) clearTimeout(timer); timer = null; if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }
  async function startScan(video, onCode, msg, btn) {
    try {
      if (!detector && 'BarcodeDetector' in window) { try { if ((await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { detector = null; } }
      if (!detector && !jsqr) jsqr = (await import('./vendor/jsqr.mjs')).default;
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      video.srcObject = stream; video.hidden = false; await video.play();
      btn.textContent = 'Stop camera'; msg.textContent = 'Point the camera at the QR on the shopper\'s screen.';
      const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true });
      const tick = async () => {
        if (!stream) return;
        let text = null;
        try {
          if (detector) { const r = await detector.detect(video); if (r && r[0]) text = r[0].rawValue; }
          else if (video.videoWidth) {
            const w = Math.min(640, video.videoWidth), h = Math.round(video.videoHeight * (w / video.videoWidth));
            canvas.width = w; canvas.height = h; g.drawImage(video, 0, 0, w, h);
            const r = jsqr(g.getImageData(0, 0, w, h).data, w, h); if (r) text = r.data;
          }
        } catch (e) { /* keep trying */ }
        if (text && /BN-?[A-Z0-9]{4}-?[A-Z0-9]{4}/i.test(text)) { stop(); video.hidden = true; btn.textContent = 'Scan QR'; onCode(text.match(/BN-?[A-Z0-9]{4}-?[A-Z0-9]{4}/i)[0].toUpperCase()); return; }
        timer = setTimeout(tick, 200);
      };
      tick();
    } catch (e) { stop(); video.hidden = true; btn.textContent = 'Scan QR'; msg.textContent = 'The camera could not start. Type the code instead.'; }
  }
  await draw();
}
