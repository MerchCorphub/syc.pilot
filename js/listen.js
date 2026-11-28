// Talking QR codes: mybanana.app/listen/?g=<slug> plays a short audio guide.
// A recording plays if one was uploaded; otherwise the phone reads the script aloud.
// Phones only allow sound after a tap, so autoplay is tried and the Play button is the fallback.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const db = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, kids = []) => { const n = Object.assign(document.createElement(tag), props); [].concat(kids).forEach((k) => n.append(k)); return n; };
const slug = (new URLSearchParams(location.search).get('g') || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 50);
const audio = $('audio');
const PLAY = 'M8 5v14l11-7z', PAUSE = 'M6 5h4v14H6zM14 5h4v14h-4z', AGAIN = 'M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z';
let guide = null, mode = null, logged = false, speaking = false, utter = null, spokenTimer = null;

function setButton(state) {
  const label = { play: 'Play', pause: 'Pause', again: 'Play again' }[state];
  $('icon').setAttribute('d', state === 'pause' ? PAUSE : state === 'again' ? AGAIN : PLAY);
  $('play-label').textContent = label; $('play').setAttribute('aria-label', label);
}
async function logPlay() {
  if (logged || !guide) return; logged = true;
  await db.from('audio_plays').insert({ guide_id: guide.id, mode });
}
// ---- recording ----
function playRecording() {
  if (!audio.paused) { audio.pause(); return; }
  audio.play().then(() => { logPlay(); }).catch(() => setButton('play'));
}
audio.addEventListener('play', () => setButton('pause'));
audio.addEventListener('pause', () => setButton(audio.ended ? 'again' : 'play'));
audio.addEventListener('ended', () => setButton('again'));
audio.addEventListener('timeupdate', () => { if (audio.duration) $('progress').style.width = (audio.currentTime / audio.duration * 100) + '%'; });
audio.addEventListener('error', () => { if (mode === 'recording' && guide) { mode = 'voice'; $('sub').textContent = 'Tap play to listen.'; } });
// ---- phone voice ----
function pickVoice() {
  const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  return vs.find((v) => /en[-_]US/i.test(v.lang) && /natural|premium|enhanced|samantha|google/i.test(v.name)) || vs.find((v) => /en[-_]US/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
}
function playVoice() {
  if (!('speechSynthesis' in window)) { toast('This phone cannot read aloud. Tap "Read along" to read the guide.'); return; }
  if (speaking) { speechSynthesis.cancel(); speaking = false; clearInterval(spokenTimer); setButton('play'); return; }
  speechSynthesis.cancel();
  utter = new SpeechSynthesisUtterance(guide.script);
  const v = pickVoice(); if (v) utter.voice = v;
  utter.lang = (v && v.lang) || 'en-US'; utter.rate = 0.95;
  const total = guide.script.length; let start = Date.now();
  utter.onstart = () => { speaking = true; setButton('pause'); start = Date.now(); logPlay();
    clearInterval(spokenTimer); spokenTimer = setInterval(() => { const est = total / 14; $('progress').style.width = Math.min(98, (Date.now() - start) / 1000 / est * 100) + '%'; }, 300); };
  utter.onboundary = (e) => { if (e.charIndex) $('progress').style.width = (e.charIndex / total * 100) + '%'; };
  utter.onend = () => { speaking = false; clearInterval(spokenTimer); $('progress').style.width = '100%'; setButton('again'); };
  utter.onerror = () => { speaking = false; clearInterval(spokenTimer); setButton('play'); };
  speechSynthesis.speak(utter);
  setTimeout(() => { if (!speaking && utter) toast('No sound? Turn up the volume or turn off silent mode, then tap Play again. You can also tap "Read along".'); }, 3000);
}
$('play').addEventListener('click', () => (mode === 'recording' ? playRecording() : playVoice()));
$('show-text').addEventListener('click', () => { const s = $('script'); s.hidden = !s.hidden; $('show-text').textContent = s.hidden ? 'Read along' : 'Hide text'; });
let toastTimer = null;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000); }

async function boot() {
  const { data: all, error } = await db.from('audio_guides').select('id,slug,title,script,audio_path,sort').eq('active', true).order('sort');
  if (error) { $('sub').textContent = 'This guide could not load. Check your connection and try again.'; return; }
  const list = all || [];
  guide = list.find((g) => g.slug === slug) || null;
  const others = list.filter((g) => !guide || g.id !== guide.id);
  if (others.length) {
    $('more').append(el('h2', { textContent: guide ? 'More to listen to' : 'Listen and learn', style: 'margin:8px 0' }));
    others.forEach((g) => $('more').append(el('a', { href: '?g=' + encodeURIComponent(g.slug), textContent: '▶  ' + g.title })));
  }
  if (!guide) { $('title').textContent = 'Listen and learn'; $('sub').textContent = slug ? 'That guide is not available. Pick one below.' : 'Pick a guide below.'; return; }
  document.title = 'My Banana · ' + guide.title;
  $('title').textContent = guide.title;
  $('script').textContent = guide.script;
  $('play').hidden = false; $('bar').hidden = false; $('show-text').hidden = false;
  if (guide.audio_path) {
    mode = 'recording';
    audio.src = SUPABASE_URL + '/storage/v1/object/public/audio-guides/' + guide.audio_path.split('/').map(encodeURIComponent).join('/');
    $('sub').textContent = 'Tap play to listen.';
    audio.play().then(() => { $('sub').textContent = 'Playing now.'; logPlay(); }).catch(() => {});   // works only where the phone allows autoplay
  } else {
    mode = 'voice';
    $('sub').textContent = 'Tap play and your phone will read this guide aloud.';
    if ('speechSynthesis' in window) speechSynthesis.getVoices();
  }
  setButton('play');
}
boot();
