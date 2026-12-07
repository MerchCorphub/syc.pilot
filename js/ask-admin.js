// Admin: Ask MyBanana. Settings and limits, AI connection status, approved knowledge, unanswered questions,
// support destinations, shopper reports, and usage. Coupon and rewards settings are only shown here, never changed.
import { reportCard } from './ask-insights.js';
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const field = (label, input) => el('label', { className: 'stack', style: 'gap:4px' }, [el('span', { className: 'small muted', textContent: label }), input]);
const num = (v, min, max) => el('input', { type: 'number', value: v, min, max, style: 'width:130px' });
const tile = (label, fig, sub) => el('div', { className: 'tile' }, [el('span', { className: 'label', textContent: label }), el('span', { className: 'fig', textContent: String(fig) }), sub ? el('span', { className: 'small muted', textContent: sub }) : '']);
const CATS = { stages: 'Ripeness stages', storage: 'Selection and storage', appearance: 'Appearance questions', recipes: 'Uses and recipes', features: 'My Banana features', stores: 'Store information', producers: 'Producer information' };
const table = (head, rows, empty) => el('div', { className: 'scroll' }, [el('table', {}, [el('thead', {}, [el('tr', {}, head.map((h) => el('th', { textContent: h })))]),
  el('tbody', {}, rows.length ? rows.map((r) => el('tr', {}, r.map((c) => (c instanceof Node ? el('td', {}, [c]) : el('td', { textContent: c == null ? '–' : String(c) }))))) : [el('tr', {}, [el('td', { colSpan: head.length, className: 'muted', textContent: empty || 'Nothing yet.' })])])])]);

