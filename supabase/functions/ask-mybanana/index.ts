// Ask MyBanana: answers shopper questions from the admin-approved knowledge base only.
// The AI key (ANTHROPIC_API_KEY) stays here on the server. Without it the function runs in a clearly labeled
// demo mode that matches approved answers by keywords; it never presents a demo answer as a live AI answer.
// Limits (per session per day, all shoppers per day, tokens per month) are checked in the database first.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATS = ['stages', 'choosing', 'storage', 'appearance', 'recipes', 'features', 'store', 'producer', 'offers', 'quality', 'food_safety', 'other'];
type K = { id: string; category: string; title: string; answer: string; stage: number | null; store: string | null; brand: string | null };

function system(knowledge: K[], storeName: string | null, offersOn: boolean) {
  return [
    'You are Ask MyBanana, the AI assistant in the My Banana app. Say you are an AI assistant if asked who you are.',
    'You help shoppers choose, store and enjoy bananas. Be friendly, practical and brief: 1 to 3 short sentences. Ask one short clarifying question when the question is unclear.',
    'The app uses four ripeness stages: 1 Green, 2 Firm Ready, 3 Ripe Ready, 4 Spotty. Use only these stage names.',
    'Answer ONLY from the APPROVED KNOWLEDGE below. If it does not cover the question, say you do not have that information yet, set answered=false, and suggest the shopper use Report a banana issue or contact support. Never make things up.',
    'Never invent or guess store inventory, prices, promotions, coupons, points, balances, product claims, health or nutrition claims, or retailer policies.',
    offersOn
      ? 'If asked about coupons, rewards, points or discounts, reply only: "Tap the offers button below to see what this store has." and set category=offers.'
      : 'If asked about coupons, rewards, points or discounts, reply only: "I don\'t have any offers to share right now." and set category=offers. Do not mention coupons, rewards or points otherwise.',
    'Never judge food safety from a description or photo and never say fruit is safe to eat. If someone asks whether fruit is safe, say you cannot judge that, and when in doubt they should not eat it. Set category=food_safety.',
    'Never guess which producer or brand grew a banana from how it looks.',
    'Ripening time depends on temperature, storage and the fruit\'s starting condition: never promise an exact ready date.',
    storeName ? `The shopper is at: ${storeName}. You know nothing else about this store unless the knowledge says so.` : 'The store is not known.',
    'Always reply by calling the reply tool.',
    'APPROVED KNOWLEDGE (JSON):',
    JSON.stringify(knowledge.map((k) => ({ category: k.category, stage: k.stage, store: k.store, brand: k.brand, title: k.title, answer: k.answer }))),
  ].join('\n');
}

// Demo mode: best keyword match among approved answers. Labeled as demo in the reply.
const STOP = new Set(['banana', 'bananas', 'the', 'and', 'are', 'can', 'how', 'why', 'what', 'when', 'does', 'did', 'you', 'your', 'my', 'mine', 'eat', 'get', 'got', 'for',
  'with', 'this', 'that', 'they', 'them', 'there', 'have', 'has', 'should', 'would', 'could', 'will', 'from', 'into', 'about', 'any', 'some', 'just', 'like', 'want']);
