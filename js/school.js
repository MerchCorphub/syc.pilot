// BananaNews for Schools: the class link. School pieces only. No sign-in, no points, no device id;
// views and finished minutes are counted without anything that identifies the student.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const LEVEL = { middle: 'Middle school', high: 'High school', college: 'College' };
const params = new URLSearchParams(location.search);
let level = LEVEL[params.get('level')] ? params.get('level') : '';
const seen = new Set();
const count = (id, event) => db.rpc('news_event', { p_device: null, p_item: id, p_store: null, p_event: event, p_via: 'school' }).then(() => {}, () => {});

function card(x) {
  if (!seen.has(x.id)) { seen.add(x.id); count(x.id, 'view'); }
  const kids = [el('strong', { textContent: x.title })];
  if (x.sponsor) kids.push(el('span', { className: 'small muted', textContent: 'Brought to you by ' + x.sponsor }));
  if (x.image_url) kids.push(el('img', { src: x.image_url, alt: '', loading: 'lazy', style: 'width:100%;border-radius:12px;max-height:260px;object-fit:cover' }));
  if (x.body) kids.push(el('p', { style: 'margin:0;white-space:pre-line', textContent: x.body }));
  if (x.media === 'audio' && x.media_url) kids.push(el('audio', { controls: true, preload: 'none', src: x.media_url, style: 'width:100%' }));
  if (x.media === 'video' && x.media_url) kids.push(/\.(mp4|webm|m4v)(\?|$)/i.test(x.media_url)
    ? el('video', { controls: true, preload: 'none', playsInline: true, src: x.media_url, style: 'width:100%;border-radius:12px' })
    : el('a', { className: 'btn small', href: x.media_url, target: '_blank', rel: 'noopener', textContent: 'Watch the video' }));
  if ((x.questions && x.questions.length) || x.teacher_guide) {
    const d = el('details', {}, [el('summary', { textContent: 'For teachers' })]);
    if (x.teacher_guide) d.append(el('p', { className: 'small', style: 'white-space:pre-line', textContent: x.teacher_guide }));
    if (x.questions && x.questions.length) d.append(el('p', { className: 'small', style: 'margin-bottom:4px', textContent: 'Discussion questions:' }), el('ol', { className: 'small' }, x.questions.map((q) => el('li', { textContent: q }))));
    kids.push(d);
  }
  const done = el('button', { className: 'btn small', textContent: 'We finished this minute' });
  done.addEventListener('click', () => { done.disabled = true; done.textContent = 'Finished ✓'; count(x.id, 'done'); });
  kids.push(done);
  return el('div', { className: 'card stack' }, kids);
}

async function load() {
  document.querySelectorAll('[data-level]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === level)));
  $('college').hidden = level !== 'college';
  const list = $('list'); list.textContent = '';
  list.append(el('p', { className: 'muted', textContent: 'Loading…' }));
  const { data, error } = await db.rpc('news_school', { p_level: level || null });
  list.textContent = '';
  if (error) { list.append(el('p', { className: 'muted', textContent: 'Could not load the lessons. Check the connection and try again.' })); return; }
  if (!data || !data.length) { list.append(el('p', { className: 'muted', textContent: 'No lessons for this level yet. Check back soon.' })); return; }
  data.forEach((x) => list.append(card(x)));
}
document.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => {
  level = b.dataset.level;
  try { history.replaceState(null, '', level ? '?level=' + level : location.pathname); } catch (e) { /* ignore */ }
  load();
}));
load();
