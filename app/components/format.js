// Display helpers shared by the admin pages (client + server safe).
export function formatMoney(amount, currency, { decimals = 0 } = {}) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency", currency: currency || "USD", minimumFractionDigits: decimals, maximumFractionDigits: decimals,
    }).format(Number(amount) || 0);
  } catch {
    return `${Number(amount || 0).toFixed(decimals)} ${currency}`;
  }
}
export const formatPercent = (n, digits = 1) => `${((Number(n) || 0) * 100).toFixed(digits)}%`;
export const formatNumber = (n) => new Intl.NumberFormat().format(Number(n) || 0);
export const formatDate = (d) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
