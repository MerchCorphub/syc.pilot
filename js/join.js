// Banana Coach information request: saves a request that admins see under "Store sign-ups".
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const db = createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (id) => document.getElementById(id);
let toastTimer = null;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

const val = (id) => { const v = $(id).value.trim(); return v || null; };
$('join-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('website').value) return;               // filled only by bots
  const row = {
    store_name: val('store_name'), chain_name: val('chain_name'), contact_name: val('contact_name'), contact_role: val('contact_role'),
    phone: val('phone'), email: val('email'), street: val('street'), city: val('city'), state: val('state'), zip: val('zip'),
    daily_transactions: Math.round(Number($('daily').value)) || null, notes: val('notes'),
    agreed_contact: $('agree').checked,
  };
  if (!row.store_name || row.store_name.length < 2) return toast('Please enter the store name.');
  if (!row.contact_name || row.contact_name.length < 2) return toast('Please enter your name.');
  if (!row.phone && !row.email) return toast('Please give a phone number or an email.');
  if (row.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return toast('Please check the email address.');
  if (!row.city || row.city.length < 2) return toast('Please enter the city.');
  if (row.daily_transactions != null && (row.daily_transactions < 1 || row.daily_transactions > 100000)) return toast('Please check the number of transactions a day, or leave it blank.');
  if (!row.agreed_contact) return toast('Please tick the box so we can contact you.');
  $('send').disabled = true;
  const { error } = await db.from('store_signups').insert(row);
  $('send').disabled = false;
  if (error) return toast('Could not send. Check your connection and try again.');
  $('join-form').hidden = true;
  $('done-text').textContent = 'We received your request for ' + row.store_name + '. We will contact you with information about Banana Coach.';
  $('done').hidden = false;
  $('done').scrollIntoView({ block: 'start' });
});