function demo(q: string, knowledge: K[]) {
  const words = [...new Set((q.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w)))];
  let best: K | null = null, score = 0, titleHit = false;
  for (const k of knowledge) {
    const title = k.title.toLowerCase(), hay = title + ' ' + k.answer.toLowerCase();
    let s = 0, t = false;
    for (const w of words) { const stem = w.replace(/(ing|es|e|s)$/, ''); if (stem.length < 3) continue; if (title.includes(stem)) { s += 2; t = true; } else if (hay.includes(stem)) s += 1; }
    if (s > score) { score = s; best = k; titleHit = t; }
  }
  if (!best || score < 2 || !titleHit) return { answer: "I don't have that information yet. You can use Report a banana issue or contact support.", category: 'other', answered: false };
  return { answer: best.answer, category: best.category, answered: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let body: { session_id?: string; device_id?: string; store_id?: string; question?: string; history?: { role: string; text: string }[]; offers_on?: boolean };
  try { body = await req.json(); } catch { return json({ error: 'bad request' }, 400); }
  if ((body as { ping?: boolean }).ping) return json({ ok: true, ai_connected: !!Deno.env.get('ANTHROPIC_API_KEY') });
  const question = String(body.question || '').trim().slice(0, 600);
  if (!UUID.test(body.session_id || '') || !question) return json({ error: 'bad request' }, 400);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const dev = UUID.test(body.device_id || '') ? body.device_id : null;
  const store = UUID.test(body.store_id || '') ? body.store_id : null;

  const { data: b, error: e1 } = await db.rpc('ask_server_begin', { p_session: body.session_id, p_device: dev, p_store: store });
  if (e1 || !b) return json({ ok: false, message: 'Ask MyBanana is not available right now. Please try again.' }, 503);
  if (!b.ok) {
    const msg = b.reason === 'off' ? 'Ask MyBanana is turned off right now.'
      : b.reason === 'session_limit' ? "You've reached today's question limit. Please come back tomorrow."
      : 'Ask MyBanana is very busy right now. Please try again later.';
    return json({ ok: false, message: msg, reason: b.reason });
  }
  const knowledge = (b.knowledge || []) as K[];
  const { data: ctx } = await db.rpc('ask_context', { p_device: dev, p_store: b.store_id });
  const offersOn = !!(ctx && (ctx.coupons || ctx.rewards));
  const storeName = ctx && ctx.store ? ctx.store.name : null;
  const key = Deno.env.get('ANTHROPIC_API_KEY');

  let out: { answer: string; category: string; answered: boolean } | null = null;
  let tokensIn = 0, tokensOut = 0, aiCall = 0, err = 0, demoMode = false;
  if (!key) {
    demoMode = true; out = demo(question, knowledge);
  } else {
    const history = (Array.isArray(body.history) ? body.history : []).slice(-6)
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
      .map((m) => ({ role: m.role, content: m.text.slice(0, 800) }));
    while (history.length && history[0].role !== 'user') history.shift();
    const messages = [...history, { role: 'user', content: question }]
      .reduce((acc: { role: string; content: string }[], m) => { if (acc.length && acc[acc.length - 1].role === m.role) acc[acc.length - 1].content += '\n' + m.content; else acc.push(m); return acc; }, []);
    try {
      aiCall = 1;
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({
          model: b.model, max_tokens: b.max_tokens, system: system(knowledge, storeName, offersOn), messages,
          tools: [{ name: 'reply', description: 'Send the answer to the shopper.', input_schema: { type: 'object', required: ['answer', 'category', 'answered'], properties: {
            answer: { type: 'string', description: 'The reply shown to the shopper. Plain text, no markdown.' },
            category: { type: 'string', enum: CATS },
            answered: { type: 'boolean', description: 'false when the approved knowledge did not cover the question' } } } }],
          tool_choice: { type: 'tool', name: 'reply' },
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j && j.error ? j.error.message : 'AI error ' + r.status);
      tokensIn = j.usage?.input_tokens || 0; tokensOut = j.usage?.output_tokens || 0;
      const t = (j.content || []).find((c: { type: string }) => c.type === 'tool_use');
      if (!t || typeof t.input?.answer !== 'string') throw new Error('no reply');
      out = { answer: t.input.answer.slice(0, 1200), category: CATS.includes(t.input.category) ? t.input.category : 'other', answered: t.input.answered !== false };
    } catch (e) {
      err = 1;
      console.error('ask-mybanana', (e as Error).message);
    }
  }
  await db.rpc('ask_server_finish', { p_session: body.session_id, p: {
    category: out ? out.category : null, answered: out ? out.answered : null, question: out && !out.answered ? question : (out ? question : ''),
    answer: out ? out.answer : '', ai_call: aiCall, tokens_in: tokensIn, tokens_out: tokensOut, error: err } });
  if (!out) return json({ ok: false, message: "Sorry, I couldn't answer just now. Please try again, or use Report a banana issue." }, 502);
  return json({ ok: true, demo: demoMode, answer: out.answer, category: out.category, answered: out.answered, offers: out.category === 'offers' && offersOn });
});
