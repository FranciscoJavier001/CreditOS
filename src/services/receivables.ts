import {
  personSchema, receivableAuditSchema, receivableInstallmentSchema, receivablePaymentSchema, receivableSchema,
  stamp, transactionSchema, type Book,
} from '../domain/model';
import { addDays, sum, today } from '../domain/value';

type Person = Book['people'][number];
export type Receivable = Book['receivables'][number];
type Payment = Book['receivablePayments'][number];
type Installment = Book['receivableInstallments'][number];
type Audit = Book['receivableAudit'][number];
type PaymentInput = Pick<Payment, 'id' | 'amount' | 'receivedAt' | 'method' | 'accountId' | 'reference' | 'description' | 'photo'> & { installmentId?: string };

export function savePerson(book: Book, input: Person) {
  const person = personSchema.parse(input);
  book.people = [...book.people.filter(item => item.id !== person.id), person];
}

function audit(book: Book, debt: Receivable, input: Omit<Audit, 'id' | 'createdAt' | 'updatedAt' | 'receivableId'>) {
  book.receivableAudit.push(receivableAuditSchema.parse({ ...stamp(), receivableId: debt.id, ...input }));
}

export function createReceivable(book: Book, input: Receivable, advance?: PaymentInput) {
  const debt = receivableSchema.parse(input);
  if (book.receivables.some(item => item.id === debt.id)) throw new Error('La deuda ya está registrada.');
  if (!book.people.some(person => person.id === debt.personId)) throw new Error('Selecciona una persona registrada.');
  if (debt.canceled || debt.date > today(book.settings.timezone) || (debt.due && debt.due < debt.date)) throw new Error('Revisa las fechas de entrega y liquidación.');
  if (debt.purchaseId && !book.transactions.some(item => item.id === debt.purchaseId && item.currency === debt.currency && item.expense > 0)) {
    throw new Error('Selecciona una compra o gasto existente en la misma moneda.');
  }
  if (advance) recordPayment(book, debt, advance, 'Anticipo');
  book.receivables.push(debt);
  audit(book, debt, { kind: 'Creación', date: debt.date, description: 'Crédito otorgado', amount: sum([debt.price, -(advance?.amount ?? 0)]) });
  if (debt.delivery) audit(book, debt, { kind: 'Entrega', date: debt.delivery, description: debt.name });
}

export const paymentsFor = (book: Book, debt: Receivable) => book.receivablePayments.filter(item => item.receivableId === debt.id);
export const paymentDelta = (payment: Payment) => payment.kind === 'Reversión' ? -payment.amount : payment.amount;
export const paidAmount = (book: Book, debt: Receivable) => sum(paymentsFor(book, debt).map(paymentDelta));
export const outstandingReceivable = (book: Book, debt: Receivable) => sum([debt.price, -paidAmount(book, debt)]);
export function grantedAmount(book: Book, debt: Receivable) {
  const payments = paymentsFor(book, debt);
  const reversed = new Set(payments.map(item => item.reverses));
  return sum([debt.price, -sum(payments.filter(item => item.kind === 'Anticipo' && !reversed.has(item.id)).map(item => item.amount))]);
}
export const activeReceivable = (book: Book, debt: Receivable) => !debt.canceled && outstandingReceivable(book, debt) > 0;

export function receivableAsset(book: Book, currency: Receivable['currency'], asOf?: string) {
  return sum(book.receivables.filter(debt => debt.currency === currency && (!asOf || debt.date <= asOf) && (!debt.canceled || (asOf && debt.canceled.date > asOf)))
    .map(debt => asOf ? sum([debt.price, -sum(paymentsFor(book, debt).filter(item => effectiveDate(book, item.receivedAt) <= asOf).map(paymentDelta))]) : outstandingReceivable(book, debt)));
}

