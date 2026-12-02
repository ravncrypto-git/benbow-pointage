import { APP_PASSWORD, IS_CONFIGURED } from './config.js';
import {
  durationMinutes, formatHM, parisDateFr, parisTime, parisMonthKey,
  shiftsInMonth, monthTotals, isForgottenOpen, validateShift, buildExportSheets,
  parisDateKey, weekDays, weekSummary, roundToHalfHour, pauseAfterResume,
} from './logic.js';
import { downloadMonthExcel, downloadTimesheet } from './export.js';
import { notifState, enableNotifications, disableNotifications, syncServiceNotification, clearServiceNotification } from './notify.js';

const db = IS_CONFIGURED ? await import('./db.js') : await import('./db-demo.js');

// ---------- Petits utilitaires ----------
const $ = (sel) => document.querySelector(sel);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignoré */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignoré */ } },
};
const K_PW = 'benbow.pw';
const K_ME = 'benbow.me';

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
}

async function safely(fn) {
  try { return await fn(); } catch (e) { toast(e.message || 'Oups, une erreur est survenue.'); return undefined; }
}

export const currentMonthKey = () => parisMonthKey(new Date().toISOString());

/** Plage large (±1 jour) couvrant le mois ; on filtre ensuite précisément à l'heure de Paris. */
export function monthRange(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const day = 86400000;
  return {
    from: new Date(Date.UTC(y, m - 1, 1) - day).toISOString(),
    to: new Date(Date.UTC(y, m, 1) + day).toISOString(),
  };
}

async function loadMonthShifts(monthKey) {
  return shiftsInMonth(await db.listShifts(monthRange(monthKey)), monthKey);
}

/** ISO -> valeur pour <input type="datetime-local"> (heure locale du téléphone). */
function toLocalInput(iso) {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function fromLocalInput(v) {
  return v ? new Date(v).toISOString() : null;
}

// ---------- État ----------
const state = {
  employees: [],
  me: null,          // employé courant
  openShift: null,   // service en cours de l'employé courant
  myShifts: [],      // services du mois de l'employé courant
};
const actorName = () => state.me?.name || "Quelqu'un";

// ---------- Navigation ----------
const renderers = {};
function show(screen) {
  document.querySelectorAll('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== screen; });
  window.scrollTo(0, 0);
  return renderers[screen]?.();
}
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) show(go.dataset.go);
});

// ---------- Mot de passe ----------
$('#pw-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const value = $('#pw-input').value.trim();
  if (value !== APP_PASSWORD) { $('#pw-error').hidden = false; return; }
  store.set(K_PW, value);
  start();
});

// ---------- Qui suis-je ? ----------
renderers.who = async () => {
  await safely(async () => { state.employees = await db.listEmployees(); });
  $('#who-list').innerHTML = state.employees.map((e) =>
    `<button class="who-btn" style="background:${escapeHtml(e.color)}" data-id="${escapeHtml(e.id)}">${escapeHtml(e.name)}</button>`
  ).join('');
};
$('#who-list').addEventListener('click', (e) => {
  const btn = e.target.closest('.who-btn');
  if (!btn) return;
  state.me = state.employees.find((x) => x.id === btn.dataset.id);
  state.openShift = null;
  state.myShifts = [];
  week.offset = 0;
  store.set(K_ME, state.me.id);
  show('me');
});

// ---------- Page employé ----------
let meLoad = 0;          // jeton : ignore les réponses d'un chargement dépassé
let meStatus = 'loading'; // 'loading' | 'ready' | 'error'
renderers.me = async () => {
  if (!state.me) return show('who');
  const token = ++meLoad;
  const me = state.me;
  $('#me-name').textContent = `Salut ${me.name}`;
  meStatus = 'loading';
  paintMe();
  try {
    const [open, month] = await Promise.all([db.getOpenShift(me.id), loadMonthShifts(currentMonthKey())]);
    if (token !== meLoad) return;
    state.openShift = open;
    state.myShifts = month.filter((s) => s.employee_id === me.id);
    meStatus = 'ready';
  } catch (e) {
    if (token !== meLoad) return;
    state.openShift = null;
    state.myShifts = [];
    meStatus = 'error';
    toast(e.message);
  }
  paintMe();
  if (meStatus === 'ready') loadWeek();
};

