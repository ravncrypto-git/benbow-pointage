// Téléchargement de l'Excel (SheetJS chargé via <script> dans index.html → window.XLSX).
import { buildExportSheets, exportFileName, buildTimesheet, signatureLine, formatHM, parisDateFr, parisTime } from './logic.js';

export function downloadMonthExcel(employees, shifts, monthKey) {
  const XLSX = window.XLSX;
  const wb = XLSX.utils.book_new();
  for (const { name, rows } of buildExportSheets(employees, shifts, monthKey)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    // Largeur de colonne selon le contenu (plafonnée)
    const widths = [];
    for (const row of rows) row.forEach((v, i) => { widths[i] = Math.max(widths[i] || 8, String(v ?? '').length + 2); });
    ws['!cols'] = widths.map((w) => ({ wch: Math.min(w, name === 'Infos' ? 110 : 40) }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, exportFileName(monthKey));
}

/**
 * Fiche d'heure d'un employé, au format du modèle du patron (mêmes colonnes et formules).
 * Avec `signature` (à jour), une ligne « Signé électroniquement… » est ajoutée en A36.
 */
export function downloadTimesheet(employee, shifts, monthKey, signature = null) {
  const XLSX = window.XLSX;
  const t = buildTimesheet(employee, shifts, monthKey);
  const NUM = '0.0#';
  const ws = {};
  const head = [t.title, 'Heure de début', 'Heure de fin', 'Temps de pause (h)', 'Total journalier', 'Annotations'];
  head.forEach((v, c) => { ws[XLSX.utils.encode_cell({ r: 0, c })] = { t: 's', v }; });
  t.days.forEach((d, i) => {
    const r = i + 2; // ligne Excel
    ws[`A${r}`] = { t: 'n', v: d.serial, z: 'ddd dd/mm/yyyy' };
    if (d.start !== null) ws[`B${r}`] = { t: 'n', v: d.start, z: NUM };
    if (d.end !== null) ws[`C${r}`] = { t: 'n', v: d.end, z: NUM };
    if (d.pause !== null) ws[`D${r}`] = { t: 'n', v: d.pause, z: NUM };
    ws[`E${r}`] = { t: 'n', v: d.total, z: NUM, f: `IF(C${r}<B${r},((C${r}+24)-B${r})-D${r},(C${r}-B${r})-D${r})` };
    if (d.note) ws[`F${r}`] = { t: 's', v: d.note };
  });
  ws.A34 = { t: 's', v: 'TOTAL Mensuel' };
  ws.E34 = { t: 'n', v: t.total, z: NUM, f: 'SUM(E2:E32)' };
  ws['!ref'] = 'A1:F34';
  if (signature) {
    ws.A36 = { t: 's', v: signatureLine(employee.name, signature) };
    ws['!ref'] = 'A1:F36';
  }
  ws['!cols'] = [22.57, 14, 14, 18, 14, 22].map((width) => ({ width }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t.sheetName);
  XLSX.writeFile(wb, t.fileName);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Page imprimable (PDF via Imprimer) de la fiche telle qu'elle a été signée. Renvoie false si la fenêtre est bloquée. */
export function openSignedSheet(signature, employeeName) {
  const w = window.open('', '_blank');
  if (!w) return false;
  const snap = signature.snapshot;
  const [y, m] = signature.month.split('-').map(Number);
  const title = `Fiche d'heures — ${MONTHS[m - 1]} ${y} — ${employeeName}`;
  const dayFr = (key) => { const [yy, mm, dd] = key.split('-'); return `${dd}/${mm}/${yy}`; };
  const rows = snap.days.map((d) => `<tr><td>${dayFr(d.date)}</td><td>${esc(d.start ?? '')}</td><td>${esc(d.end ?? '')}</td>
    <td>${d.pause_min === null ? '' : `${d.pause_min} min`}</td><td>${d.total_min ? formatHM(d.total_min) : ''}</td><td>${esc(d.note)}</td></tr>`).join('');
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px}table{border-collapse:collapse;width:100%}
td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}th{background:#f3f3f3}.sig{margin-top:18px;display:flex;gap:24px;align-items:flex-end}
.sig img{max-width:260px;border-bottom:1px solid #333}.ref{color:#555;font-size:11px;word-break:break-all}</style></head><body>
<h1>${esc(title)}</h1>
<table><thead><tr><th>Date</th><th>Arrivée</th><th>Départ</th><th>Pause</th><th>Total</th><th>Annotations</th></tr></thead>
<tbody>${rows}</tbody><tfoot><tr><th colspan="4">TOTAL mensuel</th><th>${formatHM(snap.total_min)}</th><th></th></tr></tfoot></table>
<p>« Je certifie que ces heures sont exactes. »</p>
<div class="sig"><img src="${esc(signature.signature_png)}" alt="Signature"><div>
<strong>${esc(employeeName)}</strong><br>Signé électroniquement le ${parisDateFr(signature.signed_at)} à ${parisTime(signature.signed_at)}</div></div>
<p class="ref">Référence : ${esc(signature.id)}<br>Empreinte des heures (SHA-256) : ${esc(signature.snapshot_hash)}</p>
<script>window.onload=()=>window.print()<\/script></body></html>`);
  w.document.close();
  return true;
}
