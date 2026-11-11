export default function exportToCSV(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return;

  const columns = [...new Set(rows.flatMap((row) => Object.keys(row || {})))];
  const escape = (value) => {
    const text = typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [columns.map(escape).join(","), ...rows.map((row) => columns.map((column) => escape(row?.[column])).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "candidates.csv";
  link.click();
  URL.revokeObjectURL(url);
}