// ---------- Agenda de la semaine ----------
const week = { offset: 0, req: 0 };
const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const dayNum = (key) => Number(key.slice(8, 10));

async function loadWeek() {
  const token = ++week.req;
  const me = state.me;
  const today = parisDateKey(new Date().toISOString());
  const days = weekDays(addDays(today, week.offset * 7));
  const [first, last] = [days[0], days[6]];
  $('#week-label').textContent = week.offset === 0 ? 'Cette semaine'
    : week.offset === -1 ? 'Semaine dernière'
    : `${dayNum(first)} ${MONTHS[Number(first.slice(5, 7)) - 1]} – ${dayNum(last)} ${MONTHS[Number(last.slice(5, 7)) - 1]}`;
  $('#week-next').disabled = week.offset >= 0;
  let shifts;
  try {
    shifts = await db.listShifts({ from: `${addDays(first, -1)}T00:00:00Z`, to: `${addDays(last, 2)}T00:00:00Z` });
  } catch (e) {
    if (token === week.req) toast(e.message);
    return;
  }
  if (token !== week.req || me !== state.me) return;
  const w = weekSummary(shifts.filter((s) => s.employee_id === me.id), days);
  $('#w-hours').textContent = formatHM(w.totalMinutes);
  $('#w-count').textContent = w.count;
  const max = Math.max(8 * 60, ...w.days.map((d) => d.minutes));
  $('#week-days').innerHTML = w.days.map((d, i) => `
    <div class="day${d.key === today ? ' today' : ''}">
      <span class="day-letter">${DAY_LETTERS[i]}</span>
      <span class="day-num">${dayNum(d.key)}</span>
      <div class="bar"><div style="height:${Math.round((d.minutes / max) * 100)}%"></div></div>
      <span class="day-hours">${d.open ? '<span class="open">en cours</span>' : d.minutes ? formatHM(d.minutes) : '–'}</span>
    </div>`).join('');
}

$('#week-prev').addEventListener('click', () => { week.offset -= 1; loadWeek(); });
$('#week-next').addEventListener('click', () => { if (week.offset < 0) { week.offset += 1; loadWeek(); } });

function paintMe() {
  const btn = $('#clock-btn');
  const open = state.openShift;
  const ready = meStatus === 'ready';
  paintNotif();
  if (ready) syncServiceNotification(open, state.me.name);
  btn.disabled = meStatus === 'loading';
  btn.textContent = meStatus === 'loading' ? '…' : meStatus === 'error' ? 'Réessayer' : open ? 'Je pars' : "J'arrive";
  btn.classList.toggle('stop', ready && !!open);
  $('#add-shift').disabled = !ready;
  const pauseBtn = $('#pause-btn');
  const paused = !!open?.pause_started_at;
  pauseBtn.hidden = !(ready && open);
  pauseBtn.disabled = pauseBusy;
  pauseBtn.textContent = paused ? 'Reprendre' : 'Pause';
  pauseBtn.classList.toggle('paused', paused);
  let sub = '';
  if (open && paused) sub = `En pause depuis ${parisTime(open.pause_started_at)}`;
  else if (open) sub = `Arrivé le ${parisDateFr(open.start_at)} à ${parisTime(open.start_at)}${open.pause_minutes ? ` · pause ${pauseLabel(open.pause_minutes)}` : ''}`;
  $('#clock-sub').textContent = sub;

  const forgotten = open && isForgottenOpen(open);
  $('#forgot-banner').hidden = !forgotten;
  if (forgotten) {
    $('#forgot-text').textContent = `Tu as oublié de partir ? (arrivé le ${parisDateFr(open.start_at)} à ${parisTime(open.start_at)})`;
  }

  const totals = monthTotals(state.myShifts, currentMonthKey());
  $('#me-total').textContent = formatHM(totals.get(state.me.id)?.minutes || 0);

  const list = [...state.myShifts].reverse();
  $('#me-shifts').innerHTML = list.length
    ? list.map((s) => {
        const d = durationMinutes(s);
        const end = s.end_at ? parisTime(s.end_at) : '…';
        const right = (d === null ? '<span class="open">en cours</span>' : formatHM(d)) + (s.pause_minutes ? ` <span class="muted">(pause ${pauseLabel(s.pause_minutes)})</span>` : '');
        return `<li><button data-id="${escapeHtml(s.id)}"><span>${parisDateFr(s.start_at).slice(0, 5)} · ${parisTime(s.start_at)} – ${end}</span><span>${right}</span></button></li>`;
      }).join('')
    : '<li class="empty">Aucun service ce mois-ci.</li>';
}

