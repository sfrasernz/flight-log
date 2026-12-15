import { createClient } from '@supabase/supabase-js';
import './style.css';
import { photoToDataUrl, readTimers, checkReading } from './eis.js';

const env = import.meta.env;
const USER_DOMAIN = env.VITE_USERNAME_DOMAIN || 'flightlog.local';
const FUEL_UNIT = env.VITE_FUEL_UNIT || 'L';
const OIL_UNIT = env.VITE_OIL_UNIT || 'qt';

const app = document.getElementById('app');

if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_PUBLISHABLE_KEY) {
  app.innerHTML = `<div class="screen center"><div class="card"><h2>Setup needed</h2>
    <p class="muted">Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, then rebuild. See README.md.</p></div></div>`;
  throw new Error('Supabase settings missing');
}

const sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY);

// ---------- state ----------
const state = {
  session: null,
  aircraft: [],
  flights: [],
  filter: localStorage.getItem('fl.filter') || 'all',
  loaded: false,
};

// ---------- helpers ----------
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (v) => (v === '' || v == null ? null : Number(v));
const fmt1 = (v) => (v == null ? '–' : Number(v).toFixed(1));
const fmtDate = (d) =>
  new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const monthKey = (d) =>
  new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const toEmail = (u) => (u.includes('@') ? u.trim() : `${u.trim().toLowerCase()}@${USER_DOMAIN}`);
const aircraftById = (id) => state.aircraft.find((a) => a.id === id);

function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, 2600);
}

// Latest flight (by hobbs) for an aircraft, optionally excluding one flight id.
function lastFlight(aircraftId, excludeId) {
  return state.flights
    .filter((f) => f.aircraft_id === aircraftId && f.id !== excludeId)
    .sort((a, b) => Number(b.hobbs_end) - Number(a.hobbs_end))[0];
}

// ---------- data ----------
async function loadData() {
  const [a, f] = await Promise.all([
    sb.from('aircraft').select('*').order('registration'),
    sb.from('flights').select('*').order('flight_date', { ascending: false }).order('hobbs_end', { ascending: false }),
  ]);
  if (a.error || f.error) {
    toast((a.error || f.error).message, 'error');
    return;
  }
  state.aircraft = a.data;
  state.flights = f.data;
  state.loaded = true;
}

// ---------- routing ----------
const routes = {
  '': renderFlights,
  flights: renderFlights,
  new: () => renderFlightForm(),
  flight: (id) => renderFlightForm(id),
  aircraft: renderAircraft,
  'aircraft-edit': (id) => renderAircraftForm(id),
};

function go(path) {
  location.hash = '#/' + path;
}

