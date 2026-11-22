import { APP_PASSWORD, IS_CONFIGURED } from './config.js';
import {
  durationMinutes, formatHM, parisDateFr, parisTime, parisMonthKey,
  shiftsInMonth, monthTotals, isForgottenOpen, validateShift, buildExportSheets,
} from './logic.js';
import { downloadMonthExcel } from './export.js';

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
  store.set(K_ME, state.me.id);
  show('me');
});

// ---------- Page employé ----------
renderers.me = async () => {
  if (!state.me) return show('who');
  $('#me-name').textContent = `Salut ${state.me.name} 👋`;
  await safely(async () => {
    const [open, month] = await Promise.all([db.getOpenShift(state.me.id), loadMonthShifts(currentMonthKey())]);
    state.openShift = open;
    state.myShifts = month.filter((s) => s.employee_id === state.me.id);
  });
  paintMe();
};

function paintMe() {
  const btn = $('#clock-btn');
  const open = state.openShift;
  btn.textContent = open ? 'Je pars' : "J'arrive";
  btn.classList.toggle('stop', !!open);
  $('#clock-sub').textContent = open ? `Arrivé le ${parisDateFr(open.start_at)} à ${parisTime(open.start_at)}` : '';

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
        const right = d === null ? '<span class="open">en cours</span>' : formatHM(d);
        return `<li><button data-id="${escapeHtml(s.id)}"><span>${parisDateFr(s.start_at).slice(0, 5)} · ${parisTime(s.start_at)} – ${end}</span><span>${right}</span></button></li>`;
      }).join('')
    : '<li class="empty">Aucun service ce mois-ci.</li>';
}

$('#switch-btn').addEventListener('click', () => {
  state.me = null;
  store.del(K_ME);
  show('who');
});

$('#clock-btn').addEventListener('click', async () => {
  const btn = $('#clock-btn');
  if (btn.disabled) return;
  btn.disabled = true;
  await safely(async () => {
    if (state.openShift) {
      await db.clockOut(state.openShift.id, actorName());
      toast('Bonne soirée ! 👋');
    } else {
      await db.clockIn(state.me.id, actorName());
      toast('Bon service ! 🍺');
    }
  });
  await renderers.me();
  btn.disabled = false;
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
  $('#shift-error').hidden = true;
  $('#shift-delete').hidden = !shift;
  $('#shift-dialog').showModal();
}

$('#shift-cancel').addEventListener('click', () => $('#shift-dialog').close());

$('#shift-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const values = { start_at: fromLocalInput($('#shift-start').value), end_at: fromLocalInput($('#shift-end').value) };
  const err = validateShift(values);
  if (err) { $('#shift-error').textContent = err; $('#shift-error').hidden = false; return; }
  const { shift, employeeId, onDone } = dialogCtx;
  try {
    if (shift) await db.updateShift(shift.id, values, actorName());
    else await db.createShift(employeeId, values.start_at, values.end_at, actorName());
  } catch (ex) {
    $('#shift-error').textContent = ex.message;
    $('#shift-error').hidden = false;
    return;
  }
  $('#shift-dialog').close();
  toast('Enregistré ✔');
  onDone();
});

$('#shift-delete').addEventListener('click', async () => {
  const { shift, onDone } = dialogCtx;
  if (!shift || !confirm('Supprimer ce service ?')) return;
  await safely(() => db.deleteShift(shift.id, actorName()));
  $('#shift-dialog').close();
  toast('Service supprimé');
  onDone();
});

// ---------- Récap ----------
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-back]')) show(state.me ? 'me' : 'who');
});

const recap = { monthKey: currentMonthKey(), employees: [], shifts: [] };

renderers.recap = async () => {
  $('#recap-month').value = recap.monthKey;
  $('#recap-body').innerHTML = '<tr><td colspan="3" class="muted">Chargement…</td></tr>';
  await safely(async () => {
    const [emps, shifts] = await Promise.all([db.listEmployees({ includeArchived: true }), loadMonthShifts(recap.monthKey)]);
    recap.employees = emps;
    recap.shifts = shifts;
  });
  const rows = buildExportSheets(recap.employees, recap.shifts, recap.monthKey)[0].rows.slice(1);
  const colorOf = Object.fromEntries(recap.employees.map((e) => [e.name, e.color]));
  $('#recap-body').innerHTML = rows.length
    ? rows.map(([name, count, hm]) =>
        `<tr><td><span class="dot" style="background:${escapeHtml(colorOf[name] || '#999')}"></span>${escapeHtml(name)}</td><td class="num">${count}</td><td class="num">${hm}</td></tr>`
      ).join('')
    : '<tr><td colspan="3" class="muted">Personne pour l\'instant.</td></tr>';
};

$('#recap-month').addEventListener('change', (e) => {
  if (!e.target.value) return;
  recap.monthKey = e.target.value;
  renderers.recap();
});

$('#recap-download').addEventListener('click', () => {
  if (!window.XLSX) { toast("L'outil Excel n'est pas encore chargé, réessaie."); return; }
  downloadMonthExcel(recap.employees, recap.shifts, recap.monthKey);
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
  if (done) toast('Enregistré ✔');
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
  if (!name) return;
  const done = await safely(() => db.addEmployee(name, $('#emp-add-color').value));
  if (done) { $('#emp-add-name').value = ''; toast(`${name} ajouté·e ✔`); renderers.employees(); }
});

// ---------- Historique ----------
const ACTION_LABEL = {
  'arrivée': "a pointé l'arrivée de",
  'départ': 'a pointé le départ de',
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
        return `<li>${escapeHtml(h.actor_name)} ${ACTION_LABEL[h.action] || h.action} ${escapeHtml(who)}${when}<time>${at}</time></li>`;
      }).join('')
    : '<li class="muted">Rien pour l\'instant.</li>';
};

// ---------- Démarrage ----------
async function start() {
  if (store.get(K_PW) !== APP_PASSWORD) return show('password');
  await safely(async () => { state.employees = await db.listEmployees(); });
  const meId = store.get(K_ME);
  state.me = state.employees.find((e) => e.id === meId) || null;
  return show(state.me ? 'me' : 'who');
}

$('#demo-banner').hidden = IS_CONFIGURED;
start();