export function installmentBalances(book: Book, debt: Receivable) {
  const applied = new Map<string, number>();
  for (const payment of paymentsFor(book, debt)) {
    for (const allocation of payment.allocations) {
      applied.set(allocation.installmentId, sum([applied.get(allocation.installmentId) ?? 0, payment.kind === 'Reversión' ? -allocation.amount : allocation.amount]));
    }
  }
  return book.receivableInstallments.filter(item => item.receivableId === debt.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map(item => {
      const received = applied.get(item.id) ?? 0;
      return { ...item, received, pending: sum([item.amount, -received]) };
    });
}

export function unplannedAmount(book: Book, debt: Receivable) {
  return sum([outstandingReceivable(book, debt), -sum(installmentBalances(book, debt).map(item => item.pending))]);
}

export function expectedReceipts(book: Book, debt: Receivable) {
  if (!activeReceivable(book, debt)) return [];
  const scheduled = installmentBalances(book, debt).filter(item => item.pending > 0);
  const unplanned = unplannedAmount(book, debt);
  return (unplanned > 0 && debt.due ? [...scheduled, { id: debt.id, date: debt.due, pending: unplanned }] : scheduled)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function receivableState(book: Book, debt: Receivable, date: string) {
  if (debt.canceled) return 'Cancelada';
  if (!outstandingReceivable(book, debt)) return 'Liquidada';
  const next = expectedReceipts(book, debt)[0]?.date ?? debt.due;
  if (next && next < date) return 'Vencida';
  if (next && next <= addDays(date, book.settings.receivableAlertDays)) return 'Próxima a vencer';
  return paidAmount(book, debt) ? 'Parcialmente pagada' : 'Pendiente';
}

export function addReceivableInstallment(book: Book, debtId: string, input: Pick<Installment, 'date' | 'amount' | 'notes'>) {
  const debt = requireActiveDebt(book, debtId);
  if (input.date < debt.date || (debt.due && input.date > debt.due)) throw new Error('La cuota debe ser posterior o igual a la creación y respetar el límite de la deuda si existe.');
  const item = receivableInstallmentSchema.parse({ ...stamp(), ...input, receivableId: debt.id });
  if (item.amount > unplannedAmount(book, debt)) throw new Error('La cuota supera el saldo pendiente por programar.');
  book.receivableInstallments.push(item);
  audit(book, debt, { kind: 'Cuota programada', date: today(book.settings.timezone), description: item.notes, installmentId: item.id, expectedDate: item.date, amount: item.amount });
}

export function rescheduleReceivableInstallment(book: Book, debtId: string, installmentId: string, date: string, notes: string, pendingAmount?: number) {
  const debt = requireActiveDebt(book, debtId);
  const item = installmentBalances(book, debt).find(row => row.id === installmentId && row.pending > 0);
  const current = today(book.settings.timezone);
  if (!item || date < current || date < debt.date || (debt.due && date > debt.due)) throw new Error('Selecciona una fecha desde hoy que respete el límite de liquidación si existe.');
  const pending = pendingAmount ?? item.pending;
  if (pending <= 0 || pending > sum([unplannedAmount(book, debt), item.pending])) throw new Error('El importe por reprogramar supera el saldo disponible o es inválido.');
  const revised = receivableInstallmentSchema.parse({ ...item, date, notes, amount: sum([item.received, pending]), updatedAt: new Date().toISOString() });
  book.receivableInstallments = book.receivableInstallments.map(row => row.id === item.id ? revised : row);
  audit(book, debt, { kind: 'Reprogramación', date: current, description: notes, installmentId, previousDate: item.date, expectedDate: revised.date, amount: pending });
}

function requireDebt(book: Book, id: string) {
  const debt = book.receivables.find(item => item.id === id);
  if (!debt) throw new Error('La deuda ya no está disponible.');
  return debt;
}

function requireActiveDebt(book: Book, id: string) {
  const debt = requireDebt(book, id);
  if (!activeReceivable(book, debt)) throw new Error('Selecciona una deuda activa.');
  return debt;
}

function effectiveDate(book: Book, timestamp: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: book.settings.timezone }).format(new Date(timestamp));
}