let loading = null;
async function route() {
  if (!state.session) return renderLogin();
  if (!state.loaded) {
    app.innerHTML = `<div class="screen center"><div class="spinner"></div></div>`;
    loading ||= loadData().finally(() => (loading = null));
    await loading;
    if (!state.session) return;
  }
  const [name, id] = location.hash.replace(/^#\/?/, '').split('/');
  (routes[name] || renderFlights)(id);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);

function shell(active, title, body, headerRight = '') {
  app.innerHTML = `
    <header class="topbar"><h1>${title}</h1><div class="topbar-right">${headerRight}</div></header>
    <main class="screen">${body}</main>
    <nav class="tabbar">
      <a href="#/flights" class="${active === 'flights' ? 'on' : ''}">
        <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg><span>Flights</span></a>
      <a href="#/new" class="fab" aria-label="Log a flight">
        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></a>
      <a href="#/aircraft" class="${active === 'aircraft' ? 'on' : ''}">
        <svg viewBox="0 0 24 24"><path d="M12 3c-.8 0-1.4.7-1.4 1.5V10L3 14.5v2l7.6-2.4V19L8.5 20.6V22l3.5-1 3.5 1v-1.4L13.4 19v-4.9l7.6 2.4v-2L13.4 10V4.5C13.4 3.7 12.8 3 12 3z"/></svg><span>Aircraft</span></a>
    </nav>`;
}

// ---------- login ----------
function renderLogin() {
  app.innerHTML = `
    <main class="screen center login">
      <div class="brand"><img src="/icon.svg" alt="" /><h1>Flight Log</h1></div>
      <form class="card" id="login">
        <label>Username<input name="u" autocomplete="username" autocapitalize="none" required /></label>
        <label>Password<input name="p" type="password" autocomplete="current-password" required /></label>
        <button class="btn primary block" type="submit">Sign in</button>
      </form>
    </main>`;
  document.getElementById('login').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    const { error } = await sb.auth.signInWithPassword({ email: toEmail(fd.get('u')), password: fd.get('p') });
    if (error) {
      toast('Wrong username or password', 'error');
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  };
}

// ---------- flights list ----------
function renderFlights() {
  const ac = state.aircraft;
  if (state.filter !== 'all' && !aircraftById(state.filter)) state.filter = 'all';
  const list = state.flights.filter((f) => state.filter === 'all' || f.aircraft_id === state.filter);
  const total = list.reduce((s, f) => s + Number(f.hours_flown || 0), 0);
  const thisYear = String(new Date().getFullYear());
  const yearHrs = list
    .filter((f) => f.flight_date.startsWith(thisYear))
    .reduce((s, f) => s + Number(f.hours_flown || 0), 0);

  const chips =
    ac.length > 1
      ? `<div class="chips">
          <button data-f="all" class="chip ${state.filter === 'all' ? 'on' : ''}">All</button>
          ${ac.map((a) => `<button data-f="${a.id}" class="chip ${state.filter === a.id ? 'on' : ''}">${esc(a.registration)}</button>`).join('')}
        </div>`
      : '';

  let body;
  if (!ac.length) {
    body = `<div class="empty"><p>Add your first aircraft to start logging.</p>
      <a class="btn primary" href="#/aircraft-edit">Add aircraft</a></div>`;
  } else if (!list.length) {
    body = `${chips}<div class="empty"><p>No flights yet.</p><a class="btn primary" href="#/new">Log a flight</a></div>`;
  } else {
    let lastMonth = '';
    const rows = list
      .map((f) => {
        const m = monthKey(f.flight_date);
        const header = m !== lastMonth ? `<h3 class="section">${m}</h3>` : '';
        lastMonth = m;
        const pax = [f.passenger_2, f.passenger_3, f.passenger_4].filter(Boolean);
        return `${header}
          <a class="flight" href="#/flight/${f.id}">
            <div class="flight-main">
              <div class="flight-top">
                <span class="date">${fmtDate(f.flight_date)}</span>
                ${ac.length > 1 ? `<span class="tag">${esc(aircraftById(f.aircraft_id)?.registration)}</span>` : ''}
              </div>
              <div class="desc">${esc(f.description || 'Flight')}</div>
              <div class="people">${esc(f.pilot)}${pax.length ? ` <span class="muted">+ ${esc(pax.join(', '))}</span>` : ''}</div>
            </div>
            <div class="hrs"><b>${fmt1(f.hours_flown)}</b><small>hrs</small></div>
          </a>`;
      })
      .join('');
    body = `${chips}
      <div class="stats">
        <div><b>${total.toFixed(1)}</b><small>Total hrs</small></div>
        <div><b>${yearHrs.toFixed(1)}</b><small>${thisYear} hrs</small></div>
        <div><b>${list.length}</b><small>Flights</small></div>
      </div>
      <div class="list">${rows}</div>`;
  }

  shell(
    'flights',
    'Flights',
    body,
    `<button class="icon-btn" id="export" title="Export CSV" aria-label="Export CSV">
       <svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button>`
  );

  app.querySelectorAll('[data-f]').forEach((b) => {
    b.onclick = () => {
      state.filter = b.dataset.f;
      localStorage.setItem('fl.filter', state.filter);
      renderFlights();
    };
  });
  document.getElementById('export').onclick = () => exportCsv(list);
}

function exportCsv(list) {
  const cols = [
    ['Date', (f) => f.flight_date],
    ['Aircraft', (f) => aircraftById(f.aircraft_id)?.registration],
    ['Description', (f) => f.description],
    ['Pilot', (f) => f.pilot],
    ['Passenger 2', (f) => f.passenger_2],
    ['Passenger 3', (f) => f.passenger_3],
    ['Passenger 4', (f) => f.passenger_4],
    ['Tach start', (f) => f.tach_start],
    ['Tach end', (f) => f.tach_end],
    ['Hobbs start', (f) => f.hobbs_start],
    ['Hobbs end', (f) => f.hobbs_end],
    ['Hours flown', (f) => f.hours_flown],
    [`Oil added (${OIL_UNIT})`, (f) => f.oil_added],
    [`Fuel remaining (${FUEL_UNIT})`, (f) => f.fuel_remaining],
  ];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols.map((c) => cell(c[0])).join(','), ...list.map((f) => cols.map((c) => cell(c[1](f))).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `flight-log-${today()}.csv`;
  a.click();
}

// ---------- flight form ----------
function renderFlightForm(id) {
  const existing = id ? state.flights.find((f) => f.id === id) : null;
  if (id && !existing) return go('flights');
  const active = state.aircraft.filter((a) => a.active || a.id === existing?.aircraft_id);
  if (!active.length) return go('aircraft-edit');

  const defaultAc =
    existing?.aircraft_id ||
    (state.filter !== 'all' && aircraftById(state.filter)?.active ? state.filter : null) ||
    localStorage.getItem('fl.lastAircraft') ||
    active[0].id;
  const acId = active.some((a) => a.id === defaultAc) ? defaultAc : active[0].id;
  const f = existing || {
    flight_date: today(),
    pilot: localStorage.getItem('fl.lastPilot') || '',
    oil_added: 0,
  };

  const names = [...new Set(state.flights.flatMap((x) => [x.pilot, x.passenger_2, x.passenger_3, x.passenger_4]).filter(Boolean))].sort();
  const v = (k) => esc(f[k] ?? '');

  shell(
    'new',
    existing ? 'Edit flight' : 'Log flight',
    `<form id="flight" class="form" novalidate>
      <datalist id="names">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>

      <div class="group">
        <label>Aircraft
          ${
            active.length <= 4
              ? `<div class="seg" id="acSeg">${active
                  .map((a) => `<button type="button" data-ac="${a.id}" class="${a.id === acId ? 'on' : ''}">${esc(a.registration)}</button>`)
                  .join('')}</div><input type="hidden" name="aircraft_id" value="${acId}" />`
              : `<select name="aircraft_id">${active
                  .map((a) => `<option value="${a.id}" ${a.id === acId ? 'selected' : ''}>${esc(a.registration)}</option>`)
                  .join('')}</select>`
          }
        </label>
        <label>Date<input type="date" name="flight_date" value="${v('flight_date')}" required /></label>
        <label>Description<input name="description" value="${v('description')}" placeholder="e.g. Local circuits, trip to Taupō" /></label>
      </div>

      <h3 class="section">People</h3>
      <div class="group">
        <label>Pilot<input name="pilot" list="names" value="${v('pilot')}" autocapitalize="words" required /></label>
        <label>Passenger 2<input name="passenger_2" list="names" value="${v('passenger_2')}" autocapitalize="words" /></label>
        <label>Passenger 3<input name="passenger_3" list="names" value="${v('passenger_3')}" autocapitalize="words" /></label>
        <label>Passenger 4<input name="passenger_4" list="names" value="${v('passenger_4')}" autocapitalize="words" /></label>
      </div>

      <div class="eis">
        <div class="eis-text"><b>Fill from EIS photo</b><small>Photograph the Aircraft Timers page to fill Hobbs and Tacho end</small></div>
        <div class="eis-btns">
          <button type="button" class="btn" data-pick="camera">
            <svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>Take photo</button>
          <button type="button" class="btn" data-pick="library">
            <svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-8 8"/></svg>Choose photo</button>
        </div>
        <input type="file" accept="image/*" capture="environment" id="eisCamera" hidden />
        <input type="file" accept="image/*" id="eisLibrary" hidden />
      </div>

      <h3 class="section">Hobbs</h3>
      <div class="group">
        <div class="row">
          <label>Start<input name="hobbs_start" inputmode="decimal" value="${v('hobbs_start')}" required /></label>
          <label>End<input name="hobbs_end" inputmode="decimal" value="${v('hobbs_end')}" required /></label>
        </div>
        <div class="computed"><span>Hours flown</span><b id="flown">–</b></div>
      </div>

      <h3 class="section">Tacho</h3>
      <div class="group">
        <div class="row">
          <label>Start<input name="tach_start" inputmode="decimal" value="${v('tach_start')}" /></label>
          <label>End<input name="tach_end" inputmode="decimal" value="${v('tach_end')}" /></label>
        </div>
      </div>

      <h3 class="section">Fuel &amp; oil</h3>
      <div class="group">
        <div class="row">
          <label>Oil added (${OIL_UNIT})<input name="oil_added" inputmode="decimal" value="${v('oil_added')}" /></label>
          <label>Fuel remaining (${FUEL_UNIT})<input name="fuel_remaining" inputmode="decimal" value="${v('fuel_remaining')}" /></label>
        </div>
      </div>

      <button class="btn primary block" type="submit">${existing ? 'Save changes' : 'Save flight'}</button>
      ${existing ? `<button class="btn danger block" type="button" id="del">Delete flight</button>` : ''}
    </form>`,
    `<a class="text-btn" href="#/flights">Cancel</a>`
  );

  const form = document.getElementById('flight');
  const el = (n) => form.elements[n];

  // Prefill start readings from the aircraft's previous flight.
  function prefill(force) {
    if (existing) return;
    const prev = lastFlight(el('aircraft_id').value);
    if (force || !el('hobbs_start').value) el('hobbs_start').value = prev?.hobbs_end ?? '';
    if (force || !el('tach_start').value) el('tach_start').value = prev?.tach_end ?? '';
  }
  function updateFlown() {
    const s = num(el('hobbs_start').value);
    const e = num(el('hobbs_end').value);
    const out = document.getElementById('flown');
    if (s == null || e == null || isNaN(s) || isNaN(e)) return (out.textContent = '–'), out.classList.remove('bad');
    const d = e - s;
    out.textContent = d.toFixed(1) + ' hrs';
    out.classList.toggle('bad', d < 0);
  }

  form.querySelectorAll('[data-ac]').forEach((b) => {
    b.onclick = () => {
      form.querySelectorAll('[data-ac]').forEach((x) => x.classList.toggle('on', x === b));
      el('aircraft_id').value = b.dataset.ac;
      prefill(true);
      updateFlown();
    };
  });
  if (el('aircraft_id').tagName === 'SELECT') el('aircraft_id').onchange = () => (prefill(true), updateFlown());
  form.addEventListener('input', updateFlown);

  // EIS photo -> Hobbs/Tach end. Two inputs so "Take photo" opens the camera directly.
  form.querySelector('[data-pick=camera]').onclick = () => document.getElementById('eisCamera').click();
  form.querySelector('[data-pick=library]').onclick = () => document.getElementById('eisLibrary').click();
  for (const input of [document.getElementById('eisCamera'), document.getElementById('eisLibrary')]) {
    input.onchange = () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      openReadingSheet(file, {
        hobbsStart: num(el('hobbs_start').value),
        tachStart: num(el('tach_start').value),
        apply: ({ hobbs, tach }) => {
          if (hobbs != null) el('hobbs_end').value = hobbs.toFixed(1);
          if (tach != null) el('tach_end').value = tach.toFixed(1);
          updateFlown();
          toast('Readings filled in', 'ok');
        },
      });
    };
  }
  prefill(false);
  updateFlown();

  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const rec = {
      aircraft_id: fd.aircraft_id,
      flight_date: fd.flight_date,
      description: fd.description.trim() || null,
      pilot: fd.pilot.trim(),
      passenger_2: fd.passenger_2.trim() || null,
      passenger_3: fd.passenger_3.trim() || null,
      passenger_4: fd.passenger_4.trim() || null,
      hobbs_start: num(fd.hobbs_start),
      hobbs_end: num(fd.hobbs_end),
      tach_start: num(fd.tach_start),
      tach_end: num(fd.tach_end),
      oil_added: num(fd.oil_added) ?? 0,
      fuel_remaining: num(fd.fuel_remaining),
    };
    const numeric = ['hobbs_start', 'hobbs_end', 'tach_start', 'tach_end', 'oil_added', 'fuel_remaining'];
    if (!rec.flight_date) return toast('Enter the date', 'error');
    if (!rec.pilot) return toast('Enter the pilot', 'error');
    if (numeric.some((k) => rec[k] != null && isNaN(rec[k]))) return toast('Check the numbers', 'error');
    if (rec.hobbs_start == null || rec.hobbs_end == null) return toast('Enter Hobbs start and end', 'error');
    if (rec.hobbs_end < rec.hobbs_start) return toast('Hobbs end is less than start', 'error');
    if (rec.tach_start != null && rec.tach_end != null && rec.tach_end < rec.tach_start)
      return toast('Tacho end is less than start', 'error');

    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    const q = existing
      ? sb.from('flights').update(rec).eq('id', existing.id).select().single()
      : sb.from('flights').insert(rec).select().single();
    const { data, error } = await q;
    btn.disabled = false;
    if (error) return toast(error.message, 'error');

    if (existing) Object.assign(existing, data);
    else state.flights.unshift(data);
    state.flights.sort((a, b) => b.flight_date.localeCompare(a.flight_date) || b.hobbs_end - a.hobbs_end);
    localStorage.setItem('fl.lastPilot', rec.pilot);
    localStorage.setItem('fl.lastAircraft', rec.aircraft_id);
    toast(existing ? 'Flight updated' : 'Flight saved', 'ok');
    go('flights');
  };

  document.getElementById('del')?.addEventListener('click', async () => {
    if (!confirm('Delete this flight?')) return;
    const { error } = await sb.from('flights').delete().eq('id', existing.id);
    if (error) return toast(error.message, 'error');
    state.flights = state.flights.filter((x) => x.id !== existing.id);
    toast('Flight deleted');
    go('flights');
  });
}

