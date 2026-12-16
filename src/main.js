import { createClient } from '@supabase/supabase-js';
import '@fontsource-variable/inter/opsz.css';
import './style.css';
import { photoToDataUrl, readTimers, checkReading } from './eis.js';

const env = import.meta.env;
const USER_DOMAIN = env.VITE_USERNAME_DOMAIN || 'flightlog.local';
const FUEL_UNIT = env.VITE_FUEL_UNIT || 'L';
const OIL_UNIT = env.VITE_OIL_UNIT || 'qt';
// This app logs one aircraft.
const REG = (env.VITE_AIRCRAFT_REG || 'ZK-OFC').toUpperCase();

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
  aircraft: null, // the one aircraft row (REG)
  flights: [],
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

// Signed-in person's name: the name they set on the Account page, else their username capitalised.
function myName() {
  const u = state.session?.user;
  if (!u) return '';
  const m = u.user_metadata || {};
  const set = (m.display_name || m.full_name || m.name || '').trim();
  if (set) return set;
  const login = (u.email || '').split('@')[0];
  return login.charAt(0).toUpperCase() + login.slice(1);
}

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

// Latest flight (by Hobbs), optionally excluding one flight id.
function lastFlight(excludeId) {
  return state.flights.filter((f) => f.id !== excludeId).sort((a, b) => Number(b.hobbs_end) - Number(a.hobbs_end))[0];
}