function recordPayment(book: Book, debt: Receivable, input: PaymentInput, kind: 'Anticipo' | 'Abono') {
  const payment = receivablePaymentSchema.parse({ ...stamp(), ...input, kind, receivableId: debt.id, allocations: [] });
  const date = effectiveDate(book, payment.receivedAt);
  if (date < debt.date || new Date(payment.receivedAt).getTime() > Date.now()) throw new Error('Registra la fecha real de un cobro entre la creación y el momento actual.');
  const payments = paymentsFor(book, debt);
  const reversed = new Set(payments.map(item => item.reverses));
  const duplicate = payments.some(item => {
    if (item.kind === 'Reversión' || reversed.has(item.id)) return false;
    if (payment.reference) return item.reference === payment.reference;
    return !item.reference && item.receivedAt === payment.receivedAt && item.amount === payment.amount &&
      item.method === payment.method && item.accountId === payment.accountId && item.description === payment.description;
  });
  if (duplicate || book.receivablePayments.some(item => item.id === payment.id)) throw new Error('Este cobro ya está registrado. Usa otra referencia si corresponde a un pago distinto.');

  if (payment.amount > outstandingReceivable(book, debt)) throw new Error('El abono supera el saldo pendiente.');
  if (kind === 'Abono') {
    const pending = installmentBalances(book, debt).filter(item => item.pending > 0);
    if (input.installmentId) {
      const target = pending.find(item => item.id === input.installmentId);
      if (!target) throw new Error('La cuota seleccionada ya no tiene saldo pendiente.');
      pending.splice(pending.indexOf(target), 1);
      pending.unshift(target);
    }
    let remaining = payment.amount;
    for (const item of pending) {
      const amount = Math.min(item.pending, remaining);
      if (!amount) break;
      payment.allocations.push({ installmentId: item.id, amount, expectedDate: item.date });
      remaining -= amount;
    }
  }
  postReceipt(book, debt, payment, date);
}

function postReceipt(book: Book, debt: Receivable, payment: Payment, date: string) {
  const account = payment.accountId ? book.accounts.find(item => item.id === payment.accountId
    && item.currency === debt.currency && (!item.archived || payment.kind === 'Reversión')) : undefined;
  if (payment.accountId && !account) throw new Error('Selecciona una cuenta receptora propia en la misma moneda.');
  if (account) {
    const delta = paymentDelta(payment);
    const balance = sum([account.balance, delta]);
    const record = transactionSchema.parse({
      ...stamp(), kind: payment.kind === 'Reversión' ? 'Reversión de cobro' : 'Cobro', name: debt.name,
      currency: debt.currency, amount: payment.amount, date, notes: payment.description, reference: '', category: debt.kind === 'Préstamo' ? 'Recuperación de préstamo' : 'Cobro de cuenta por cobrar', project: '',
      entries: [{ instrumentId: account.id, kind: 'Cuenta', delta }], income: 0, expense: 0, reconciled: false,
    });
    payment.transactionId = record.id;
    account.balance = balance;
    account.updatedAt = payment.updatedAt;
    book.transactions.push(record);
  }
  book.receivablePayments.push(payment);
}

export function collectReceivable(book: Book, debtId: string, input: PaymentInput) {
  recordPayment(book, requireActiveDebt(book, debtId), input, 'Abono');
}

export function reverseReceivablePayment(book: Book, debtId: string, paymentId: string, reason: string) {
  const debt = requireDebt(book, debtId);
  const payments = paymentsFor(book, debt);
  const original = payments.find(item => item.id === paymentId && item.kind !== 'Reversión');
  if (!original || payments.some(item => item.reverses === paymentId)) throw new Error('El cobro ya se revirtió o no está disponible.');
  if (!reason.trim()) throw new Error('Indica el motivo de la corrección.');
  // A reversed unallocated receipt returns to the unplanned balance.
  const reversal = receivablePaymentSchema.parse({
    ...original, ...stamp(), kind: 'Reversión', reverses: original.id, receivedAt: new Date().toISOString(),
    transactionId: undefined, description: reason.trim(), reference: '', photo: undefined,
  });
  postReceipt(book, debt, reversal, effectiveDate(book, reversal.receivedAt));
}

export function correctReceivablePayment(book: Book, debtId: string, paymentId: string, reason: string, replacement: PaymentInput) {
  const debt = requireDebt(book, debtId);
  const original = paymentsFor(book, debt).find(item => item.id === paymentId);
  if (!original || debt.canceled) throw new Error('El cobro no está disponible para corrección.');
  const working = structuredClone(book);
  reverseReceivablePayment(working, debtId, paymentId, reason);
  const current = requireDebt(working, debtId);
  recordPayment(working, current, replacement, original.kind === 'Anticipo' ? 'Anticipo' : 'Abono');
  if (unplannedAmount(working, current) < 0) throw new Error('El anticipo corregido deja cuotas por encima del saldo pendiente.');
  Object.assign(book, working);
}