// ---------- EIS photo reading sheet ----------
function openReadingSheet(file, { hobbsStart, tachStart, apply }) {
  const sheet = document.createElement('div');
  sheet.className = 'sheet-wrap';
  const preview = URL.createObjectURL(file);
  sheet.innerHTML = `
    <div class="sheet" role="dialog" aria-label="Readings from photo">
      <div class="sheet-head"><h2>Readings from photo</h2><button type="button" class="text-btn" data-close>Cancel</button></div>
      <img class="sheet-photo" src="${preview}" alt="EIS photo" />
      <div class="sheet-body"><div class="reading-status"><div class="spinner"></div><span>Reading the timers…</span></div></div>
    </div>`;
  document.body.appendChild(sheet);
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => sheet.classList.add('show'));
  let closed = false;
  const close = () => {
    closed = true;
    sheet.classList.remove('show');
    document.body.classList.remove('no-scroll');
    setTimeout(() => (sheet.remove(), URL.revokeObjectURL(preview)), 250);
  };
  sheet.querySelector('[data-close]').onclick = close;
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) close();
  });
  const body = sheet.querySelector('.sheet-body');

  (async () => {
    let r;
    try {
      const image = await photoToDataUrl(file);
      const { data } = await sb.auth.getSession();
      if (!data.session) throw new Error('Please sign in again');
      r = await readTimers(image, data.session.access_token);
    } catch (e) {
      if (closed) return;
      body.innerHTML = `<p class="reading-error">${esc(e.message)}</p>
        <p class="muted small">Try a straighter photo with less glare, or enter the numbers by hand.</p>
        <button type="button" class="btn block" data-close>Close</button>`;
      body.querySelector('[data-close]').onclick = close;
      return;
    }
    if (closed) return;
    body.innerHTML = `
      <form class="form" id="readingForm" novalidate>
        <div class="group">
          <div class="row">
            <label>Hobbs end<input name="hobbs" inputmode="decimal" value="${r.hobbs != null ? r.hobbs.toFixed(1) : ''}" /></label>
            <label>Tacho end<input name="tach" inputmode="decimal" value="${r.tach != null ? r.tach.toFixed(1) : ''}" /></label>
          </div>
          <div class="computed"><span>Hours flown</span><b id="sheetFlown">–</b></div>
        </div>
        <ul class="warnings" id="warnings"></ul>
        <p class="muted small">Check these against the photo before using them.</p>
        <button class="btn primary block" type="submit">Use these readings</button>
      </form>`;
    const rf = body.querySelector('#readingForm');
    const refresh = () => {
      const hobbs = num(rf.elements.hobbs.value);
      const tach = num(rf.elements.tach.value);
      const ok = (x) => x != null && !isNaN(x);
      const flown = document.getElementById('sheetFlown');
      const d = ok(hobbs) && hobbsStart != null ? hobbs - hobbsStart : null;
      flown.textContent = d == null ? '–' : d.toFixed(1) + ' hrs';
      flown.classList.toggle('bad', d != null && d < 0);
      const warnings = checkReading({
        hobbsStart,
        tachStart,
        hobbs: ok(hobbs) ? hobbs : null,
        tach: ok(tach) ? tach : null,
        hobbsCurrent: r.hobbs_current,
      });
      document.getElementById('warnings').innerHTML = warnings.map((w) => `<li>${esc(w)}</li>`).join('');
    };
    rf.addEventListener('input', refresh);
    refresh();
    rf.onsubmit = (e) => {
      e.preventDefault();
      const hobbs = num(rf.elements.hobbs.value);
      const tach = num(rf.elements.tach.value);
      if ([hobbs, tach].some((x) => x != null && isNaN(x))) return toast('Check the numbers', 'error');
      apply({ hobbs, tach });
      close();
    };
  })();
}

