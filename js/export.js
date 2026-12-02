// Téléchargement de l'Excel (SheetJS chargé via <script> dans index.html → window.XLSX).
import { buildExportSheets, exportFileName, buildTimesheet } from './logic.js';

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

/** Fiche d'heure d'un employé, au format du modèle du patron (mêmes colonnes et formules). */
export function downloadTimesheet(employee, shifts, monthKey) {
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
  ws['!cols'] = [22.57, 14, 14, 18, 14, 22].map((width) => ({ width }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t.sheetName);
  XLSX.writeFile(wb, t.fileName);
}
