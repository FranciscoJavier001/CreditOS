export function safe(value: number): number {
  if (!Number.isSafeInteger(value)) throw new Error('El importe supera la precisión admitida.');
  return value;
}

export function sum(values: Iterable<number>): number {
  let total = 0n;
  for (const value of values) total += BigInt(safe(value));
  return safe(Number(total));
}

export function ratioMoney(value: number, numerator: number, denominator: number): number {
  const product = BigInt(safe(value)) * BigInt(safe(numerator));
  const divisor = BigInt(safe(denominator));
  if (divisor <= 0n) throw new Error('Divisor inválido.');
  const absolute = product < 0n ? -product : product;
  const result = (absolute + divisor / 2n) / divisor;
  return safe(Number(product < 0n ? -result : result));
}

export function parseMoney(value: string): number {
  const match = /^(-?)(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error('Captura un importe con hasta dos decimales.');
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] ?? '').padEnd(2, '0'));
  return safe(Number(match[1] ? -cents : cents));
}

export function decimal(value: number): string {
  const absolute = BigInt(Math.abs(safe(value)));
  return `${value < 0 ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

export function formatMoney(value: number, currency: string): string {
  const formatter = new Intl.NumberFormat('es-MX', { style: 'currency', currency });
  const absolute = BigInt(Math.abs(safe(value)));
  const whole = absolute / 100n;
  const signed = value < 0 ? (whole ? -whole : -0) : whole;
  return formatter.formatToParts(signed).map(part => part.type === 'fraction' ? String(absolute % 100n).padStart(2, '0') : part.value).join('');
}

export function today(timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts();
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const civil = (date: string) => new Date(date + 'T00:00:00Z');
export const monthStart = (date: string) => date.slice(0, 7) + '-01';
export const dayDifference = (from: string, to: string) => Math.round((civil(to).getTime() - civil(from).getTime()) / 86400000);
export function addDays(date: string, days: number): string {
  const value = civil(date);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function addMonths(date: string, months: number, day = Number(date.slice(8, 10))): string {
  const value = civil(monthStart(date));
  value.setUTCMonth(value.getUTCMonth() + months);
  const end = civil(value.toISOString().slice(0, 10));
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  value.setUTCDate(Math.min(day, end.getUTCDate()));
  return value.toISOString().slice(0, 10);
}
export const monthEnd = (date: string) => addDays(addMonths(monthStart(date), 1), -1);