export async function askAdminTab(db, view, toast) {
  const [{ data: cfg }, { data: a }, ping, { data: brands }, { data: stores }] = await Promise.all([
    db.from('ask_settings').select('*').eq('id', 1).maybeSingle(), db.rpc('ask_admin', { p_days: 30 }),
    db.functions.invoke('ask-mybanana', { body: { ping: true } }).catch(() => ({ data: null })),
    db.from('brands').select('id,name').eq('kind', 'brand').order('name'), db.from('stores').select('id,name').order('name')]);
  const ai = ping && ping.data && ping.data.ok ? ping.data.ai_connected : null;
  // ---- status ----
  const status = el('div', { className: 'card stack' }, [el('h2', { textContent: 'Ask MyBanana' }),
    el('div', { className: 'note ' + (ai ? 'ok' : 'err'), textContent: ai === true ? 'AI connected. Answers come from the AI, grounded in the approved knowledge below.'
      : ai === false ? 'AI not connected: the assistant runs in labeled demo mode (keyword match on approved answers). To connect, add the secret ANTHROPIC_API_KEY to the Supabase edge function secrets.'
      : 'Could not reach the Ask MyBanana server function. Shoppers will see a retry message.' })]);
  if (a) status.append(el('p', { className: 'small', textContent: 'Coupons and rewards (managed in their own tabs, unchanged here): coupons are on at ' + a.coupon_stores + ' store' + (a.coupon_stores === 1 ? '' : 's') + '; '
    + a.reward_stores + ' store' + (a.reward_stores === 1 ? ' accepts' : 's accept') + ' rewards; points earning is ' + (a.rewards_on ? 'on' : 'off') + '. The assistant shows offer buttons only at stores where these are on, and opens the existing coupon and rewards screens.' }));
  view.append(status);

  // ---- settings ----
  if (cfg) {
    const on = el('input', { type: 'checkbox', checked: cfg.ask_on }), keep = el('input', { type: 'checkbox', checked: cfg.keep_transcripts });
    const model = el('input', { type: 'text', value: cfg.model, maxLength: 60, style: 'width:200px' });
    const f = { tok: num(cfg.max_answer_tokens, 100, 1500), ses: num(cfg.session_daily_limit, 1, 500), day: num(cfg.daily_limit, 1, 100000), mon: num(cfg.monthly_token_limit, 1, 1e10), ret: num(cfg.retention_days, 1, 365), rret: num(cfg.report_retention_days, 30, 1825) };
    const save = el('button', { className: 'btn primary', textContent: 'Save settings' });
    save.addEventListener('click', async () => {
      const { error } = await db.from('ask_settings').update({ ask_on: on.checked, keep_transcripts: keep.checked, model: model.value.trim(), max_answer_tokens: +f.tok.value, session_daily_limit: +f.ses.value,
        daily_limit: +f.day.value, monthly_token_limit: +f.mon.value, retention_days: +f.ret.value, report_retention_days: +f.rret.value, updated_at: new Date().toISOString() }).eq('id', 1);
      toast(error ? 'Could not save. Check the numbers.' : 'Saved.', !error);
    });
    view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Settings, limits and retention' }),
      el('label', { className: 'opt' }, [on, el('span', { textContent: 'Ask MyBanana on for shoppers' })]),
      el('div', { className: 'grid-form' }, [field('AI model', model), field('Longest answer (tokens)', f.tok), field('Questions per shopper session per day', f.ses),
        field('AI questions per day, all shoppers', f.day), field('AI tokens per month (cost limit)', f.mon), field('Keep unanswered questions (days)', f.ret), field('Keep shopper reports (days)', f.rret)]),
      el('label', { className: 'opt' }, [keep, el('span', { textContent: 'Keep conversation transcripts (off by default; emails and phone numbers are masked; deleted after the days above)' })]),
      save]));
  }

  // ---- usage ----
  if (a) {
    const s = a.summary || {}, rated = (s.helpful_yes || 0) + (s.helpful_no || 0);
    const usage = a.usage || [];
    view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Usage (last 30 days)' }),
      el('div', { className: 'tiles' }, [tile('Sessions', s.sessions, 'anonymous sessions, not people'), tile('Interactions', s.interactions), tile('Questions', s.questions, s.questions ? Math.round(s.answered / s.questions * 100) + '% answered' : ''),
        tile('Recommendations', s.recommendations), tile('Rated helpful', rated ? Math.round(s.helpful_yes / rated * 100) + '%' : '–', rated + ' ratings'),
        tile('AI tokens this month', Number(a.month_tokens).toLocaleString(), cfg ? 'limit ' + Number(cfg.monthly_token_limit).toLocaleString() : ''), tile('Link clicks', s.link_clicks),
        tile('Offer buttons shown / opened', (s.offers_displayed || 0) + ' / ' + (s.offers_opened || 0))]),
      table(['Day', 'Questions', 'AI calls', 'Tokens in', 'Tokens out', 'Errors'], usage.map((u) => [u.day, u.questions, u.ai_calls, u.tokens_in, u.tokens_out, u.errors]), 'No questions yet.')]));
  }

  // ---- unanswered queue ----
  const qBox = el('div', { className: 'stack' });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Unanswered questions' }),
    el('p', { className: 'small muted', textContent: 'Questions the approved knowledge could not answer. Write an answer to add it to the knowledge as a draft; it is used only after you approve it. Emails and phone numbers are masked.' }), qBox]));
  const kBox = el('div', { className: 'stack' }), editor = el('div', { className: 'stack' });
  async function loadQ() {
    const { data } = await db.from('ask_unanswered').select('*').eq('status', 'new').order('created_at', { ascending: false }).limit(100);
    qBox.textContent = '';
    qBox.append(table(['Asked', 'Question', ''], (data || []).map((q) => {
      const act = el('div', { className: 'inline', style: 'gap:6px' });
      const ans = el('button', { className: 'btn small', textContent: 'Write answer' }); ans.addEventListener('click', () => edit({ category: 'appearance', title: q.question.slice(0, 160), answer: '', status: 'draft' }, q.id));
      const dis = el('button', { className: 'btn small', textContent: 'Dismiss' }); dis.addEventListener('click', async () => { await db.from('ask_unanswered').update({ status: 'dismissed' }).eq('id', q.id); loadQ(); });
      act.append(ans, dis);
      return [new Date(q.created_at).toLocaleDateString(), q.question, act];
    }), 'No unanswered questions.'));
  }

  // ---- knowledge ----
  const filt = el('select', { style: 'width:auto' }, [['all', 'All'], ['approved', 'Approved'], ['draft', 'Drafts'], ['retired', 'Retired']].map(([k, t]) => el('option', { value: k, textContent: t })));
  const add = el('button', { className: 'btn primary', textContent: 'Add knowledge' }); add.addEventListener('click', () => edit(null));
  view.append(el('div', { className: 'card stack' }, [el('div', { className: 'q-head' }, [el('h2', { textContent: 'Approved knowledge' }), el('div', { className: 'inline', style: 'gap:8px' }, [filt, add])]),
    el('p', { className: 'small muted', textContent: 'The assistant answers only from approved entries. Keep answers short and accurate: no prices, promotions, health claims or food-safety judgments. Store and producer entries can be tied to one store or brand.' }), editor, kBox]));
  async function loadK() {
    let q = db.from('ask_knowledge').select('*').order('category').order('stage', { nullsFirst: true }).order('title');
    if (filt.value !== 'all') q = q.eq('status', filt.value);
    const { data } = await q;
    kBox.textContent = '';
    kBox.append(table(['Category', 'Stage', 'Title', 'Status', ''], (data || []).map((k) => {
      const act = el('div', { className: 'inline', style: 'gap:6px;flex-wrap:wrap' });
      const b = (t, fn) => { const x = el('button', { className: 'btn small', textContent: t }); x.addEventListener('click', fn); act.append(x); };
      b('Edit', () => edit(k));
      if (k.status !== 'approved') b('Approve', () => setK(k, 'approved'));
      if (k.status !== 'retired') b('Retire', () => setK(k, 'retired'));
      return [CATS[k.category] || k.category, k.stage || '', k.title, k.status, act];
    }), 'No entries.'));
  }
  async function setK(k, status) {
    const { data: me } = await db.auth.getUser();
    const { error } = await db.from('ask_knowledge').update({ status, updated_at: new Date().toISOString(), ...(status === 'approved' ? { approved_by: me && me.user ? me.user.email : 'admin', approved_at: new Date().toISOString() } : {}) }).eq('id', k.id);
    toast(error ? 'Could not change.' : status === 'approved' ? 'Approved: the assistant can use it now.' : 'Retired.', !error); loadK();
  }
  function edit(k, fromQuestion) {
    k = k || { category: 'storage', title: '', answer: '', status: 'draft' };
    editor.textContent = '';
    const cat = el('select', {}, Object.entries(CATS).map(([v, t]) => el('option', { value: v, textContent: t, selected: v === k.category })));
    const stg = el('select', {}, [['', 'Any stage'], ['1', 'Stage 1 Green'], ['2', 'Stage 2 Firm Ready'], ['3', 'Stage 3 Ripe Ready'], ['4', 'Stage 4 Spotty']].map(([v, t]) => el('option', { value: v, textContent: t, selected: String(k.stage || '') === v })));
    const title = el('input', { type: 'text', value: k.title || '', maxLength: 160, placeholder: 'The question or topic' });
    const answer = el('textarea', { rows: 4, maxLength: 2000, value: k.answer || '', placeholder: 'The approved answer' });
    const store = el('select', {}, [['', 'All stores']].concat((stores || []).map((s) => [s.id, s.name])).map(([v, t]) => el('option', { value: v, textContent: t, selected: v === (k.store_id || '') })));
    const brand = el('select', {}, [['', 'No brand']].concat((brands || []).map((b) => [b.id, b.name])).map(([v, t]) => el('option', { value: v, textContent: t, selected: v === (k.brand_id || '') })));
    const appr = el('input', { type: 'checkbox', checked: k.status === 'approved' });
    const save = el('button', { className: 'btn primary', textContent: 'Save' }), cancel = el('button', { className: 'btn', textContent: 'Cancel' });
    cancel.addEventListener('click', () => { editor.textContent = ''; });
    save.addEventListener('click', async () => {
      if (title.value.trim().length < 3 || answer.value.trim().length < 3) return toast('Add a title and an answer.');
      const { data: me } = await db.auth.getUser();
      const row = { category: cat.value, stage: stg.value ? +stg.value : null, title: title.value.trim(), answer: answer.value.trim(), store_id: store.value || null, brand_id: brand.value || null,
        status: appr.checked ? 'approved' : (k.status === 'retired' ? 'retired' : 'draft'), updated_at: new Date().toISOString(),
        ...(appr.checked ? { approved_by: me && me.user ? me.user.email : 'admin', approved_at: new Date().toISOString() } : {}) };
      const res = k.id ? await db.from('ask_knowledge').update(row).eq('id', k.id).select('id').single() : await db.from('ask_knowledge').insert(row).select('id').single();
      if (res.error) return toast('Could not save: ' + res.error.message);
      if (fromQuestion) await db.from('ask_unanswered').update({ status: 'answered', knowledge_id: res.data.id }).eq('id', fromQuestion);
      toast(appr.checked ? 'Saved and approved.' : 'Saved as a draft. Approve it when it is ready.', true); editor.textContent = ''; loadK(); loadQ();
    });
    editor.append(el('div', { className: 'card stack', style: 'border:2px solid #e0b324' }, [el('h3', { textContent: k.id ? 'Edit knowledge' : 'New knowledge' }),
      el('div', { className: 'grid-form' }, [field('Category', cat), field('Stage', stg), field('Only for store', store), field('Producer or brand', brand)]),
      field('Title', title), field('Answer', answer), el('label', { className: 'opt' }, [appr, el('span', { textContent: 'Approved: the assistant may use this answer' })]), el('div', { className: 'inline', style: 'gap:8px' }, [save, cancel])]));
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  filt.addEventListener('change', loadK);

  // ---- support destinations ----
  const dBox = el('div', { className: 'stack' });
  const dl = el('input', { type: 'text', maxLength: 60, placeholder: 'Label, e.g. Email support' }), du = el('input', { type: 'text', placeholder: 'https://… or mailto:…' });
  const dk = el('select', { style: 'width:auto' }, [['support', 'Support'], ['recipe', 'Recipe'], ['brand', 'Brand'], ['store', 'Store'], ['app', 'App']].map(([v, t]) => el('option', { value: v, textContent: t })));
  const dadd = el('button', { className: 'btn', textContent: 'Add destination' });
  dadd.addEventListener('click', async () => {
    if (!/^(https:\/\/|mailto:)/.test(du.value.trim())) return toast('The link must start with https:// or mailto:');
    const { error } = await db.from('ask_destinations').insert({ label: dl.value.trim(), url: du.value.trim(), kind: dk.value });
    toast(error ? 'Could not add.' : 'Added.', !error); dl.value = du.value = ''; loadD();
  });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Support and approved destinations' }),
    el('p', { className: 'small muted', textContent: 'Links the assistant may offer, for example when it cannot answer. Support links show after an unanswered question.' }),
    el('div', { className: 'grid-form' }, [field('Label', dl), field('Link', du), field('Kind', dk), dadd]), dBox]));
  async function loadD() {
    const { data } = await db.from('ask_destinations').select('*').order('created_at');
    dBox.textContent = '';
    dBox.append(table(['Label', 'Link', 'Kind', 'Shown'], (data || []).map((d) => {
      const c = el('input', { type: 'checkbox', checked: d.active }); c.addEventListener('change', async () => { await db.from('ask_destinations').update({ active: c.checked }).eq('id', d.id); });
      return [d.label, d.url, d.kind, c];
    })));
  }

  // ---- reports ----
  const rBox = el('div', { className: 'stack' });
  view.append(el('div', { className: 'card stack' }, [el('h2', { textContent: 'Shopper issue reports' }),
    el('p', { className: 'small muted', textContent: 'Who sees a report: the chain QA team for the store (when the store is known), the quality team of the brand the shopper confirmed (never guessed from the photo), and My Banana. Store-to-chain links are set on each store (Stores tab); brand logins in Partner logins. Unknown store or brand stays unknown.' }), rBox]));
  async function loadR() {
    const { data } = await db.from('ask_reports').select('*, stores(name), brands(name)').order('created_at', { ascending: false }).limit(100);
    rBox.textContent = '';
    if (!(data || []).length) { rBox.append(el('p', { className: 'muted', textContent: 'No reports yet.' })); return; }
    (data || []).forEach((r) => rBox.append(reportCard(db, { id: r.id, category: r.category, description: r.description, photo: r.photo_path, status: r.status, resolution: r.resolution, at: r.created_at,
      store: r.stores ? r.stores.name : 'Unknown store', brand: r.brands ? r.brands.name : 'Unknown', contact: r.wants_reply ? [r.contact_name, r.contact].filter(Boolean).join(' · ') : null }, toast, true, loadR)));
  }
  loadQ(); loadK(); loadD(); loadR();
}
