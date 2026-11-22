// Téléchargement de l'Excel (SheetJS chargé via <script> dans index.html → window.XLSX).
import { buildExportSheets, exportFileName } from './logic.js';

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