function pauseLabel(min) {
  if (!min) return 'aucune';
  return min < 60 ? `${min} min` : formatHM(min);
}

// Bouton Pause / Reprendre : la durée est calculée toute seule et ajoutée au service.
let pauseBusy = false;
$('#pause-btn').addEventListener('click', async () => {
  const open = state.openShift;
  if (pauseBusy || !open || meStatus !== 'ready') return;
  pauseBusy = true;
  paintMe();
  await safely(async () => {
    if (open.pause_started_at) {
      const total = pauseAfterResume(open);
      await db.endPause(open.id, total, actorName());
      toast(`Bon retour ! Pause du service : ${pauseLabel(total)}.`);
    } else {
      await db.startPause(open.id, actorName());
      toast('Bonne pause !');
    }
  });
  pauseBusy = false;
  await renderers.me();
});

// ---------- Notifications ----------
const NOTIF_UI = {
  off: ['Une notification pendant ton service ?', 'Activer les notifications'],
  on: ['Notifications activées', 'Désactiver'],
  denied: ['Notifications bloquées : autorise-les dans les réglages du navigateur pour ce site.', null],
  'ios-install': ["Sur iPhone : Partager, puis « Sur l'écran d'accueil », et ouvre Benbow depuis l'icône pour avoir les notifications.", null],
  unsupported: [null, null],
};
function paintNotif() {
  const st = notifState();
  const [text, btn] = NOTIF_UI[st];
  $('#notif-box').hidden = !text;
  $('#notif-text').textContent = text || '';
  $('#notif-btn').hidden = !btn;
  $('#notif-btn').textContent = btn || '';
  $('#notif-btn').dataset.state = st;
}
$('#notif-btn').addEventListener('click', async () => {
  if ($('#notif-btn').dataset.state === 'on') {
    await disableNotifications();
    toast('Notifications désactivées.');
  } else {
    const st = await enableNotifications();
    if (st === 'on') {
      toast(state.openShift ? 'Notifications activées.' : 'Notifications activées : elle apparaîtra à ton arrivée.');
      await syncServiceNotification(state.openShift, state.me?.name || '');
    } else if (st === 'denied') toast('Notifications refusées.');
  }
  paintNotif();
});

$('#switch-btn').addEventListener('click', () => {
  clearServiceNotification();
  state.me = null;
  store.del(K_ME);
  show('who');
});