export function cancelReceivable(book: Book, debtId: string, reason: string) {
  const debt = requireActiveDebt(book, debtId);
  if (!reason.trim()) throw new Error('Indica por qué se cancela la deuda.');
  debt.canceled = { date: today(book.settings.timezone), reason: reason.trim() };
  debt.updatedAt = new Date().toISOString();
  audit(book, debt, { kind: 'Cancelación', date: debt.canceled.date, description: debt.canceled.reason });
}

export function validateReceivables(book: Book) {
  const invalid = () => { throw new Error('El respaldo contiene relaciones de cobro inválidas.'); };
  const debts = new Map(book.receivables.map(debt => [debt.id, debt]));
  const installments = new Map(book.receivableInstallments.map(item => [item.id, item]));
  const payments = new Map(book.receivablePayments.map(item => [item.id, item]));
  const transactions = new Map(book.transactions.map(item => [item.id, item]));
  const usedTransactions = new Set<string>();
  const reversals = new Set<string>();
  for (const debt of book.receivables) {
    const purchase = debt.purchaseId ? transactions.get(debt.purchaseId) : undefined;
    if (!book.people.some(person => person.id === debt.personId) || (debt.due && debt.due < debt.date) || (debt.purchaseId && (!purchase || purchase.currency !== debt.currency || purchase.expense <= 0)) ||
        paidAmount(book, debt) < 0 || outstandingReceivable(book, debt) < 0 || unplannedAmount(book, debt) < 0) invalid();
    if (installmentBalances(book, debt).some(item => item.received < 0 || item.pending < 0)) invalid();
  }
  for (const item of installments.values()) {
    const debt = debts.get(item.receivableId);
    if (!debt || item.date < debt.date || (debt.due && item.date > debt.due)) invalid();
  }
  for (const payment of payments.values()) {
    const debt = debts.get(payment.receivableId);
    if (!debt || Boolean(payment.accountId) !== Boolean(payment.transactionId)) invalid();
    if (payment.transactionId) {
      const transaction = transactions.get(payment.transactionId);
      const entry = transaction?.entries[0];
      if (!transaction || usedTransactions.has(transaction.id) || transaction.amount !== payment.amount ||
          transaction.kind !== (payment.kind === 'Reversión' ? 'Reversión de cobro' : 'Cobro') ||
          transaction.currency !== debt?.currency || transaction.income !== 0 || transaction.expense !== 0 ||
          transaction.entries.length !== 1 || entry?.kind !== 'Cuenta' || entry.instrumentId !== payment.accountId ||
          entry.delta !== paymentDelta(payment)) invalid();
      usedTransactions.add(payment.transactionId);
    }
    if (new Set(payment.allocations.map(item => item.installmentId)).size !== payment.allocations.length ||
        sum(payment.allocations.map(item => item.amount)) > payment.amount ||
        payment.allocations.some(item => installments.get(item.installmentId)?.receivableId !== payment.receivableId) ||
        (payment.kind === 'Anticipo' && payment.allocations.length)) invalid();
    if (payment.kind === 'Reversión') {
      const original = payment.reverses ? payments.get(payment.reverses) : undefined;
      if (!original || original.kind === 'Reversión' || reversals.has(original.id) ||
          original.receivableId !== payment.receivableId || original.amount !== payment.amount ||
          original.accountId !== payment.accountId || original.method !== payment.method ||
          JSON.stringify(original.allocations) !== JSON.stringify(payment.allocations)) invalid();
      if (original) reversals.add(original.id);
    } else if (payment.reverses) invalid();
  }
  if (book.transactions.some(item => ['Cobro', 'Reversión de cobro'].includes(item.kind) && !usedTransactions.has(item.id))) invalid();
  if (book.receivableAudit.some(item => !debts.has(item.receivableId) ||
      (item.installmentId && installments.get(item.installmentId)?.receivableId !== item.receivableId))) invalid();
}
