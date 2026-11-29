import { occurrence } from '../domain/recurrence';
import { describe, expect, it } from 'vitest';
import { accountSchema, cardSchema, commitmentSchema, cycleSchema, emptyBook, planSchema, stamp, type Transaction } from '../domain/model';
import { addMonths, decimal, parseMoney, ratioMoney } from '../domain/value';
import { available, cyclePaid, deleteAccount, deleteMovement, post, removeInstrument, saveInstrument, summarize } from '../services/ledger';
import { confirmInstallment, createPlan, events, installments, project } from '../services/planning';

const day = '2025-01-31';
function instruments(book = emptyBook()) {
  const card = cardSchema.parse({ ...stamp(), name: 'Crédito', institution: '', notes: '', color: '#112233', currency: 'MXN', archived: false,
    network: 'Visa', lastFour: '', limit: 1000000, balance: 0, holds: 0, availabilityAdjustment: 0, cutDay: 31, dueDay: 15, annualRate: 0, cat: 0, annualFee: 0, cashback: 0, benefits: '' });
  const account = accountSchema.parse({ ...stamp(), name: 'Efectivo', institution: '', notes: '', color: '#112233', currency: 'MXN', archived: false, kind: 'Efectivo', availability: 'Inmediata', opening: 800000, balance: 800000 });
  book.cards.push(card);
  book.accounts.push(account);
  return { book, card, account };
}
const input = (kind: Transaction['kind'], extra: Partial<Parameters<typeof post>[1]> = {}): Parameters<typeof post>[1] => ({
  id: crypto.randomUUID(), kind, amount: 10000, currency: 'MXN', category: '', project: '', notes: '', reference: '', date: day, name: kind, ...extra,
});

