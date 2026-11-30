import { validateReceivables } from './receivables';
import { z } from 'zod';
import { bookSchema, type Book } from '../domain/model';
import { decimal } from '../domain/value';
import { derive, encryptedSchema, parameters, parametersSchema, seal, unseal, hex } from './security';

const format = z.object({ format: z.literal('CreditOS'), version: z.literal(1) });
const portable = z.discriminatedUnion('encrypted', [
  format.extend({ encrypted: z.literal(true), parameters: parametersSchema, payload: encryptedSchema }),
  format.extend({ encrypted: z.literal(false), payload: z.unknown(), digest: z.string().regex(/^[0-9a-f]{64}$/) }),
]);
const context = 'creditos:backup:1';
const digest = async (book: unknown) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(book)))));

export async function exportBackup(book: Book, secret?: string) {
  const header = { format: 'CreditOS', version: 1 };
  if (secret !== undefined) {
    const config = parameters();
    return JSON.stringify({ ...header, encrypted: true, parameters: config, payload: await seal(await derive(secret, config), book, context) });
  }
  return JSON.stringify({ ...header, encrypted: false, payload: book, digest: await digest(book) });
}

export async function readBackup(source: string, secret: string): Promise<Book> {
  const result = portable.parse(JSON.parse(source));
  const payload = result.encrypted ? await unseal(await derive(secret, result.parameters), result.payload, context) : result.payload;
  if (!result.encrypted && await digest(payload) !== result.digest) throw new Error('La suma de verificación no coincide.');
  const book = bookSchema.parse(payload);
  const ids = new Set<string>();
  for (const list of [book.accounts, book.cards, book.transactions, book.commitments, book.cycles, book.plans, book.adjustments, book.budgets, book.assets, book.goals, book.scenarios, book.people, book.receivables, book.receivableInstallments, book.receivablePayments, book.receivableAudit]) {
    for (const record of list) {
      if (ids.has(record.id)) throw new Error('El respaldo contiene identificadores duplicados.');
      ids.add(record.id);
    }
  }
  const references = new Set<string>();
  for (const entry of book.transactions) {
    if (!entry.reference) continue;
    const reference = entry.currency + '|' + entry.reference;
    if (references.has(reference)) throw new Error('El respaldo contiene referencias duplicadas.');
    references.add(reference);
  }
  validateReferences(book);
  validateReceivables(book);
  return book;
}

function validateReferences(book: Book) {
  const instruments = new Map([...book.accounts, ...book.cards].map(instrument => [instrument.id, instrument]));
  const cards = new Map(book.cards.map(card => [card.id, card]));
  const transactions = new Map(book.transactions.map(entry => [entry.id, entry]));
  const commitments = new Map(book.commitments.map(entry => [entry.id, entry]));
  const cycles = new Map(book.cycles.map(cycle => [cycle.id, cycle]));
  const adjustments = new Map(book.adjustments.map(entry => [entry.id, entry]));
  const usedAdjustments = new Set<string>();
  const invalid = () => { throw new Error('El respaldo contiene relaciones financieras inválidas.'); };
  for (const movement of book.transactions) {
    if (!movement.entries.length || movement.entries.some(entry => {
      const item = instruments.get(entry.instrumentId);
      return !item || item.currency !== movement.currency || (entry.kind === 'Tarjeta') !== ('limit' in item);
    })) invalid();
    if (movement.commitmentId && (commitments.get(movement.commitmentId)?.currency !== movement.currency || !movement.occurrence)) invalid();
    if (movement.cycleId && (movement.kind !== 'Pago de tarjeta' || !movement.entries.some(entry => entry.kind === 'Tarjeta' && entry.instrumentId === cycles.get(movement.cycleId!)?.cardId))) invalid();
    if (movement.refundId && (movement.kind !== 'Reembolso' || transactions.get(movement.refundId)?.currency !== movement.currency)) invalid();
    for (const id of movement.matchedAdjustments) {
      const adjustment = adjustments.get(id);
      if (usedAdjustments.has(id) || !adjustment || adjustment.field !== 'Saldo' || !movement.entries.some(entry => entry.instrumentId === adjustment.instrumentId && entry.delta === adjustment.difference)) invalid();
      usedAdjustments.add(id);
    }
  }
  for (const cycle of book.cycles) if (!cards.has(cycle.cardId) || cycle.start > cycle.cut || cycle.cut > cycle.due || cycle.minimum > cycle.full) invalid();
  for (const plan of book.plans) {
    const transaction = transactions.get(plan.transactionId);
    if (cards.get(plan.cardId)?.currency !== plan.currency || transaction?.kind !== 'Compra a MSI' || transaction.amount !== plan.financed ||
      !transaction.entries.some(entry => entry.instrumentId === plan.cardId) || plan.first < plan.purchased || plan.financed < plan.original) invalid();
    const dates = new Set<string>();
    for (const link of plan.confirmed) {
      const payment = transactions.get(link.paymentId);
      if (dates.has(link.installment) || payment?.kind !== 'Pago de tarjeta' || !payment.entries.some(entry => entry.instrumentId === plan.cardId)) invalid();
      dates.add(link.installment);
    }
  }
  for (const item of [...book.commitments, ...book.budgets]) if (item.instrumentId && instruments.get(item.instrumentId)?.currency !== item.currency) invalid();
  for (const item of book.budgets) if (item.start > item.end) invalid();
  for (const item of book.adjustments) if (!instruments.has(item.instrumentId) || BigInt(item.next) - BigInt(item.previous) !== BigInt(item.difference)) invalid();
}

export function csv(book: Book, type: 'movimientos' | 'tarjetas' | 'obligaciones') {
  const rows = type === 'movimientos' ? [['Nombre', 'Tipo', 'Fecha', 'Moneda', 'Importe', 'Categoría', 'Referencia'],
    ...book.transactions.map(t => [t.name, t.kind, t.date, t.currency, decimal(t.amount), t.category, t.reference])]
    : type === 'tarjetas' ? [['Nombre', 'Institución', 'Moneda', 'Límite', 'Saldo'],
      ...book.cards.map(c => [c.name, c.institution, c.currency, decimal(c.limit), decimal(c.balance)])]
      : [['Nombre', 'Tipo', 'Fecha', 'Moneda', 'Importe', 'Estado'],
        ...book.commitments.filter(c => c.kind !== 'Ingreso').map(c => [c.name, c.kind, c.date, c.currency, decimal(c.amount), c.status])];
  return '\uFEFF' + rows.map(row => row.map(value => '"' + (/^\s*[=+@-]/.test(value) && !/^-\d+(\.\d+)?$/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"').join(',')).join('\r\n');
}
