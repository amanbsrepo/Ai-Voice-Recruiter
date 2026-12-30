import { completedDate } from './interviews.js';

export function candidateCSV(rows) {
  const escape = (value) => {
    let cell = String(value ?? '');
    if (/^\s*[=+\-@]|^[\t\r\n]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  };
  return [
    ['name', 'completed_at'],
    ...rows.map((candidate) => [candidate.fullname, completedDate(candidate)]),
  ].map((row) => row.map(escape).join(',')).join('\r\n');
}

export default function exportToCSV(rows = []) {
  if (!rows.length) return;
  const url = URL.createObjectURL(new Blob([candidateCSV(rows)], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'candidates.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