$('#clock-btn').addEventListener('click', async () => {
  const btn = $('#clock-btn');
  if (btn.disabled) return;
  if (meStatus === 'error') return renderers.me();
  if (meStatus !== 'ready') return;
  if (state.openShift && isForgottenOpen(state.openShift)) {
    // Service oublié depuis longtemps : on demande la vraie heure de départ plutôt que « maintenant ».
    openShiftDialog({ shift: state.openShift, employeeId: state.me.id });
    $('#shift-error').textContent = "Indique l'heure à laquelle tu es vraiment parti.";
    $('#shift-error').hidden = false;
    return;
  }
  const roundedNow = roundToHalfHour(new Date()).toISOString();
  if (state.openShift && new Date(roundedNow) <= new Date(state.openShift.start_at)) {
    // Heures arrondies à la demi-heure : le départ tomberait avant (ou pile sur) l'arrivée.
    openShiftDialog({ shift: state.openShift, employeeId: state.me.id });
    $('#shift-error').textContent = 'Tu viens de pointer ton arrivée : corrige les heures ou supprime ce service.';
    $('#shift-error').hidden = false;
    return;
  }
  const open = state.openShift;
  const pause = open ? pauseAfterResume(open) : 0; // une pause en cours se termine au départ
  if (open && validateShift({ start_at: open.start_at, end_at: roundedNow, pause_minutes: pause })) {
    openShiftDialog({ shift: open, employeeId: state.me.id });
    $('#shift-end').value = toLocalInput(roundedNow);
    $('#shift-pause').value = String(pause);
    showShiftError('La pause doit être plus courte que le service : corrige-la.');
    return;
  }
  btn.disabled = true;
  await safely(async () => {
    if (open) {
      await db.clockOut(open.id, actorName(), roundedNow, pause);
      toast(`Départ noté à ${parisTime(roundedNow)}${pause ? `, pause ${pauseLabel(pause)}` : ''}. Bonne soirée !`);
    } else {
      await db.clockIn(state.me.id, actorName(), roundedNow);
      toast(`Arrivée notée à ${parisTime(roundedNow)}. Bon service !`);
    }
  });
  await renderers.me();
});

$('#me-shifts').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-id]');
  if (!b) return;
  const shift = state.myShifts.find((s) => s.id === b.dataset.id);
  if (shift) openShiftDialog({ shift, employeeId: state.me.id });
});
$('#add-shift').addEventListener('click', () => openShiftDialog({ employeeId: state.me.id }));
$('#forgot-fix').addEventListener('click', () => openShiftDialog({ shift: state.openShift, employeeId: state.me.id }));

// ---------- Formulaire d'un service ----------
let dialogCtx = null;
function openShiftDialog({ shift = null, employeeId, onDone = () => renderers.me() }) {
  dialogCtx = { shift, employeeId, onDone };
  $('#shift-title').textContent = shift ? 'Modifier le service' : 'Ajouter un service';
  const now = new Date();
  now.setMinutes(Math.floor(now.getMinutes() / 5) * 5, 0, 0);
  $('#shift-start').value = toLocalInput(shift ? shift.start_at : now.toISOString());
  $('#shift-end').value = shift?.end_at ? toLocalInput(shift.end_at) : '';
  $('#shift-pause').value = shift?.pause_minutes ? String(shift.pause_minutes) : '';
  $('#shift-error').hidden = true;
  $('#shift-delete').hidden = !shift;
  $('#shift-dialog').showModal();
}

$('#shift-cancel').addEventListener('click', () => $('#shift-dialog').close());

function showShiftError(msg) {
  $('#shift-error').textContent = msg;
  $('#shift-error').hidden = false;
}

let dialogBusy = false;
/** Empêche le double appui : un seul envoi à la fois depuis le formulaire. */
async function dialogAction(fn) {
  if (dialogBusy) return;
  dialogBusy = true;
  const buttons = document.querySelectorAll('#shift-form button');
  buttons.forEach((b) => { b.disabled = true; });
  try { await fn(); } finally {
    dialogBusy = false;
    buttons.forEach((b) => { b.disabled = false; });
  }
}

$('#shift-form').addEventListener('submit', (e) => {
  e.preventDefault();
  dialogAction(async () => {
    const pauseText = $('#shift-pause').value.trim();
    const values = {
      start_at: fromLocalInput($('#shift-start').value),
      end_at: fromLocalInput($('#shift-end').value),
      pause_minutes: pauseText === '' ? 0 : Math.round(Number(pauseText)),
    };
    const err = validateShift(values);
    if (err) return showShiftError(err);
    const { shift, employeeId, onDone } = dialogCtx;
    try {
      if (shift) await db.updateShift(shift.id, values, actorName());
      else await db.createShift(employeeId, values.start_at, values.end_at, actorName(), values.pause_minutes);
    } catch (ex) {
      return showShiftError(ex.message);
    }
    $('#shift-dialog').close();
    toast('Enregistré');
    onDone();
  });
});