// ---------- aircraft ----------
function renderAircraft() {
  const cards = state.aircraft
    .map((a) => {
      const fl = state.flights.filter((f) => f.aircraft_id === a.id);
      const hrs = fl.reduce((s, f) => s + Number(f.hours_flown || 0), 0);
      const last = lastFlight(a.id);
      return `<a class="ac-card ${a.active ? '' : 'inactive'}" href="#/aircraft-edit/${a.id}">
          <div class="ac-head"><b>${esc(a.registration)}</b><span class="muted">${esc(a.type || '')}</span>
            ${a.active ? '' : '<span class="tag">Inactive</span>'}</div>
          <div class="ac-stats">
            <div><small>Hobbs</small><b>${fmt1(last?.hobbs_end)}</b></div>
            <div><small>Tacho</small><b>${fmt1(last?.tach_end)}</b></div>
            <div><small>Logged</small><b>${hrs.toFixed(1)}</b></div>
            <div><small>Fuel</small><b>${last?.fuel_remaining != null ? fmt1(last.fuel_remaining) + ' ' + FUEL_UNIT : '–'}</b></div>
          </div>
          ${last ? `<div class="muted small">Last flown ${fmtDate(last.flight_date)} by ${esc(last.pilot)}</div>` : ''}
        </a>`;
    })
    .join('');
  shell(
    'aircraft',
    'Aircraft',
    `${cards || '<div class="empty"><p>No aircraft yet.</p></div>'}
     <a class="btn primary block" href="#/aircraft-edit">Add aircraft</a>
     <button class="btn block" id="logout">Sign out</button>`
  );
  document.getElementById('logout').onclick = () => sb.auth.signOut();
}

