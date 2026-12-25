// Meta takes budgets in the currency's smallest unit. These currencies have no smaller unit on Meta (offset 1).
const WHOLE = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);
const offset = (cur: string) => (WHOLE.has(cur) ? 1 : 100);
export const toMinor = (amount: number, cur: string) => Math.round(amount * offset(cur));
export const fromMinor = (minor: string | number | undefined | null, cur: string) => (minor === undefined || minor === null || minor === '' ? null : Number(minor) / offset(cur));
export function money(n: number | null | undefined, cur: string) {
  if (n === null || n === undefined) return 'not set';
  try { return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: cur, maximumFractionDigits: WHOLE.has(cur) ? 0 : 2 }).format(n); } catch { return `${cur} ${n.toFixed(2)}`; }
}
