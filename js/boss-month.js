// Onglet Mois de la page Didier : heures, état des signatures, demande de signature, fiches Excel.
import {
  timesheetSnapshot, snapshotHash, signatureState, defaultSignMessage, defaultSignMonth, whatsappLink,
  formatHM, parisDateFr, parisTime,
} from './logic.js';
import { downloadMonthExcel, downloadTimesheet, openSignedSheet } from './export.js';

export function initMonth({ db, $, toast, safely, escapeHtml, loadExportShifts, panels, BOSS, bossPin }) {
  const month = { key: defaultSignMonth(), loadedKey: null, req: 0, employees: [], shifts: [], rows: [] };
  const xlsxReady = () => {
    if (window.XLSX) return true;
    toast("L'outil Excel n'est pas encore chargé, réessaie.");
    return false;
  };

  /** Bandeau « Demande en cours » avec le bouton Annuler. */
  async function paintCurrentRequest() {
    const r = await db.latestSignatureRequest().catch(() => null);
    $('#request-current').hidden = !r;
    if (r) {
      $('#request-current-text').textContent = `Demande en cours : heures de ${monthName(r.month)}, envoyée le ${parisDateFr(r.created_at)} à ${parisTime(r.created_at).replace(':', 'h')}.`;
    }
  }

  $('#request-cancel-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (btn.disabled || !confirm('Annuler la demande de signature ? Le message disparaîtra chez tout le monde. Les signatures déjà faites sont gardées.')) return;
    btn.disabled = true;
    const done = await safely(async () => { await db.cancelSignatureRequests(bossPin()); return true; });
    btn.disabled = false;
    if (done) toast('Demande annulée');
    paintCurrentRequest();
  });

  panels.month = async () => {
    paintCurrentRequest();
    const token = ++month.req;
    const key = month.key;
    month.loadedKey = null;
    $('#month-pick').value = key;
    $('#month-body').innerHTML = '<tr><td colspan="3" class="muted">Chargement…</td></tr>';
    let sigs = [];
    try {
      const [emps, shifts, signatures] = await Promise.all([
        db.listEmployees({ includeArchived: true }), loadExportShifts(key), db.listSignatures({ month: key }),
      ]);
      if (token !== month.req) return;
      month.employees = emps;
      month.shifts = shifts;
      sigs = signatures;
    } catch (e) {
      if (token !== month.req) return;
      toast(e.message);
      $('#month-body').innerHTML = '<tr><td colspan="3" class="muted">Impossible de charger ce mois. Réessaie.</td></tr>';
      return;
    }
    const rows = [];
    for (const emp of month.employees) {
      const snap = timesheetSnapshot(emp, month.shifts, key);
      const worked = snap.total_min > 0 || snap.open;
      const latest = sigs.find((s) => s.employee_id === emp.id) || null; // triées de la plus récente à la plus ancienne
      if (emp.archived && !worked && !latest) continue;
      rows.push({ emp, snap, latest, state: signatureState(latest, await snapshotHash(snap)) });
    }
    if (token !== month.req) return;
    month.rows = rows;
    month.loadedKey = key;
    const stateText = (r) => {
      if (r.state === 'signed') return `<span class="sig-ok">✔ Signé le ${parisDateFr(r.latest.signed_at).slice(0, 5)} à ${parisTime(r.latest.signed_at).replace(':', 'h')}</span>`;
      if (r.state === 'stale') return '<span class="sig-stale">⚠ Modifié après signature</span>';
      return '<span class="muted">En attente</span>';
    };
    $('#month-body').innerHTML = rows.length
      ? rows.map((r) => `
        <tr data-emp="${escapeHtml(r.emp.id)}">
          <td><span class="dot" style="background:${escapeHtml(r.emp.color)}"></span>${escapeHtml(r.emp.name)}</td>
          <td class="num">${formatHM(r.snap.total_min)}${r.snap.open ? '<br><span class="muted small">+ en cours</span>' : ''}</td>
          <td>${stateText(r)}<div class="sig-actions">
            <button class="link" data-sheet>Fiche</button>
            ${r.latest ? '<button class="link" data-signed>Voir signée</button>' : ''}
          </div></td>
        </tr>`).join('')
      : '<tr><td colspan="3" class="muted">Personne pour l\'instant.</td></tr>';
  };

  $('#month-pick').addEventListener('change', (e) => {
    if (!e.target.value) return;
    month.key = e.target.value;
    panels.month();
  });

  $('#month-body').addEventListener('click', (e) => {
    const id = e.target.closest('tr[data-emp]')?.dataset.emp;
    const r = month.rows.find((x) => x.emp.id === id);
    if (!r || !month.loadedKey) return;
    if (e.target.closest('[data-sheet]')) {
      if (xlsxReady()) downloadTimesheet(r.emp, month.shifts, month.loadedKey, r.state === 'signed' ? r.latest : null);
    } else if (e.target.closest('[data-signed]')) {
      if (!openSignedSheet(r.latest, r.latest.snapshot?.name || r.emp.name)) toast('Autorise les fenêtres pour ce site, puis réessaie.');
    }
  });

  $('#month-download').addEventListener('click', () => {
    if (month.loadedKey && xlsxReady()) downloadMonthExcel(month.employees, month.shifts, month.loadedKey);
  });

  // ---- Demande de signature ----
  const dlg = $('#request-dialog');
  function setDone(done) {
    $('#request-actions').hidden = done;
    $('#request-done').hidden = !done;
    $('#request-month').disabled = done;
    $('#request-message').disabled = done;
  }
  $('#sign-request-btn').addEventListener('click', () => {
    $('#request-month').value = month.key;
    $('#request-message').value = defaultSignMessage(month.key);
    $('#request-error').hidden = true;
    setDone(false);
    dlg.showModal();
  });
  $('#request-month').addEventListener('change', (e) => {
    if (e.target.value) $('#request-message').value = defaultSignMessage(e.target.value);
  });
  $('#request-cancel').addEventListener('click', () => dlg.close());
  $('#request-close').addEventListener('click', () => { dlg.close(); paintCurrentRequest(); });

  let sending = false;
  $('#request-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    const monthKey = $('#request-month').value;
    const message = $('#request-message').value.trim();
    if (!monthKey || !message) return;
    sending = true;
    $('#request-send').disabled = true;
    try {
      await db.createSignatureRequest(monthKey, message, BOSS);
      $('#request-whatsapp').href = whatsappLink(message, `${location.origin}/`);
      setDone(true);
    } catch (ex) {
      $('#request-error').textContent = ex.message;
      $('#request-error').hidden = false;
    } finally {
      sending = false;
      $('#request-send').disabled = false;
    }
  });
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function monthName(key) { const [y, m] = key.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; }
