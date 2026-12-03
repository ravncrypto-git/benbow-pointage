// Page Didier : verrou par code, onglets Journée / Mois / Employés / Historique.
import { parisDateFr, parisTime } from './logic.js';
import { initDay } from './boss-day.js';
import { initMonth } from './boss-month.js';

const K_BOSS = 'benbow.boss';   // code validé, mémorisé pour l'onglet en cours seulement
const K_TAB = 'benbow.boss.tab';
const BOSS = 'Didier';

const session = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* ignoré */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch { /* ignoré */ } },
};

const ACTION_LABEL = {
  'arrivée': "a pointé l'arrivée de",
  'départ': 'a pointé le départ de',
  'pause': 'a démarré une pause pour',
  'reprise': 'a terminé la pause de',
  'ajout': 'a ajouté un service pour',
  'modification': 'a modifié un service de',
  'suppression': 'a supprimé un service de',
  'code': 'a réinitialisé le code de',
};

/** Branche la page Didier sur l'application. `panels` permet aux onglets Journée et Mois de s'enregistrer. */
export function initBoss(ctx) {
  const { db, $, toast, safely, escapeHtml, show, renderers, state, store, K_ME } = ctx;
  const panels = {};
  const bossPin = () => session.get(K_BOSS);

  // ---- Verrou ----
  renderers['boss-lock'] = () => {
    if (bossPin()) return show('boss');
    $('#boss-lock-pin').value = '';
    $('#boss-lock-error').hidden = true;
    setTimeout(() => $('#boss-lock-pin').focus(), 50);
    return undefined;
  };

  let lockBusy = false;
  $('#boss-lock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (lockBusy) return;
    lockBusy = true;
    const pin = $('#boss-lock-pin').value;
    const btn = $('#boss-lock-form button[type=submit]');
    btn.disabled = true;
    try {
      await db.checkBossPin(pin);
      session.set(K_BOSS, pin);
      show('boss');
    } catch (ex) {
      $('#boss-lock-error').textContent = ex.message;
      $('#boss-lock-error').hidden = false;
    } finally {
      lockBusy = false;
      btn.disabled = false;
    }
  });

  $('#boss-lock-btn').addEventListener('click', () => {
    session.del(K_BOSS);
    show('who');
  });

  // ---- Onglets ----
  const currentTab = () => session.get(K_TAB) || 'day';
  function paintTabs() {
    const tab = currentTab();
    document.querySelectorAll('#boss-tabs [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
    return panels[tab]?.();
  }
  $('#boss-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    session.set(K_TAB, b.dataset.tab);
    paintTabs();
  });

  renderers.boss = () => {
    if (!bossPin()) return show('boss-lock');
    return paintTabs();
  };

  // ---- Employés ----
  let allEmployees = [];
  let showArchived = false;
  panels.employees = async () => {
    await safely(async () => { allEmployees = await db.listEmployees({ includeArchived: true }); });
    // Les employés supprimés qui avaient des heures restent en base (archivés) : cachés sauf demande.
    const shown = allEmployees.filter((e) => !e.archived || showArchived);
    const archivedCount = allEmployees.filter((e) => e.archived).length;
    const withPin = await Promise.all(shown.map((e) => db.pinStatus(e.id).catch(() => null)));
    $('#emp-archived-toggle').hidden = archivedCount === 0;
    $('#emp-archived-toggle').textContent = showArchived ? 'Cacher les anciens employés' : `Anciens employés (${archivedCount})`;
    $('#emp-list').innerHTML = shown.map((e, i) => `
      <div class="emp-block${e.archived ? ' archived' : ''}" data-id="${escapeHtml(e.id)}">
        <div class="emp-row">
          <input type="color" value="${escapeHtml(e.color)}" data-field="color" aria-label="Couleur">
          <input type="text" value="${escapeHtml(e.name)}" data-field="name" aria-label="Prénom">
          ${e.archived ? '<button class="chip" data-restore>Réactiver</button>' : '<button class="chip danger" data-remove>Supprimer</button>'}
        </div>
        <div class="emp-pin muted small">
          ${withPin[i] === null ? 'Code : ?' : withPin[i] ? 'Code de signature ✔' : 'Pas encore de code de signature'}
          ${withPin[i] ? '<button class="link" data-reset-pin>Réinitialiser le code</button>' : ''}
        </div>
      </div>`).join('');
  };

  $('#emp-list').addEventListener('change', async (e) => {
    const field = e.target.dataset.field;
    const id = e.target.closest('.emp-block')?.dataset.id;
    if (!field || !id) return;
    const value = e.target.value.trim();
    if (field === 'name' && !value) { toast('Le prénom ne peut pas être vide.'); return panels.employees(); }
    const done = await safely(() => db.updateEmployee(id, { [field]: value }));
    if (done) toast('Enregistré');
    return undefined;
  });

  $('#emp-list').addEventListener('click', async (e) => {
    const id = e.target.closest('.emp-block')?.dataset.id;
    if (!id) return;
    const emp = allEmployees.find((x) => x.id === id);
    if (e.target.closest('[data-remove]')) {
      if (!confirm(`Supprimer ${emp.name} ? S'il a déjà des heures, elles restent dans les Excel des mois où il a travaillé.`)) return;
      const result = await safely(() => db.removeEmployee(id, BOSS));
      if (!result) return;
      if (state.me?.id === id) { state.me = null; store.del(K_ME); }
      toast(result === 'deleted' ? `${emp.name} supprimé·e` : `${emp.name} supprimé·e (ses heures sont gardées pour les Excel)`);
      panels.employees();
    } else if (e.target.closest('[data-restore]')) {
      const done = await safely(() => db.updateEmployee(id, { archived: false }));
      if (done) toast(`${emp.name} est de retour`);
      panels.employees();
    } else if (e.target.closest('[data-reset-pin]')) {
      if (!confirm(`Réinitialiser le code de ${emp.name} ? Il choisira un nouveau code à sa prochaine signature.`)) return;
      const done = await safely(async () => { await db.resetEmployeePin(bossPin(), id); return true; });
      if (done) { toast(`Code de ${emp.name} réinitialisé`); panels.employees(); }
    }
  });

  $('#emp-archived-toggle').addEventListener('click', () => {
    showArchived = !showArchived;
    panels.employees();
  });

  $('#emp-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#emp-add-name').value.trim();
    const submit = $('#emp-add button[type=submit]');
    if (!name || submit.disabled) return;
    submit.disabled = true;
    const done = await safely(() => db.addEmployee(name, $('#emp-add-color').value));
    submit.disabled = false;
    if (done) { $('#emp-add-name').value = ''; toast(`${name} ajouté·e`); panels.employees(); }
  });

  $('#boss-pin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#boss-pin-error');
    const [oldPin, newPin, confirmPin] = ['#boss-pin-old', '#boss-pin-new', '#boss-pin-confirm'].map((s) => $(s).value);
    err.hidden = true;
    if (newPin !== confirmPin) { err.textContent = 'Les deux nouveaux codes ne sont pas identiques.'; err.hidden = false; return; }
    try {
      await db.setBossPin(oldPin, newPin);
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false; return;
    }
    session.set(K_BOSS, newPin);
    e.target.reset();
    toast('Code Didier changé');
  });

  // ---- Historique ----
  panels.history = async () => {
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
          const at = `<time>${parisDateFr(h.created_at)} à ${parisTime(h.created_at)}</time>`;
          const actor = escapeHtml(h.actor_name);
          if (h.action === 'vidage') return `<li>${actor} a vidé l'historique${at}</li>`;
          if (h.action === 'signature') return `<li>${actor} a signé ses heures de ${escapeHtml(monthLabel(h.details?.month))}${at}</li>`;
          if (h.action === 'employé') return `<li>${actor} a supprimé ${escapeHtml(h.details?.name || '?')}${h.details?.deleted ? '' : ' (heures gardées)'}${at}</li>`;
          if (h.action === 'annulation') return `<li>${actor} a annulé la demande de signature${h.details?.month ? ` de ${escapeHtml(monthLabel(h.details.month))}` : ''}${at}</li>`;
          if (h.action === 'demande') return `<li>${actor} a demandé les signatures de ${escapeHtml(monthLabel(h.details?.month))}${at}</li>`;
          return `<li>${actor} ${escapeHtml(ACTION_LABEL[h.action] || h.action)} ${escapeHtml(who)}${when}${at}</li>`;
        }).join('')
      : '<li class="muted">Rien pour l\'instant.</li>';
  };

  $('#history-clear').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (btn.disabled || !confirm("Vider tout l'historique ? Les heures pointées ne sont pas touchées.")) return;
    btn.disabled = true;
    const done = await safely(async () => { await db.clearHistory(BOSS); return true; });
    btn.disabled = false;
    if (done) { toast('Historique vidé'); panels.history(); }
  });

  initDay({ ...ctx, panels, BOSS });
  initMonth({ ...ctx, panels, BOSS, bossPin });
  return { panels, bossPin, BOSS };
}

const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export function monthLabel(monthKey) {
  if (!/^\d{4}-\d{2}$/.test(monthKey || '')) return '?';
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}