$('#shift-delete').addEventListener('click', () => {
  const { shift, onDone } = dialogCtx;
  if (!shift || !confirm('Supprimer ce service ?')) return;
  dialogAction(async () => {
    try {
      await db.deleteShift(shift.id, actorName());
    } catch (ex) {
      return showShiftError(ex.message);
    }
    $('#shift-dialog').close();
    toast('Service supprimé');
    onDone();
  });
});

// ---------- Récap ----------
/** Services des semaines entières qui touchent le mois (nécessaire pour l'onglet « Par semaine »). */
async function loadExportShifts(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const first = weekDays(`${monthKey}-01`)[0];
  const lastSunday = weekDays(lastDay)[6];
  return db.listShifts({ from: `${addDays(first, -1)}T00:00:00Z`, to: `${addDays(lastSunday, 2)}T00:00:00Z` });
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-back]')) return;
  history.replaceState(null, '', location.pathname);
  show(state.me ? 'me' : 'who');
});

// loadedKey = mois réellement chargé (null pendant un chargement ou après une erreur).
const recap = { monthKey: currentMonthKey(), loadedKey: null, employees: [], shifts: [], req: 0 };

renderers.recap = async () => {
  const token = ++recap.req;
  const monthKey = recap.monthKey;
  recap.loadedKey = null;
  $('#recap-download').disabled = true;
  $('#recap-month').value = monthKey;
  $('#recap-body').innerHTML = '<tr><td colspan="4" class="muted">Chargement…</td></tr>';
  try {
    const [emps, shifts] = await Promise.all([db.listEmployees({ includeArchived: true }), loadExportShifts(monthKey)]);
    if (token !== recap.req) return;
    recap.employees = emps;
    recap.shifts = shifts;
    recap.loadedKey = monthKey;
  } catch (e) {
    if (token !== recap.req) return;
    toast(e.message);
    $('#recap-body').innerHTML = '<tr><td colspan="4" class="muted">Impossible de charger ce mois. Réessaie.</td></tr>';
    return;
  }
  $('#recap-download').disabled = false;
  const rows = buildExportSheets(recap.employees, recap.shifts, monthKey)[0].rows.slice(1);
  const empOf = Object.fromEntries(recap.employees.map((e) => [e.name, e]));
  $('#recap-body').innerHTML = rows.length
    ? rows.map(([name, count, , hm], i) => i === rows.length - 1
        ? `<tr class="total"><td>Total</td><td class="num">${count}</td><td class="num">${hm}</td><td></td></tr>`
        : `<tr><td><span class="dot" style="background:${escapeHtml(empOf[name]?.color || '#999')}"></span>${escapeHtml(name)}</td><td class="num">${count}</td><td class="num">${hm}</td><td class="num"><button class="link sheet-btn" data-emp="${escapeHtml(empOf[name]?.id || '')}">Fiche</button></td></tr>`
      ).join('')
    : '<tr><td colspan="4" class="muted">Personne pour l\'instant.</td></tr>';
};

$('#recap-body').addEventListener('click', (e) => {
  const btn = e.target.closest('.sheet-btn');
  if (!btn || !recap.loadedKey) return;
  if (!window.XLSX) { toast("L'outil Excel n'est pas encore chargé, réessaie."); return; }
  const emp = recap.employees.find((x) => x.id === btn.dataset.emp);
  if (emp) downloadTimesheet(emp, recap.shifts, recap.loadedKey);
});

$('#recap-month').addEventListener('change', (e) => {
  if (!e.target.value) return;
  recap.monthKey = e.target.value;
  renderers.recap();
});

$('#recap-download').addEventListener('click', () => {
  if (!recap.loadedKey) return;
  if (!window.XLSX) { toast("L'outil Excel n'est pas encore chargé, réessaie."); return; }
  downloadMonthExcel(recap.employees, recap.shifts, recap.loadedKey);
});

