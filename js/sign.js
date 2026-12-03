// Côté employé : bandeau « Didier demande de signer » et écran de signature des heures du mois.
import {
  timesheetSnapshot, snapshotHash, signatureState, formatHM, toDecimalHours, parisDateFr, parisTime,
} from './logic.js';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const DAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const dayLabel = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
};
const MAX_PNG_WIDTH = 600;

export function initSign({ db, $, toast, escapeHtml, show, renderers, state, loadMonthShifts }) {
  // Ce qui est à signer pour l'employé courant (null = rien à signer).
  const ctx = { req: 0, request: null, snapshot: null, hash: null, hasPin: true, employeeId: null };

  /** Met à jour le bandeau et la confirmation sur la page de l'employé. */
  async function refreshSign(me) {
    const token = ++ctx.req;
    let request; let sigs; let shifts;
    try {
      request = await db.latestSignatureRequest();
      if (!request) { if (token === ctx.req) paint(null); return; }
      [sigs, shifts] = await Promise.all([db.listSignatures({ month: request.month, employeeId: me.id }), loadMonthShifts(request.month)]);
    } catch {
      return; // le bandeau n'est pas indispensable : on réessaiera au prochain affichage
    }
    if (token !== ctx.req || state.me?.id !== me.id) return;
    const snapshot = timesheetSnapshot(me, shifts, request.month);
    const hash = await snapshotHash(snapshot);
    if (token !== ctx.req) return;
    const latest = sigs.find((s) => s.month === request.month) || null;
    Object.assign(ctx, { request, snapshot, hash, employeeId: me.id });
    paint({ request, latest, status: signatureState(latest, hash) });
  }

  function paint(info) {
    const banner = $('#sign-banner');
    const done = $('#sign-done');
    if (!info) { banner.hidden = true; done.hidden = true; return; }
    const { request, latest, status } = info;
    banner.hidden = status === 'signed';
    $('#sign-banner-text').textContent = request.message;
    $('#sign-open').textContent = status === 'stale' ? 'Signer à nouveau' : 'Voir et signer';
    done.hidden = status !== 'signed';
    if (status === 'signed') {
      done.textContent = `✔ Heures de ${monthLabel(request.month)} signées le ${parisDateFr(latest.signed_at)} à ${parisTime(latest.signed_at).replace(':', 'h')}`;
    }
  }

  // ---- Écran de signature ----
  const canvas = $('#sign-canvas');
  const pad = { drawing: false, hasInk: false, last: null };
  let busy = false;

  function resetPad() {
    const ratio = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 160;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.lineWidth = 2.5; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
    pad.hasInk = false;
    updateSubmit();
  }
  const point = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    pad.drawing = true;
    pad.last = point(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pad.drawing) return;
    const g = canvas.getContext('2d');
    const p = point(e);
    g.beginPath(); g.moveTo(pad.last.x, pad.last.y); g.lineTo(p.x, p.y); g.stroke();
    pad.last = p;
    if (!pad.hasInk) { pad.hasInk = true; updateSubmit(); }
  });
  const stop = () => { pad.drawing = false; };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  $('#sign-clear').addEventListener('click', resetPad);

  /** Signature réduite (600 px de large au plus), fond blanc, en PNG. */
  function signaturePng() {
    const scale = Math.min(1, MAX_PNG_WIDTH / canvas.width);
    const out = document.createElement('canvas');
    out.width = Math.round(canvas.width * scale);
    out.height = Math.round(canvas.height * scale);
    const g = out.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
    g.drawImage(canvas, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  }

  const pinOk = (v) => /^[0-9]{4}$/.test(v);
  function updateSubmit() {
    const pin = $('#sign-pin').value;
    const ready = ctx.snapshot && !ctx.snapshot.open && $('#sign-certify').checked && pad.hasInk
      && pinOk(pin) && (ctx.hasPin || $('#sign-pin2').value === pin);
    $('#sign-submit').disabled = !ready || busy;
  }
  ['#sign-pin', '#sign-pin2', '#sign-certify'].forEach((s) => $(s).addEventListener('input', () => {
    $('#sign-error').hidden = true;
    updateSubmit();
  }));
  $('#sign-certify').addEventListener('change', updateSubmit);

  renderers.sign = async () => {
    if (!ctx.snapshot || ctx.employeeId !== state.me?.id) return show('me');
    const snap = ctx.snapshot;
    $('#sign-title').textContent = `Mes heures de ${monthLabel(snap.month)}`;
    $('#sign-days').innerHTML = snap.days.filter((d) => d.total_min || d.start || d.note !== 'REPOS').map((d) => `
      <tr><td>${dayLabel(d.date)}</td><td>${escapeHtml(d.start ?? '—')}</td><td>${escapeHtml(d.end ?? '—')}</td>
      <td class="num">${d.pause_min ? `${d.pause_min} min` : ''}</td><td class="num">${d.total_min ? formatHM(d.total_min) : escapeHtml(d.note)}</td></tr>`).join('')
      || '<tr><td colspan="5" class="muted">Aucune heure ce mois-ci.</td></tr>';
    $('#sign-total').textContent = formatHM(snap.total_min);
    $('#sign-open-warning').hidden = !snap.open;
    $('#sign-open-warning').textContent = 'Tu as un service en cours : termine-le avant de signer.';
    $('#sign-certify').checked = false;
    $('#sign-pin').value = '';
    $('#sign-pin2').value = '';
    $('#sign-error').hidden = true;
    resetPad();
    ctx.hasPin = await db.pinStatus(ctx.employeeId).catch(() => true);
    $('#sign-pin-label').firstChild.textContent = ctx.hasPin ? 'Ton code (4 chiffres)' : 'Choisis ton code (4 chiffres)';
    $('#sign-pin2-label').hidden = ctx.hasPin;
    resetPad(); // le canvas est visible maintenant : bonne taille
    return undefined;
  };

  $('#sign-open').addEventListener('click', () => show('sign'));

  $('#sign-submit').addEventListener('click', async () => {
    if (busy || $('#sign-submit').disabled) return;
    busy = true;
    updateSubmit();
    try {
      const snap = ctx.snapshot;
      await db.signMonth({
        employeeId: ctx.employeeId, pin: $('#sign-pin').value, month: snap.month, snapshot: snap,
        totalHours: toDecimalHours(snap.total_min), hash: ctx.hash, png: signaturePng(),
      });
      toast('Heures signées, merci !');
      show('me');
    } catch (ex) {
      $('#sign-error').textContent = ex.message;
      $('#sign-error').hidden = false;
    } finally {
      busy = false;
      updateSubmit();
    }
  });

  return { refreshSign };
}
