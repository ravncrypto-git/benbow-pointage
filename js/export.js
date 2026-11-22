// Téléchargement de l'Excel (SheetJS chargé via <script> dans index.html → window.XLSX).
import { buildExportSheets, exportFileName } from './logic.js';

export function downloadMonthExcel(employees, shifts, monthKey) {
  const XLSX = window.XLSX;
  const wb = XLSX.utils.book_new();
  for (const { name, rows } of buildExportSheets(employees, shifts, monthKey)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = rows[0].map((_, i) => ({ wch: i === 0 ? 14 : 16 }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  XLSX.writeFile(wb, exportFileName(monthKey));
}
