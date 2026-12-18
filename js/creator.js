// Creator credit in the shopper app. A creator link (mybanana.app/k/<name>, opened as /?cr=<name>) or a creator code
// gives that creator credit on this phone for 7 days; the server keeps the record, the newest one wins.
// No name or email is collected. App opens are counted here; scans, surveys and offer claims are credited on the server.
export function initCreator(ctx) {
  const { db, $, el, state, save, toast, ensureDevice } = ctx;
  async function apply(key, via) {
    try { await ensureDevice(); } catch (e) { /* the link still counts without a saved phone */ }
    const { data, error } = await db.rpc('creator_touch', { p_device: state.deviceId || null, p_key: key, p_via: via });
    if (error || !data || !data.ok) return { ok: false, message: (data && data.message) || 'Could not apply that code. Check your connection and try again.' };
    // a creator who promotes one store sets that store if the shopper has none yet
    if (data.store && !state.store) { state.store = { id: data.store.id, name: data.store.name }; save(); }
    db.rpc('creator_open', { p_device: state.deviceId, p_store: (state.store && state.store.id) || null }).then(() => {}, () => {});
    return { ok: true, name: data.name };
  }
  async function fromLink(params) {
    const k = params.get('cr');
    if (!k || !/^[a-z0-9-]{3,40}$/i.test(k)) return;
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* keep the address */ }
    await apply(k, 'link');
  }
  function opened() {
    if (state.deviceSaved) db.rpc('creator_open', { p_device: state.deviceId, p_store: (state.store && state.store.id) || null }).then(() => {}, () => {});
  }
  // "Have a code?" on the home screen
  const box = $('creator-code-box'), input = $('creator-code'), btn = $('creator-code-btn');
  $('creator-code-open').addEventListener('click', () => { box.hidden = !box.hidden; if (!box.hidden) input.focus(); });
  btn.addEventListener('click', async () => {
    const v = input.value.trim();
    if (!/^[A-Za-z0-9-]{3,20}$/.test(v)) { toast('Check the code and try again.'); return; }
    btn.disabled = true;
    const r = await apply(v, 'code');
    btn.disabled = false;
    if (!r.ok) { toast(r.message); return; }
    input.value = ''; box.hidden = true;
    toast('Code added. Thanks for coming from ' + r.name + '.', true);
  });
  return { fromLink, opened };
}