// ---------- data ----------
async function loadData() {
  // Find this app's aircraft, creating its row the first time.
  let a = await sb.from('aircraft').select('*').eq('registration', REG).maybeSingle();
  if (!a.error && !a.data) a = await sb.from('aircraft').insert({ registration: REG }).select().single();
  if (a.error) return toast(a.error.message, 'error');
  const f = await sb
    .from('flights')
    .select('*')
    .eq('aircraft_id', a.data.id)
    .order('flight_date', { ascending: false })
    .order('hobbs_end', { ascending: false });
  if (f.error) return toast(f.error.message, 'error');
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
  'aircraft-edit': () => renderAircraftForm(),
  stats: renderStats,
  account: renderAccount,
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
      <a href="#/stats" class="${active === 'stats' ? 'on' : ''}">
        <svg viewBox="0 0 24 24"><path d="M5 20V11M12 20V4M19 20v-6"/></svg><span>Stats</span></a>
      <a href="#/new" class="fab" aria-label="Log a flight">
        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></a>
      <a href="#/aircraft" class="${active === 'aircraft' ? 'on' : ''}">
        <svg class="filled" viewBox="0 0 24 24"><path d="M12 3c-.8 0-1.4.7-1.4 1.5V10L3 14.5v2l7.6-2.4V19L8.5 20.6V22l3.5-1 3.5 1v-1.4L13.4 19v-4.9l7.6 2.4v-2L13.4 10V4.5C13.4 3.7 12.8 3 12 3z"/></svg><span>Aircraft</span></a>
      <a href="#/account" class="${active === 'account' ? 'on' : ''}">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg><span>Account</span></a>
    </nav>`;
}

// ---------- login ----------
function renderLogin() {
  app.innerHTML = `
    <main class="screen center login">
      <div class="brand"><img src="/icon.svg" alt="" /><h1>${esc(REG)}</h1><p class="muted">Flight log</p></div>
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

// ---------- install to home screen ----------
let installPrompt = null; // Android/desktop Chrome hands us this; iPhone needs Share > Add to Home Screen
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (['', 'flights', 'aircraft'].includes(location.hash.replace(/^#\/?/, '').split('/')[0]) && state.session) route();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  document.querySelector('.install')?.remove();
});
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// force: show even if dismissed (Aircraft screen)
function installCard(force) {
  if (isInstalled() || (!force && localStorage.getItem('fl.installDismissed'))) return '';
  let how;
  if (installPrompt) how = `<button type="button" class="btn primary" id="installBtn">Install app</button>`;
  else if (isIOS())
    how = `<ol class="install-steps">
        <li>Tap <b>Share</b> <svg class="share" viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg> in Safari's toolbar</li>
        <li>Choose <b>Add to Home Screen</b>, then <b>Add</b></li>
      </ol>`;
  else how = `<p class="muted small">Open your browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>`;
  return `<div class="install">
      <img src="/icon-192.png" alt="" />
      <div class="install-body">
        <b>Put ${esc(REG)} on your home screen</b>
        <span class="muted small">Opens full screen like a normal app.</span>
        ${how}
      </div>
      ${force ? '' : `<button type="button" class="install-x" aria-label="Not now">&times;</button>`}
    </div>`;
}

function bindInstall() {
  document.getElementById('installBtn')?.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    installPrompt = null;
    if (outcome === 'accepted') document.querySelector('.install')?.remove();
  });
  document.querySelector('.install-x')?.addEventListener('click', () => {
    localStorage.setItem('fl.installDismissed', '1');
    document.querySelector('.install')?.remove();
  });
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

// ---------- next service ----------
// Highest reading logged so far (tach_end can be blank on some flights).
const currentReading = (basis) =>
  state.flights.reduce((m, f) => (f[basis + '_end'] != null ? Math.max(m ?? -Infinity, Number(f[basis + '_end'])) : m), null);

function serviceStatus() {
  const a = state.aircraft;
  if (a?.service_due_hours == null) return null;
  const basis = a.service_due_basis === 'hobbs' ? 'hobbs' : 'tach';
  const due = Number(a.service_due_hours);
  const current = currentReading(basis);
  const remaining = current == null ? null : due - current;
  const warn = Number(a.service_warn_hours ?? 10);
  const level = remaining == null ? 'ok' : remaining <= 0 ? 'over' : remaining <= warn ? 'soon' : 'ok';
  return { basis, label: basis === 'tach' ? 'Tacho' : 'Hobbs', due, current, remaining, warn, level,
    booked: a.service_booked_date, note: a.service_note };
}

// Reminder shown on Flights and Aircraft when the service is close or overdue.
function serviceBanner() {
  const st = serviceStatus();
  if (!st || st.level === 'ok') return '';
  const what = esc(st.note || 'Service');
  const head =
    st.level === 'over'
      ? `${what} overdue by ${(-st.remaining).toFixed(1)} hrs`
      : `${what} due in ${st.remaining.toFixed(1)} hrs`;
  const sub = st.booked
    ? `Booked for ${fmtDate(st.booked)}.`
    : `Due at ${fmt1(st.due)} ${st.label.toLowerCase()}. Time to book ${esc(REG)} in.`;
  return `<a class="svc-banner ${st.level}${st.booked && st.level === 'soon' ? ' booked' : ''}" href="#/aircraft-edit">
      <svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>
      <div><b>${head}</b><span>${sub}</span></div>
    </a>`;
}

// Always-visible summary on the Aircraft screen.
function serviceCard() {
  const st = serviceStatus();
  if (!st)
    return `<a class="card svc-card empty-svc" href="#/aircraft-edit"><b>Next service</b>
      <span class="muted small">Not set. Tap to add the hours it's due at.</span></a>`;
  const left =
    st.remaining == null ? '–' : st.remaining <= 0 ? `${(-st.remaining).toFixed(1)} over` : `${st.remaining.toFixed(1)} to go`;
  return `<a class="card svc-card ${st.level}" href="#/aircraft-edit">
      <div class="svc-top"><b>${esc(st.note || 'Next service')}</b><span class="svc-left">${left}</span></div>
      <div class="muted small">Due at ${fmt1(st.due)} ${st.label.toLowerCase()} · now ${fmt1(st.current)} ·
        reminder from ${fmt1(st.warn)} hrs before${st.booked ? ` · booked ${fmtDate(st.booked)}` : ''}</div>
    </a>`;
}

// ---------- aircraft hero ----------
const PLANE_SVG = `<svg viewBox="0 0 24 24"><path d="M12 3c-.8 0-1.4.7-1.4 1.5V10L3 14.5v2l7.6-2.4V19L8.5 20.6V22l3.5-1 3.5 1v-1.4L13.4 19v-4.9l7.6 2.4v-2L13.4 10V4.5C13.4 3.7 12.8 3 12 3z"/></svg>`;

function hero(extra = '') {
  const ac = state.aircraft;
  return `<div class="hero">
      <div class="hero-band">
        <div class="hero-text"><b>${esc(REG)}</b>${ac?.type ? `<span>${esc(ac.type)}</span>` : ''}</div>
        ${PLANE_SVG}
      </div>
      ${extra}
    </div>`;
}

// ---------- flights list ----------
function renderFlights() {
  const list = state.flights;
  const total = list.reduce((s, f) => s + Number(f.hours_flown || 0), 0);
  const thisYear = String(new Date().getFullYear());
  const yearHrs = list
    .filter((f) => f.flight_date.startsWith(thisYear))
    .reduce((s, f) => s + Number(f.hours_flown || 0), 0);
  const last = lastFlight();

  let body = serviceBanner() + installCard(false) + hero(`<div class="hero-stats">
      <div><small>Tacho</small><b>${fmt1(last?.tach_end)}</b></div>
      <div><small>Hobbs</small><b>${fmt1(last?.hobbs_end)}</b></div>
      <div><small>${thisYear}</small><b>${yearHrs.toFixed(1)}</b></div>
    </div>`);
  if (!list.length) {
    body += `<div class="empty"><p>No flights yet.</p><a class="btn primary" href="#/new">Log a flight</a></div>`;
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
              <div class="flight-top"><span class="date">${fmtDate(f.flight_date)}</span></div>
              <div class="desc">${esc(f.description || 'Flight')}</div>
              <div class="people">${esc(f.pilot)}${pax.length ? ` <span class="muted">+ ${esc(pax.join(', '))}</span>` : ''}</div>
            </div>
            <div class="hrs"><b>${fmt1(f.hours_flown)}</b><small>hrs</small></div>
          </a>`;
      })
      .join('');
    body += `<div class="list-head muted small">${list.length} flight${list.length === 1 ? '' : 's'} · ${total.toFixed(1)} hrs logged</div>
      <div class="list">${rows}</div>`;
  }

  shell(
    'flights',
    'Flights',
    body,
    `<button class="icon-btn" id="export" title="Export CSV" aria-label="Export CSV">
       <svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button>`
  );
  document.getElementById('export').onclick = () => exportCsv(list);
  bindInstall();
}

function exportCsv(list) {
  const cols = [
    ['Date', (f) => f.flight_date],
    ['Aircraft', () => REG],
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
  a.download = `${REG}-flight-log-${today()}.csv`;
  a.click();
}

// ---------- flight form ----------
function renderFlightForm(id) {
  const existing = id ? state.flights.find((f) => f.id === id) : null;
  if (id && !existing) return go('flights');
  if (!state.aircraft) return go('flights');
  // Only whoever logged a flight can change it (also enforced by the database).
  const readOnly = !!existing && existing.created_by !== state.session?.user?.id;
  const f = existing || {
    flight_date: today(),
    pilot: myName(),
    oil_added: 0,
  };

  // Pilot suggestions: everyone who has flown. Passenger suggestions: the people this login
  // has flown with most often first, then everyone else's names.
  const me = state.session?.user?.id;
  const pilotNames = [...new Set([myName(), ...state.flights.map((x) => x.pilot)].filter(Boolean))].sort();
  const paxCount = (rows) =>
    rows
      .flatMap((x) => [x.passenger_2, x.passenger_3, x.passenger_4])
      .filter(Boolean)
      .reduce((m, n) => m.set(n, (m.get(n) || 0) + 1), new Map());
  const byFreq = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
  const mine = byFreq(paxCount(state.flights.filter((x) => x.created_by === me)));
  const others = [...new Set([...byFreq(paxCount(state.flights)), ...pilotNames])].filter((n) => !mine.includes(n) && n !== myName());
  const paxNames = [...mine, ...others];
  const v = (k) => esc(f[k] ?? '');

  shell(
    'new',
    readOnly ? 'Flight' : existing ? 'Edit flight' : `Log ${esc(REG)}`,
    `<form id="flight" class="form" novalidate>
      <datalist id="pilotNames">${pilotNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <datalist id="paxNames">${paxNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>

      <div class="group">
        <input type="hidden" name="aircraft_id" value="${state.aircraft.id}" />
        <label>Date<input type="date" name="flight_date" value="${v('flight_date')}" required /></label>
        <label>Description<input name="description" value="${v('description')}" placeholder="e.g. Local circuits, trip to Taupō" /></label>
      </div>

      <h3 class="section">People</h3>
      <div class="group">
        <div class="row">
          <label>Pilot<input name="pilot" list="pilotNames" value="${v('pilot')}" autocapitalize="words" required /></label>
          <label>Passenger 2<input name="passenger_2" list="paxNames" value="${v('passenger_2')}" autocapitalize="words" /></label>
        </div>
        <div class="row">
          <label>Passenger 3<input name="passenger_3" list="paxNames" value="${v('passenger_3')}" autocapitalize="words" /></label>
          <label>Passenger 4<input name="passenger_4" list="paxNames" value="${v('passenger_4')}" autocapitalize="words" /></label>
        </div>
      </div>

      <div class="eis">
        <div class="eis-text"><b>Fill from EIS photo</b><small>Take or choose a photo of the Aircraft Timers page to fill Tacho and Hobbs end</small></div>
        <button type="button" class="btn" data-pick>
          <svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>Choose photo</button>
        <input type="file" accept="image/*" id="eisPhoto" hidden />
      </div>

      <h3 class="section">Tacho</h3>
      <div class="group">
        <div class="row">
          <label>Start<input name="tach_start" inputmode="decimal" value="${v('tach_start')}" /></label>
          <label>End<input name="tach_end" inputmode="decimal" value="${v('tach_end')}" /></label>
        </div>
      </div>

      <h3 class="section">Hobbs</h3>
      <div class="group">
        <div class="row">
          <label>Start<input name="hobbs_start" inputmode="decimal" value="${v('hobbs_start')}" required /></label>
          <label>End<input name="hobbs_end" inputmode="decimal" value="${v('hobbs_end')}" required /></label>
        </div>
        <div class="computed"><span>Hours flown</span><b id="flown">–</b></div>
      </div>

      <h3 class="section">Fuel &amp; oil</h3>
      <div class="group">
        <div class="row">
          <label>Oil added (${OIL_UNIT})<input name="oil_added" inputmode="decimal" value="${v('oil_added')}" /></label>
          <label>Fuel remaining (${FUEL_UNIT})<input name="fuel_remaining" inputmode="decimal" value="${v('fuel_remaining')}" /></label>
        </div>
      </div>

      ${
        readOnly
          ? ''
          : `<button class="btn primary block" type="submit">${existing ? 'Save changes' : 'Save flight'}</button>
      ${existing ? `<button class="btn danger block" type="button" id="del">Delete flight</button>` : ''}`
      }
    </form>`,
    `<a class="text-btn" href="#/flights">${readOnly ? 'Done' : 'Cancel'}</a>`
  );

  const form = document.getElementById('flight');
  if (readOnly) {
    form.querySelector('.eis').hidden = true;
    for (const x of form.elements) x.disabled = true;
    form.insertAdjacentHTML(
      'afterbegin',
      `<div class="card readonly-note">Logged by ${esc(existing.pilot)}. Only the person who logged a flight can change or delete it.</div>`
    );
    form.onsubmit = (e) => e.preventDefault();
  }
  const el = (n) => form.elements[n];

  // Prefill start readings from the aircraft's previous flight.
  function prefill(force) {
    if (existing) return;
    const prev = lastFlight();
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

  form.addEventListener('input', updateFlown);

  // EIS photo -> Hobbs/Tach end. The phone offers camera or photo library itself.
  const input = document.getElementById('eisPhoto');
  const pickBtn = form.querySelector('[data-pick]');
  if (pickBtn) pickBtn.onclick = () => input.click();
  {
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

    // Things that are allowed but usually a typo: ask before saving.
    const doubts = [];
    const prev = lastFlight(existing?.id);
    const gap = (a, b) => a != null && b != null && Math.abs(Number(a) - Number(b)) > 0.05;
    if (rec.flight_date > today()) doubts.push(`The date ${fmtDate(rec.flight_date)} is in the future.`);
    if (!existing && gap(rec.tach_start, prev?.tach_end))
      doubts.push(`Tacho start ${fmt1(rec.tach_start)} doesn't match the last flight's end (${fmt1(prev.tach_end)}).`);
    if (!existing && gap(rec.hobbs_start, prev?.hobbs_end))
      doubts.push(`Hobbs start ${fmt1(rec.hobbs_start)} doesn't match the last flight's end (${fmt1(prev.hobbs_end)}).`);
    if (rec.tach_start != null && rec.tach_end != null && rec.tach_end - rec.tach_start > 8)
      doubts.push(`${(rec.tach_end - rec.tach_start).toFixed(1)} tacho hrs is a lot for one flight. Check Tacho end.`);
    if (rec.hobbs_end - rec.hobbs_start > 8)
      doubts.push(`${(rec.hobbs_end - rec.hobbs_start).toFixed(1)} hrs is a long flight. Check Hobbs end.`);
    if (doubts.length && !confirm(`Please check:\n\n• ${doubts.join('\n• ')}\n\nSave anyway?`)) return;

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
            <label>Tacho end<input name="tach" inputmode="decimal" value="${r.tach != null ? r.tach.toFixed(1) : ''}" /></label>
            <label>Hobbs end<input name="hobbs" inputmode="decimal" value="${r.hobbs != null ? r.hobbs.toFixed(1) : ''}" /></label>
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
  const a = state.aircraft;
  const last = lastFlight();
  const hrs = state.flights.reduce((s, f) => s + Number(f.hours_flown || 0), 0);
  shell(
    'aircraft',
    'Aircraft',
    `${hero(`<div class="hero-stats four">
        <div><small>Tacho</small><b>${fmt1(last?.tach_end)}</b></div>
        <div><small>Hobbs</small><b>${fmt1(last?.hobbs_end)}</b></div>
        <div><small>Logged</small><b>${hrs.toFixed(1)}</b></div>
        <div><small>Fuel</small><b>${last?.fuel_remaining != null ? fmt1(last.fuel_remaining) + ' ' + FUEL_UNIT : '–'}</b></div>
      </div>
      ${last ? `<div class="muted small hero-last">Last flown ${fmtDate(last.flight_date)} by ${esc(last.pilot)}</div>` : ''}`)}
     ${serviceBanner()}
     ${serviceCard()}
     ${a.notes ? `<div class="card notes">${esc(a.notes)}</div>` : ''}
     ${installCard(true)}
     <a class="btn block" href="#/aircraft-edit">Edit details</a>`
  );
  bindInstall();
}

function renderAircraftForm() {
  const a = state.aircraft;
  shell(
    'aircraft',
    esc(REG),
    `<form id="acf" class="form">
      <div class="group">
        <label>Type<input name="type" value="${esc(a.type)}" placeholder="e.g. Cessna 182" /></label>
        <label>Notes<textarea name="notes" rows="3">${esc(a.notes)}</textarea></label>
      </div>

      <h3 class="section">Next service</h3>
      <div class="group">
        <label>Service<input name="service_note" value="${esc(a.service_note)}" placeholder="e.g. 100 hourly, annual" /></label>
        <div class="row">
          <label>Due at (hrs)<input name="service_due_hours" inputmode="decimal" value="${esc(a.service_due_hours)}" placeholder="e.g. 1950.0" /></label>
          <label>Counted on<select name="service_due_basis">
            <option value="tach" ${a.service_due_basis !== 'hobbs' ? 'selected' : ''}>Tacho</option>
            <option value="hobbs" ${a.service_due_basis === 'hobbs' ? 'selected' : ''}>Hobbs</option>
          </select></label>
        </div>
        <div class="row">
          <label>Remind within (hrs)<input name="service_warn_hours" inputmode="decimal" value="${esc(a.service_warn_hours ?? 10)}" /></label>
          <label>Booked for<input type="date" name="service_booked_date" value="${esc(a.service_booked_date)}" /></label>
        </div>
        <div class="computed"><span>Hours to go</span><b id="svcLeft">–</b></div>
      </div>
      <p class="muted small form-hint">After the service, enter the next due hours and clear the booked date.</p>
      <button class="btn primary block" type="submit">Save</button>
    </form>`,
    `<a class="text-btn" href="#/aircraft">Cancel</a>`
  );
  const form = document.getElementById('acf');
  const showLeft = () => {
    const due = num(form.elements.service_due_hours.value);
    const cur = currentReading(form.elements.service_due_basis.value);
    const out = document.getElementById('svcLeft');
    if (due == null || isNaN(due) || cur == null) return (out.textContent = '–'), out.classList.remove('bad');
    out.textContent = (due - cur).toFixed(1) + ' hrs';
    out.classList.toggle('bad', due - cur <= Number(form.elements.service_warn_hours.value || 0));
  };
  form.addEventListener('input', showLeft);
  form.addEventListener('change', showLeft);
  showLeft();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const rec = {
      type: fd.get('type').trim() || null,
      notes: fd.get('notes').trim() || null,
      service_note: fd.get('service_note').trim() || null,
      service_due_hours: num(fd.get('service_due_hours').trim()),
      service_due_basis: fd.get('service_due_basis'),
      service_warn_hours: num(fd.get('service_warn_hours').trim()) ?? 10,
      service_booked_date: fd.get('service_booked_date') || null,
    };
    if ([rec.service_due_hours, rec.service_warn_hours].some((x) => x != null && (isNaN(x) || x < 0)))
      return toast('Check the service hours', 'error');
    const { data, error } = await sb.from('aircraft').update(rec).eq('id', a.id).select().single();
    if (error) return toast(error.message, 'error');
    state.aircraft = data;
    toast('Saved', 'ok');
    go('aircraft');
  };
}

// ---------- statistics ----------
const PERIODS = [
  ['year', 'This year'],
  ['12m', '12 months'],
  ['all', 'All time'],
];
let statsPeriod = localStorage.getItem('fl.statsPeriod') || 'year';

function inPeriod(f, period) {
  if (period === 'all') return true;
  if (period === 'year') return f.flight_date.startsWith(String(new Date().getFullYear()));
  const d = new Date();
  d.setFullYear(d.getFullYear() - 1);
  return f.flight_date > d.toISOString().slice(0, 10);
}

function renderStats() {
  const list = state.flights.filter((f) => inPeriod(f, statsPeriod));
  const hrs = (f) => Number(f.hours_flown || 0);
  const total = list.reduce((s, f) => s + hrs(f), 0);
  const n = list.length;
  const longest = list.reduce((m, f) => (!m || hrs(f) > hrs(m) ? f : m), null);
  const days = new Set(list.map((f) => f.flight_date)).size;
  const tachPairs = list.filter((f) => f.tach_start != null && f.tach_end != null);
  const tachHrs = tachPairs.reduce((s, f) => s + (f.tach_end - f.tach_start), 0);
  const tachHobbs = tachPairs.reduce((s, f) => s + hrs(f), 0);
  const oil = list.reduce((s, f) => s + Number(f.oil_added || 0), 0);
  const paxFlights = list.filter((f) => f.passenger_2 || f.passenger_3 || f.passenger_4).length;

  // Hours per month, last 12 months (always, so the chart keeps its shape).
  const months = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push({ key, label: d.toLocaleDateString(undefined, { month: 'narrow' }),
      name: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), hrs: 0, n: 0 });
  }
  for (const f of state.flights) {
    const m = months.find((x) => f.flight_date.startsWith(x.key));
    if (m) (m.hrs += hrs(f)), m.n++;
  }
  const maxM = Math.max(1, ...months.map((m) => m.hrs));

  // By pilot.
  const pilots = Object.values(
    list.reduce((acc, f) => {
      const p = (acc[f.pilot] ||= { name: f.pilot, hrs: 0, n: 0, oil: 0 });
      p.hrs += hrs(f);
      p.n++;
      return acc;
    }, {})
  ).sort((a, b) => b.hrs - a.hrs);
  const maxP = Math.max(1, ...pilots.map((p) => p.hrs));

  const tile = (label, value, sub = '') =>
    `<div class="tile"><small>${label}</small><b>${value}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
  const avgMins = n ? Math.round((total / n) * 60) : null;

  const body = `
    <div class="chips">${PERIODS.map(([k, l]) => `<button data-p="${k}" class="chip ${statsPeriod === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${
      !n
        ? `<div class="empty"><p>No flights in this period.</p></div>`
        : `
    <div class="tiles">
      ${tile('Hours flown', total.toFixed(1), `${n} flight${n === 1 ? '' : 's'} on ${days} day${days === 1 ? '' : 's'}`)}
      ${tile('Average flight', (total / n).toFixed(1) + ' hrs', `${Math.floor(avgMins / 60)}h ${avgMins % 60}m`)}
      ${tile('Longest flight', fmt1(hrs(longest)) + ' hrs', `${fmtDate(longest.flight_date)} · ${esc(longest.pilot)}`)}
      ${tile('Tacho per Hobbs hr', tachHobbs ? (tachHrs / tachHobbs).toFixed(2) : '–', tachHobbs ? `${tachHrs.toFixed(1)} tacho hrs` : 'needs tacho readings')}
    </div>

    <h3 class="section">Hours per month</h3>
    <div class="card months">
      <div class="months-read" id="monthRead">Tap a bar for its month. Last 12 months: ${months.reduce((s, m) => s + m.hrs, 0).toFixed(1)} hrs</div>
      <div class="months-plot" role="img" aria-label="Hours flown per month, last 12 months">
        ${months
          .map(
            (m, i) => `<button type="button" class="mcol" data-m="${i}" aria-label="${m.name}: ${m.hrs.toFixed(1)} hours">
              <span class="mbar" style="height:${m.hrs ? Math.max(3, (m.hrs / maxM) * 100) : 0}%"></span>
              <span class="mlab">${m.label}</span></button>`
          )
          .join('')}
      </div>
      <table class="sr-only"><tr><th>Month</th><th>Hours</th><th>Flights</th></tr>
        ${months.map((m) => `<tr><td>${m.name}</td><td>${m.hrs.toFixed(1)}</td><td>${m.n}</td></tr>`).join('')}</table>
    </div>

    <h3 class="section">Oil</h3>
    <div class="tiles">
      ${tile('Oil added', `${+oil.toFixed(2)} ${OIL_UNIT}`, `${list.filter((f) => Number(f.oil_added) > 0).length} top-ups`)}
      ${tile(`Hours per ${OIL_UNIT}`, oil > 0 ? (total / oil).toFixed(1) : '–', oil > 0 ? `${((oil / total) * 10).toFixed(2)} ${OIL_UNIT} per 10 hrs` : 'no oil added yet')}
    </div>

    <h3 class="section">By pilot</h3>
    <div class="card pilots">
      ${pilots
        .map(
          (p) => `<div class="pilot">
            <div class="pilot-top"><b>${esc(p.name)}</b><span>${p.hrs.toFixed(1)} hrs</span></div>
            <div class="bar"><i style="width:${(p.hrs / maxP) * 100}%"></i></div>
            <div class="muted small">${p.n} flight${p.n === 1 ? '' : 's'} · avg ${(p.hrs / p.n).toFixed(1)} hrs · ${total ? Math.round((p.hrs / total) * 100) : 0}% of hours</div>
          </div>`
        )
        .join('')}
    </div>
    <p class="muted small form-hint">${paxFlights} of ${n} flights carried passengers.</p>`
    }

`;

  shell('stats', 'Statistics', body);
  app.querySelectorAll('[data-p]').forEach((b) => {
    b.onclick = () => {
      statsPeriod = b.dataset.p;
      localStorage.setItem('fl.statsPeriod', statsPeriod);
      renderStats();
    };
  });
  const read = document.getElementById('monthRead');
  app.querySelectorAll('[data-m]').forEach((b) => {
    const show = () => {
      const m = months[b.dataset.m];
      app.querySelectorAll('.mcol').forEach((x) => x.classList.toggle('on', x === b));
      read.innerHTML = `<b>${m.name}</b> · ${m.hrs.toFixed(1)} hrs · ${m.n} flight${m.n === 1 ? '' : 's'}`;
    };
    b.addEventListener('click', show);
    b.addEventListener('mouseenter', show);
  });
}

// ---------- account ----------
function renderAccount() {
  const email = state.session?.user?.email || '';
  const username = email.endsWith('@' + USER_DOMAIN) ? email.slice(0, -USER_DOMAIN.length - 1) : email;
  shell(
    'account',
    'Account',
    `<div class="card account-head"><small class="muted">Signed in as</small><b>${esc(username)}</b></div>

     <h3 class="section">Your name</h3>
     <form id="namef" class="form" novalidate>
       <div class="group">
         <label>Name<input name="display_name" value="${esc(myName())}" autocapitalize="words" autocomplete="name" /></label>
       </div>
       <p class="muted small form-hint">Filled in as the pilot when you log a flight.</p>
       <button class="btn block" type="submit">Save name</button>
     </form>

     <h3 class="section">Change password</h3>
     <form id="pwf" class="form" novalidate>
       <div class="group">
         <label>Current password<input type="password" name="current" autocomplete="current-password" required /></label>
         <label>New password<input type="password" name="next" autocomplete="new-password" minlength="8" required /></label>
         <label>Confirm new password<input type="password" name="confirm" autocomplete="new-password" required /></label>
       </div>
       <p class="muted small form-hint">At least 8 characters.</p>
       <button class="btn primary block" type="submit">Change password</button>
     </form>

     <button class="btn block" id="logout">Sign out</button>`
  );
  document.getElementById('logout').onclick = () => sb.auth.signOut();
  const nf = document.getElementById('namef');
  nf.onsubmit = async (e) => {
    e.preventDefault();
    const name = nf.elements.display_name.value.trim();
    if (!name) return toast('Enter your name', 'error');
    const { data, error } = await sb.auth.updateUser({ data: { display_name: name } });
    if (error) return toast(error.message, 'error');
    if (data?.user && state.session) state.session.user = data.user;
    toast('Name saved', 'ok');
  };
  const form = document.getElementById('pwf');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const { current, next, confirm: again } = Object.fromEntries(new FormData(form));
    if (!current) return toast('Enter your current password', 'error');
    if (next.length < 8) return toast('New password needs at least 8 characters', 'error');
    if (next !== again) return toast("The new passwords don't match", 'error');
    if (next === current) return toast('Choose a different password', 'error');
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Changing…';
    // Check the current password first, so a borrowed unlocked phone can't change it.
    const check = await sb.auth.signInWithPassword({ email, password: current });
    let error = check.error ? { message: 'Current password is wrong' } : null;
    if (!error) ({ error } = await sb.auth.updateUser({ password: next }));
    btn.disabled = false;
    btn.textContent = 'Change password';
    if (error) return toast(error.message, 'error');
    form.reset();
    toast('Password changed', 'ok');
  };
}

// ---------- boot ----------
let booted = false;
sb.auth.onAuthStateChange((_event, session) => {
  const changed = !!session !== !!state.session;
  state.session = session;
  if (!session) {
    state.loaded = false;
    state.aircraft = null;
    state.flights = [];
  }
  // Defer so we never call Supabase from inside the auth callback.
  if (!booted || changed) setTimeout(route, 0);
  booted = true;
});
