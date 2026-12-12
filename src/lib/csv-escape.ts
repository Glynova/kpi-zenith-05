/** Quote a CSV text value and neutralize spreadsheet formula prefixes. */
export function csvTextCell(value: unknown): string {
  const text = String(value ?? "");
  const significant = text.replace(/^[\t\r\n ]+/, "");
  const safe = /^[=+\-@]/.test(significant) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}