describe('Libro financiero', () => {
  it('revierte el pago de tarjeta sin duplicar un ajuste de saldo conciliado', () => {
    const { book, account, card } = instruments();
    saveInstrument(book, 'Cuenta', { ...account, balance: 790000 }, 'Pago registrado en el banco');
    const adjustment = book.adjustments[0];
    const payment = post(book, input('Pago de tarjeta', { from: account.id, to: card.id, matchedAdjustments: [adjustment.id] }));
    expect(card.balance).toBe(-10000);

    deleteMovement(book, payment.id);
    expect(book.transactions).toHaveLength(0);
    expect(book.accounts[0].balance).toBe(790000);
    expect(card.balance).toBe(0);
    expect(book.adjustments).toEqual([adjustment]);
  });

  it('elimina cuentas independientes y conserva las vinculadas al libro', () => {
    const { book, account } = instruments();
    const unused = { ...account, ...stamp(), name: 'Cuenta duplicada' };
    book.accounts.push(unused);
    deleteAccount(book, unused.id);
    expect(book.accounts).toEqual([account]);

    post(book, input('Ingreso', { to: account.id }));
    expect(() => deleteAccount(book, account.id)).toThrow(/registros vinculados/);
    expect(book.accounts).toEqual([account]);
    expect(book.transactions).toHaveLength(1);
  });

  it('elimina tarjetas independientes y archiva tarjetas con estados de cuenta', () => {
    const { book, card } = instruments();
    const unused = { ...card, ...stamp() };
    book.cards.push(unused);
    removeInstrument(book, unused.id, 'Tarjeta', false);
    expect(book.cards).toEqual([card]);

    const cycle = cycleSchema.parse({ ...stamp(), cardId: card.id, start: '2025-01-01', cut: day, due: '2025-02-15',
      statement: 1000, full: 1000, minimum: 100, official: true });
    book.cycles.push(cycle);
    expect(() => removeInstrument(book, card.id, 'Tarjeta', false)).toThrow(/registros vinculados/);
    removeInstrument(book, card.id, 'Tarjeta', true);
    expect(card.archived).toBe(true);
    expect(book.cycles).toEqual([cycle]);
  });

  it('calcula el caso de referencia usando ponderación y mantiene la liquidez indeterminada', () => {
    const book = emptyBook();
    const limits = [15000, 6000, 5000, 7000, 4500, 6000, 1500];
    const debts = [334, 4350, 4637, 7000, 400, 6000, 0];
    limits.forEach((limit, index) => {
      const { card } = instruments();
      book.cards.push({ ...card, limit: limit * 100, balance: debts[index] * 100 });
    });
    for (const [name, amount] of [['Internet', 270000], ['Agrope', 280000], ['iPhone', 250000]] as const) {
      book.commitments.push(commitmentSchema.parse({ ...stamp(), name, amount, notes: '', currency: 'MXN', kind: 'Obligación', date: '2025-02-11', frequency: 'Única',
        intervalDays: 30, status: 'Pendiente', category: '', subcategory: '', priority: 'Normal' }));
    }
    const totals = summarize(book, day);
    const obligations = events(book, day, '2025-02-28').filter(event => event.kind === 'Obligación').reduce((total, event) => total + event.amount, 0);
    expect(totals).toMatchObject({ limit: 4500000, debt: 2272100, credit: 2227900, liquidity: null });
    expect(totals.utilization?.toFixed(2)).toBe('50.49');
    expect(obligations).toBe(800000);
    expect(obligations + totals.debt).toBe(3072100);
  });

  it('aplica compras, comisiones, intereses, pagos parciales, pagos totales y saldos a favor', () => {
    const { book, card, account } = instruments();
    post(book, input('Compra', { from: card.id }));
    post(book, input('Interés', { from: card.id, amount: 123 }));
    post(book, input('Comisión', { from: card.id, amount: 400 }));
    post(book, input('Pago de tarjeta', { from: account.id, to: card.id, amount: 2000 }));
    expect(card.balance).toBe(8523);
    post(book, input('Pago de tarjeta', { from: account.id, to: card.id, amount: 8523 }));
    expect(card.balance).toBe(0);
    post(book, input('Pago de tarjeta', { from: account.id, to: card.id, amount: 1000 }));
    expect(summarize(book, day)).toMatchObject({ expense: 10523, flow: -11523, debt: 0, credit: 1001000 });
    expect(available({ ...card, balance: 1000100, holds: 100 })).toBe(-200);
    expect(summarize({ ...book, cards: [{ ...card, limit: 0 }] }, day).utilization).toBeNull();
  });

  it('transfiere sin ingresos ni gastos, revierte reembolsos y detecta duplicados', () => {
    const { book, card, account } = instruments();
    const target = { ...account, ...stamp(), name: 'Otra cuenta', opening: 0, balance: 0 };
    book.accounts.push(target);
    post(book, input('Transferencia', { from: account.id, to: target.id }));
    const purchase = post(book, input('Compra', { from: card.id, reference: 'única', category: 'Salud' }));
    expect(() => post(book, input('Compra', { from: card.id, reference: 'única' }))).toThrow(/referencia/);
    post(book, input('Reembolso', { refundId: purchase.id, amount: 10000 }));
    expect(() => post(book, input('Reembolso', { refundId: purchase.id, amount: 1 }))).toThrow(/supera/);
    expect(summarize(book, day)).toMatchObject({ income: 0, expense: 0, liquidity: 800000, debt: 0, flow: 0 });
    expect(() => post(book, input('Transferencia', { from: account.id, to: target.id, currency: 'USD' }))).toThrow(/moneda/);
  });

  it('audita saldos informados sin reclasificarlos y valida antes de modificar', () => {
    const { book, card, account } = instruments();
    saveInstrument(book, 'Tarjeta', { ...card, balance: 50000, availabilityAdjustment: -500 }, 'Banco');
    expect(book.adjustments.map(item => [item.field, item.difference])).toEqual([['Saldo', 50000], ['Crédito disponible', -50500]]);
    expect(summarize(book, day)).toMatchObject({ expense: 0, income: 0, debt: 50000 });
    expect(() => post(book, input('Pago de tarjeta', { from: account.id, to: targetId() }))).toThrow();
    expect(account.balance).toBe(800000);
  });

  it('vincula un ajuste bancario con su movimiento sin volver a aplicar el saldo', () => {
    const { book, card } = instruments();
    saveInstrument(book, 'Tarjeta', { ...card, balance: 10000 }, 'Saldo informado');
    const adjustment = book.adjustments.find(item => item.field === 'Saldo')!;
    post(book, input('Compra', { from: card.id, matchedAdjustments: [adjustment.id] }));
    expect(summarize(book, day)).toMatchObject({ debt: 10000, expense: 10000 });
    expect(() => post(book, input('Compra', { from: card.id, matchedAdjustments: [adjustment.id] }))).toThrow(/sin vincular/);
  });

  it('separa el ingreso esperado del abono efectivo y cierra obligaciones con compras', () => {
    const { book, account, card } = instruments();
    const data = { ...stamp(), date: day, notes: '', currency: 'MXN', amount: 10000, name: 'Renta', frequency: 'Mensual', intervalDays: 30, category: '', subcategory: '', priority: 'Normal' };
    const income = commitmentSchema.parse({ ...data, kind: 'Ingreso', status: 'Proyectado', instrumentId: account.id });
    const charge = commitmentSchema.parse({ ...data, ...stamp(), kind: 'Obligación', status: 'Pendiente', instrumentId: card.id });
    book.commitments.push(income, charge);
    expect(summarize(book, day).liquidity).toBe(800000);
    post(book, input('Ingreso', { commitmentId: income.id, occurrence: day, to: account.id }));
    post(book, input('Compra', { commitmentId: charge.id, occurrence: day, from: card.id, amount: 4000 }));
    expect(events(book, day, day).find(event => event.source === charge.id)?.amount).toBe(6000);
    post(book, input('Compra', { commitmentId: charge.id, occurrence: day, from: card.id, amount: 6000 }));
    expect(events(book, day, day).filter(event => event.source)).toEqual([]);
    expect(summarize(book, day)).toMatchObject({ liquidity: 810000, income: 10000, debt: 10000, expense: 10000 });
    expect(occurrence(income, 1)).toBe('2025-02-28');
    expect(occurrence(income, 2)).toBe('2025-03-31');
  });

  it('registra MSI una vez y confirma mensualidades con pagos existentes', () => {
    const { book, card, account } = instruments();
    const plan = planSchema.parse({ ...stamp(), name: 'Equipo', notes: '', cardId: card.id, currency: card.currency, original: 10001, financed: 10001,
      months: 3, purchased: day, first: '2025-02-28', annualRate: 0, transactionId: targetId() });
    createPlan(book, plan, '');
    expect(installments(plan).map(item => item.amount)).toEqual([3333, 3333, 3335]);
    const payment = post(book, input('Pago de tarjeta', { amount: 3333, from: account.id, to: card.id }));
    confirmInstallment(book, plan.id, plan.first, payment.id);
    expect(() => confirmInstallment(book, plan.id, plan.first, payment.id)).toThrow();
    expect(summarize(book, day)).toMatchObject({ debt: 6668, expense: 10001 });
  });

  it('respeta los ciclos oficiales y el simulador no paga otras tarjetas con un pago asignado', () => {
    const { book, card, account } = instruments();
    const another = { ...card, ...stamp(), balance: 90000 };
    card.balance = 120000;
    book.cards.push(another);
    const cycle = cycleSchema.parse({ ...stamp(), cardId: card.id, start: '2025-01-01', cut: day, due: '2025-02-15', statement: 120000, full: 30000, minimum: 1000, official: true });
    book.cycles.push(cycle);
    post(book, input('Pago de tarjeta', { from: account.id, to: card.id, cycleId: cycle.id, amount: 5000 }));
    expect(cyclePaid(book, cycle.id)).toBe(5000);
    expect(events(book, day, '2025-02-20').find(event => event.id === cycle.id)?.amount).toBe(25000);
    const before = JSON.stringify(book);
    const result = project(book, day, 'Base', { ...stamp(), name: 'Pago', notes: '', currency: 'MXN', kind: 'Pago de tarjeta', cardId: card.id, amount: 115000, months: 1 });
    expect(result.months[1].debt).toBe(90000);
    expect(result.months).toHaveLength(12);
    expect(JSON.stringify(book)).toBe(before);
  });

  it('redondea dinero explícitamente y calcula fechas bisiestas', () => {
    expect(parseMoney('15000.00')).toBe(1500000);
    expect(decimal(parseMoney('-0,01'))).toBe('-0.01');
    expect(() => parseMoney('1.001')).toThrow();
    expect(() => parseMoney('90071992547409.92')).toThrow();
    expect(ratioMoney(-5, 1, 2)).toBe(-3);
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths(day, 1)).toBe('2025-02-28');
  });
});
const targetId = () => crypto.randomUUID();

it('proyecta interés mensual y un último pago parcial sin usar el CAT', async () => {
  const { estimatePayoff } = await import('../services/payoff');
  const result = estimatePayoff(10000, 1200, 5100, 6);
  expect(result.months).toEqual([
    { month: 1, applied: 5100, interest: 100, balance: 5000 },
    { month: 2, applied: 5050, interest: 50, balance: 0 },
  ]);
  expect(result.payoffMonth).toBe(2);
  expect(estimatePayoff(10000, 1200, 50, 6).payoffMonth).toBeNull();
});