function renderAircraftForm(id) {
  const a = id ? aircraftById(id) : null;
  const used = a && state.flights.some((f) => f.aircraft_id === a.id);
  shell(
    'aircraft',
    a ? esc(a.registration) : 'Add aircraft',
    `<form id="acf" class="form">
      <div class="group">
        <label>Registration<input name="registration" value="${esc(a?.registration)}" placeholder="ZK-ABC" autocapitalize="characters" required /></label>
        <label>Type<input name="type" value="${esc(a?.type)}" placeholder="e.g. Cessna 172" /></label>
        <label>Notes<textarea name="notes" rows="3">${esc(a?.notes)}</textarea></label>
        ${a ? `<label class="switch"><span>Active (shown when logging)</span><input type="checkbox" name="active" ${a.active ? 'checked' : ''} /></label>` : ''}
      </div>
      <button class="btn primary block" type="submit">${a ? 'Save' : 'Add aircraft'}</button>
      ${a && !used ? `<button class="btn danger block" type="button" id="del">Delete aircraft</button>` : ''}
    </form>`,
    `<a class="text-btn" href="#/aircraft">Cancel</a>`
  );
  const form = document.getElementById('acf');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const rec = {
      registration: fd.get('registration').trim().toUpperCase(),
      type: fd.get('type').trim() || null,
      notes: fd.get('notes').trim() || null,
    };
    if (a) rec.active = fd.get('active') === 'on';
    if (!rec.registration) return toast('Enter the registration', 'error');
    const { data, error } = a
      ? await sb.from('aircraft').update(rec).eq('id', a.id).select().single()
      : await sb.from('aircraft').insert(rec).select().single();
    if (error) return toast(error.code === '23505' ? 'That registration already exists' : error.message, 'error');
    if (a) Object.assign(a, data);
    else state.aircraft.push(data);
    state.aircraft.sort((x, y) => x.registration.localeCompare(y.registration));
    toast('Saved', 'ok');
    go('aircraft');
  };
  document.getElementById('del')?.addEventListener('click', async () => {
    if (!confirm(`Delete ${a.registration}?`)) return;
    const { error } = await sb.from('aircraft').delete().eq('id', a.id);
    if (error) return toast(error.message, 'error');
    state.aircraft = state.aircraft.filter((x) => x.id !== a.id);
    go('aircraft');
  });
}

// ---------- boot ----------
let booted = false;
sb.auth.onAuthStateChange((_event, session) => {
  const changed = !!session !== !!state.session;
  state.session = session;
  if (!session) {
    state.loaded = false;
    state.aircraft = [];
    state.flights = [];
  }
  // Defer so we never call Supabase from inside the auth callback.
  if (!booted || changed) setTimeout(route, 0);
  booted = true;
});