// ---------- Gérer les employés ----------
let allEmployees = [];
renderers.employees = async () => {
  await safely(async () => { allEmployees = await db.listEmployees({ includeArchived: true }); });
  $('#emp-list').innerHTML = allEmployees.map((e) => `
    <div class="emp-row${e.archived ? ' archived' : ''}" data-id="${escapeHtml(e.id)}">
      <input type="color" value="${escapeHtml(e.color)}" data-field="color" aria-label="Couleur">
      <input type="text" value="${escapeHtml(e.name)}" data-field="name" aria-label="Prénom">
      <button class="chip" data-archive>${e.archived ? 'Réactiver' : 'Retirer'}</button>
    </div>`).join('');
};

$('#emp-list').addEventListener('change', async (e) => {
  const field = e.target.dataset.field;
  const id = e.target.closest('.emp-row')?.dataset.id;
  if (!field || !id) return;
  const value = e.target.value.trim();
  if (field === 'name' && !value) { toast('Le prénom ne peut pas être vide.'); return renderers.employees(); }
  const done = await safely(() => db.updateEmployee(id, { [field]: value }));
  if (done) toast('Enregistré');
});

$('#emp-list').addEventListener('click', async (e) => {
  if (!e.target.closest('[data-archive]')) return;
  const id = e.target.closest('.emp-row').dataset.id;
  const emp = allEmployees.find((x) => x.id === id);
  await safely(() => db.updateEmployee(id, { archived: !emp.archived }));
  if (state.me?.id === id && !emp.archived) { state.me = null; store.del(K_ME); }
  renderers.employees();
});

$('#emp-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#emp-add-name').value.trim();
  const submit = $('#emp-add button[type=submit]');
  if (!name || submit.disabled) return;
  submit.disabled = true;
  const done = await safely(() => db.addEmployee(name, $('#emp-add-color').value));
  submit.disabled = false;
  if (done) { $('#emp-add-name').value = ''; toast(`${name} ajouté·e`); renderers.employees(); }
});

// ---------- Historique ----------
const ACTION_LABEL = {
  'arrivée': "a pointé l'arrivée de",
  'départ': 'a pointé le départ de',
  'pause': 'a démarré une pause pour',
  'reprise': 'a terminé la pause de',
  'ajout': 'a ajouté un service pour',
  'modification': 'a modifié un service de',
  'suppression': 'a supprimé un service de',
};

renderers.history = async () => {
  let items = [];
  await safely(async () => {
    const [hist, emps] = await Promise.all([db.listHistory(100), db.listEmployees({ includeArchived: true })]);
    items = hist;
    allEmployees = emps;
  });
  const nameOf = Object.fromEntries(allEmployees.map((e) => [e.id, e.name]));
  $('#history-list').innerHTML = items.length
    ? items.map((h) => {
        const ref = h.details?.after || h.details?.before;
        const who = nameOf[h.details?.employee_id] || '?';
        const when = ref ? ` (service du ${parisDateFr(ref.start_at).slice(0, 5)})` : '';
        const at = `${parisDateFr(h.created_at)} à ${parisTime(h.created_at)}`;
        if (h.action === 'vidage') return `<li>${escapeHtml(h.actor_name)} a vidé l'historique<time>${at}</time></li>`;
        return `<li>${escapeHtml(h.actor_name)} ${escapeHtml(ACTION_LABEL[h.action] || h.action)} ${escapeHtml(who)}${when}<time>${at}</time></li>`;
      }).join('')
    : '<li class="muted">Rien pour l\'instant.</li>';
};

$('#history-clear').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  if (btn.disabled || !confirm("Vider tout l'historique ? Les heures pointées ne sont pas touchées.")) return;
  btn.disabled = true;
  const done = await safely(async () => { await db.clearHistory(actorName()); return true; });
  btn.disabled = false;
  if (done) { toast('Historique vidé'); renderers.history(); }
});

// ---------- Démarrage ----------
async function start() {
  if (store.get(K_PW) !== APP_PASSWORD) return show('password');
  await safely(async () => { state.employees = await db.listEmployees(); });
  const meId = store.get(K_ME);
  state.me = state.employees.find((e) => e.id === meId) || null;
  if (location.hash === '#recap') return show('recap');
  return show(state.me ? 'me' : 'who');
}

window.addEventListener('hashchange', () => { if (location.hash === '#recap') start(); });

$('#demo-banner').hidden = IS_CONFIGURED;
start();
