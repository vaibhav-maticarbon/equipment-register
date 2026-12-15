// Equipment register backend: one Netlify Function, data saved in Netlify Blobs.
import { getStore } from '@netlify/blobs';

export const config = { path: '/api' };

const KEY = 'register';
const MAX_LOG = 2000;

const START_ITEMS = [
  ['Auger', 9], ['Wt balance', 8], ['Patch', 8], ['Supa', 8],
  ['Scale', 14], ['Notebook', 14], ['Pen', 14], ['Permanent marker', 14]
];
const T = true, F = false;
// name, asked, then one value per item above
const START_PEOPLE = [
  ['Mithun B', F, T, F, T, T, T, T, T, T],
  ['Naveen',   F, T, F, T, T, T, T, T, T],
  ['Kunal',    F, F, F, F, F, T, T, T, T],
  ['Pramod',   F, T, T, T, T, T, T, T, T],
  ['Ankit',    F, F, F, F, F, F, T, T, T],
  ['Nagendra', F, T, T, T, T, T, T, T, T],
  ['Rohit B',  F, T, T, T, T, T, T, T, T],
  ['Jitendra', T, T, F, T, T, T, T, T, T],
  ['Vikas',    T, F, F, T, T, T, T, T, T],
  ['Sagar',    F, F, F, F, T, T, T, T, T],
  ['Atul',     T, F, F, F, F, T, T, T, T],
  ['Rohit K',  F, F, F, F, F, T, T, T, T],
  ['Vishal',   F, F, F, F, F, T, T, T, T],
  ['Digambar', F, F, F, F, F, T, T, T, T]
];

const fmt = d => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const clean = s => String(s ?? '').trim();
const when = s => (s && /^\d{4}-\d{2}-\d{2}$/.test(s)) ? new Date(s + 'T12:00:00+05:30').toISOString() : new Date().toISOString();

function fresh() {
  const items = START_ITEMS.map(([name, total]) => ({ name, total }));
  const people = START_PEOPLE.map(r => ({
    name: r[0], asked: r[1], dates: {},
    issued: Object.fromEntries(items.map((it, i) => [it.name, r[i + 2]]))
  }));
  return { items, people, log: [{ at: new Date().toISOString(), person: '—', item: '—', action: 'Setup', note: 'Opening balance loaded' }] };
}

// what the page receives
function view(s) {
  return {
    items: s.items,
    people: s.people.map(p => ({
      name: p.name, asked: !!p.asked, issued: p.issued,
      dates: Object.fromEntries(Object.entries(p.dates || {}).map(([k, v]) => [k, fmt(v)]))
    })),
    log: s.log.slice(-300).reverse().map(l => ({ date: fmt(l.at), person: l.person, item: l.item, action: l.action, note: l.note || '' }))
  };
}

const person = (s, name) => { const p = s.people.find(x => x.name === name); if (!p) throw new Error('Person not found: ' + name); return p; };
const item = (s, name) => { const i = s.items.find(x => x.name === name); if (!i) throw new Error('Item not found: ' + name); return i; };
const given = (s, name) => s.people.filter(p => p.issued[name]).length;
const log = (s, person, item, action, note, at) => {
  s.log.push({ at: at || new Date().toISOString(), person, item, action, note: clean(note) });
  if (s.log.length > MAX_LOG) s.log = s.log.slice(-MAX_LOG);
};

export const actions = {
  getData() {},

  setIssued(s, name, itemName, value, note, date) {
    const p = person(s, name), it = item(s, itemName);
    value = !!value;
    if (!!p.issued[itemName] === value) return;
    if (value && given(s, itemName) >= it.total) throw new Error(`No ${itemName} left in store (${given(s, itemName)} of ${it.total} given).`);
    p.issued[itemName] = value;
    const at = when(date);
    if (value) { p.dates = p.dates || {}; p.dates[itemName] = at; }
    log(s, name, itemName, value ? 'Issued' : 'Returned', note, at);
  },

  setAsked(s, name, value) { person(s, name).asked = !!value; },

  resetAsked(s) { s.people.forEach(p => p.asked = false); log(s, '—', '—', 'Asked list reset'); },

  addSurveyor(s, name) {
    name = clean(name);
    if (!name) throw new Error('Enter a name.');
    if (s.people.some(p => p.name === name)) throw new Error(name + ' is already in the list.');
    s.people.push({ name, asked: false, dates: {}, issued: Object.fromEntries(s.items.map(i => [i.name, false])) });
    log(s, name, '—', 'Person added');
  },

  removeSurveyor(s, name) {
    const p = person(s, name);
    if (Object.values(p.issued).some(Boolean)) throw new Error(name + ' still has equipment. Take it back first.');
    s.people = s.people.filter(x => x !== p);
    log(s, name, '—', 'Person removed');
  },

  addItem(s, name, total) {
    name = clean(name); total = Number(total);
    if (!name) throw new Error('Enter an item name.');
    if (!(total >= 0)) throw new Error('Enter a valid total.');
    if (s.items.some(i => i.name === name)) throw new Error(name + ' already exists.');
    s.items.push({ name, total });
    s.people.forEach(p => p.issued[name] = false);
    log(s, '—', name, 'Item added', 'Total ' + total);
  },

  updateTotal(s, name, total) {
    total = Number(total);
    const it = item(s, name);
    if (!(total >= 0)) throw new Error('Enter a valid total.');
    if (total < given(s, name)) throw new Error(`Total cannot be less than given out (${given(s, name)}).`);
    it.total = total;
    log(s, '—', name, 'Total changed', 'New total ' + total);
  }
};

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
});

export default async (req) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'Use POST' }, 405);
  let body;
  try { body = await req.json(); } catch { return json({ ok: false, error: 'Bad request' }, 400); }
  const fn = actions[body.action];
  if (!fn) return json({ ok: false, error: 'Unknown action' }, 400);

  const store = getStore({ name: 'equipment', consistency: 'strong' });
  try {
    const saved = await store.get(KEY, { type: 'json' });
    const s = saved || fresh();
    fn(s, ...(body.args || []));
    if (!saved || body.action !== 'getData') await store.setJSON(KEY, s);
    return json({ ok: true, data: view(s) });
  } catch (e) {
    return json({ ok: false, error: e.message });
  }
};
