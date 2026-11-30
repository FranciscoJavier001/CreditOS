import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { commit, create, db, unlock } from '../database/vault';
import { accountSchema, emptyBook, receivableSchema, stamp } from '../domain/model';
import { addDays, today } from '../domain/value';
import { exportBackup, readBackup } from '../services/backup';
import { deleteMovement, post, summarize } from '../services/ledger';
import { alerts, events, project } from '../services/planning';
import { seal } from '../services/security';
import {
  addReceivableInstallment, cancelReceivable, collectReceivable, correctReceivablePayment, createReceivable, expectedReceipts,
  grantedAmount, installmentBalances, outstandingReceivable, receivableState, rescheduleReceivableInstallment, reverseReceivablePayment,
  savePerson, unplannedAmount,
} from '../services/receivables';

const todayInBook = today('America/Mexico_City');
const date = (offset: number) => addDays(todayInBook, offset);
const datetime = (offset: number) => date(offset) + 'T18:00:00.000Z';

function setup() {
  const book = emptyBook();
  const owner = { ...stamp(), name: 'Ana', phone: '525512345678', location: 'Negocio', notes: 'Nota privada' };
  savePerson(book, owner);
  const account = accountSchema.parse({
    ...stamp(), name: 'Banco', institution: '', notes: '', color: '#112233', currency: 'MXN', archived: false,
    kind: 'Banco', availability: 'Inmediata', opening: 50_000, balance: 50_000,
  });
  book.accounts.push(account);
  const debt = receivableSchema.parse({
    ...stamp(), name: 'Cámara de seguridad con memoria', personId: owner.id, kind: 'Venta a crédito', description: 'Cámara',
    currency: 'MXN', originalCost: 90_000, price: 250_000, date: date(-30), delivery: date(-30), due: date(60), notes: '',
  });
  const payment = (amount: number, offset: number, reference = '', accountId = account.id) => ({
    id: crypto.randomUUID(), amount, receivedAt: datetime(offset), method: 'Transferencia' as const, accountId,
    reference, description: '', photo: undefined,
  });
  return { book, owner, account, debt, payment };
}

afterEach(async () => { await db.vault.clear(); });

describe('Cuentas por cobrar', () => {
  it('registra personas, conserva sus datos y permite múltiples deudas independientes', () => {
    const { book, owner, debt } = setup();
    savePerson(book, { ...owner, name: 'Ana García' });
    createReceivable(book, debt);
    const another = { ...debt, ...stamp(), name: 'Préstamo personal', kind: 'Préstamo' as const, price: 40_000 };
    createReceivable(book, another);
    expect(book.people).toHaveLength(1);
    expect(book.people[0].name).toBe('Ana García');
    expect(book.receivables.map(item => item.personId)).toEqual([owner.id, owner.id]);
    expect(outstandingReceivable(book, another)).toBe(40_000);
    expect(() => createReceivable(book, { ...another, ...stamp(), personId: crypto.randomUUID() })).toThrow(/persona/);
  });

  it('liquida la cámara de 2,500 con anticipo de 1,230 y cuotas de 100, 456 y 714', () => {
    const { book, debt, payment, account } = setup();
    createReceivable(book, debt, payment(123_000, -30));
    expect(grantedAmount(book, debt)).toBe(127_000);
    expect(outstandingReceivable(book, debt)).toBe(127_000);
    expect(unplannedAmount(book, debt)).toBe(127_000);
    for (const [offset, amount] of [[-27, 10_000], [-20, 45_600], [-13, 71_400]]) {
      addReceivableInstallment(book, debt.id, { date: date(offset), amount, notes: '' });
    }
    expect(unplannedAmount(book, debt)).toBe(0);
    expect(receivableState(book, debt, todayInBook)).toBe('Vencida');
    for (const [amount, offset, remaining] of [[10_000, -27, 117_000], [45_600, -20, 71_400], [71_400, -13, 0]]) {
      collectReceivable(book, debt.id, payment(amount, offset));
      expect(outstandingReceivable(book, debt)).toBe(remaining);
    }
    expect(installmentBalances(book, debt).map(item => item.pending)).toEqual([0, 0, 0]);
    expect(receivableState(book, debt, todayInBook)).toBe('Liquidada');
    expect(account.balance).toBe(300_000);
    expect(book.transactions).toHaveLength(4);
    expect(book.transactions.every(item => item.kind === 'Cobro' && item.income === 0)).toBe(true);
    expect(alerts(book, todayInBook).some(item => item.rule === 'Deudas liquidadas')).toBe(true);
  });

  it('acepta abonos anticipados, tardíos y parciales y respeta una cuota seleccionada', () => {
    const { book, debt, payment } = setup();
    createReceivable(book, debt);
    addReceivableInstallment(book, debt.id, { date: date(-3), amount: 25_000, notes: '' });
    addReceivableInstallment(book, debt.id, { date: date(4), amount: 30_000, notes: '' });
    const [first, second] = installmentBalances(book, debt);
    collectReceivable(book, debt.id, { ...payment(5_000, -1, 'A'), installmentId: second.id });
    expect(installmentBalances(book, debt).map(item => item.received)).toEqual([0, 5_000]);
    collectReceivable(book, debt.id, payment(7_000, -1, 'B'));
    expect(installmentBalances(book, debt).map(item => item.received)).toEqual([7_000, 5_000]);
    expect(alerts(book, todayInBook).some(item => item.rule === 'Cobros atrasados')).toBe(true);
    const applied = book.receivablePayments[1].allocations[0];
    rescheduleReceivableInstallment(book, debt.id, first.id, date(2), 'Nueva fecha');
    expect(book.receivablePayments[1].allocations[0]).toEqual(applied);
    expect(book.receivableAudit.at(-1)).toMatchObject({ kind: 'Reprogramación', previousDate: date(-3), expectedDate: date(2) });
    expect(receivableState(book, debt, todayInBook)).toBe('Próxima a vencer');
    book.settings.receivableAlertDays = 1;
    expect(alerts(book, todayInBook).some(item => item.rule === 'Cobros próximos')).toBe(false);
  });

  it('rechaza cobros duplicados, excedentes y cuentas ajenas a la moneda sin tocar saldos', () => {
    const { book, debt, account, payment } = setup();
    expect(() => createReceivable(book, debt, payment(260_000, -1))).toThrow(/supera/);
    expect(book.receivables).toHaveLength(0);
    createReceivable(book, debt);
    const receipt = payment(10_000, -1, 'REF-1');
    collectReceivable(book, debt.id, receipt);
    expect(() => collectReceivable(book, debt.id, receipt)).toThrow(/registrado/);
    expect(() => collectReceivable(book, debt.id, payment(10_000, -1, 'REF-1'))).toThrow(/registrado/);
    expect(() => collectReceivable(book, debt.id, payment(240_001, -1))).toThrow(/supera/);
    expect(() => collectReceivable(book, debt.id, payment(100, -1, '', crypto.randomUUID()))).toThrow(/cuenta/);
    expect(() => deleteMovement(book, book.transactions[0].id)).toThrow(/Deudas/);
    expect(account.balance).toBe(60_000);
    expect(book.receivablePayments).toHaveLength(1);
    collectReceivable(book, debt.id, payment(2_000, -1));
    expect(() => collectReceivable(book, debt.id, payment(2_000, -1))).toThrow(/registrado/);
    collectReceivable(book, debt.id, payment(2_000, -1, 'Pago separado'));
    expect(book.receivablePayments).toHaveLength(3);
  });

  it('revierte y corrige cobros sin borrar el historial ni desincronizar la cuenta', () => {
    const { book, debt, payment } = setup();
    createReceivable(book, debt);
    addReceivableInstallment(book, debt.id, { date: date(3), amount: 250_000, notes: '' });
    const receipt = payment(12_000, -1, 'X');
    collectReceivable(book, debt.id, receipt);
    const corrected = payment(10_000, -1, 'X');
    expect(() => correctReceivablePayment(book, debt.id, receipt.id, 'Error', payment(300_000, -1))).toThrow(/supera/);
    expect(book.accounts[0].balance).toBe(62_000);
    expect(book.receivablePayments).toHaveLength(1);
    correctReceivablePayment(book, debt.id, receipt.id, 'Monto incorrecto', corrected);
    expect(book.receivablePayments[1]).toMatchObject({ kind: 'Reversión', reverses: receipt.id, description: 'Monto incorrecto' });
    expect(book.accounts[0].balance).toBe(60_000);
    expect(outstandingReceivable(book, debt)).toBe(240_000);
    expect(installmentBalances(book, debt)[0].received).toBe(10_000);
    reverseReceivablePayment(book, debt.id, corrected.id, 'Cobro anulado');
    expect(() => reverseReceivablePayment(book, debt.id, corrected.id, 'Otra vez')).toThrow(/revirtió/);
    expect(book.accounts[0].balance).toBe(50_000);
    expect(installmentBalances(book, debt)[0].received).toBe(0);
    expect(outstandingReceivable(book, debt)).toBe(250_000);
    cancelReceivable(book, debt.id, 'Acuerdo cancelado');
    expect(receivableState(book, book.receivables[0], todayInBook)).toBe('Cancelada');
    expect(book.receivablePayments).toHaveLength(4);
    expect(book.receivableAudit.at(-1)?.description).toBe('Acuerdo cancelado');
  });

  it('separa patrimonio, dinero disponible y cobros esperados sin duplicar una compra vinculada', () => {
    const { book, debt, payment, account } = setup();
    const purchase = post(book, {
      id: crypto.randomUUID(), kind: 'Gasto', name: 'Cámara', amount: 9_000, currency: 'MXN', date: date(-30),
      from: account.id, category: '', project: '', notes: '', reference: '',
    });
    createReceivable(book, { ...debt, kind: 'Préstamo', purchaseId: purchase.id }, payment(100_000, -30));
    expect(book.transactions).toHaveLength(2);
    expect(() => deleteMovement(book, purchase.id)).toThrow(/vinculado/);
    addReceivableInstallment(book, debt.id, { date: date(3), amount: 150_000, notes: '' });
    const totals = summarize(book, todayInBook);
    expect(totals).toMatchObject({ liquidity: 141_000, worth: 291_000, receivables: 150_000 });
    expect(events(book, todayInBook, date(4))).toContainEqual(expect.objectContaining({ kind: 'Cobro esperado', cash: 150_000 }));
    expect(project(book, todayInBook, 'Base', undefined, 7).months.at(-1)?.liquidity).toBe(291_000);
    collectReceivable(book, debt.id, payment(50_000, -1));
    expect(summarize(book, todayInBook)).toMatchObject({ liquidity: 191_000, worth: 291_000, receivables: 100_000, income: 0 });
    expect(expectedReceipts(book, debt).map(item => item.pending)).toEqual([100_000]);
    expect(project(book, todayInBook, 'Base', undefined, 7).months.at(-1)?.liquidity).toBe(291_000);
  });

  it('persiste el historial cifrado en IndexedDB y lo restaura de ambos tipos de respaldo', async () => {
    const { book, debt, payment } = setup();
    const session = await create('personal', '123456', book);
    createReceivable(book, debt, payment(30_000, -15));
    addReceivableInstallment(book, debt.id, { date: date(4), amount: 220_000, notes: '' });
    collectReceivable(book, debt.id, payment(10_000, -1));
    await commit(session, book);
    db.close();
    await db.open();
    const reopened = await unlock('personal', '123456');
    expect(reopened.book.receivablePayments).toHaveLength(2);
    expect(reopened.book.receivableAudit).toHaveLength(3);
    expect(reopened.book.receivableInstallments).toHaveLength(1);
    expect(reopened.book.accounts[0].balance).toBe(90_000);
    expect(JSON.stringify(await db.vault.get('personal'))).not.toContain('Nota privada');
    for (const secret of [undefined, '654321']) {
      expect(await readBackup(await exportBackup(reopened.book, secret), secret ?? '')).toEqual(reopened.book);
    }
    const broken = structuredClone(book);
    broken.receivablePayments[0].transactionId = crypto.randomUUID();
    await expect(readBackup(await exportBackup(broken), '')).rejects.toThrow(/cobro inválidas/);
  }, 20_000);

  it('carga un libro cifrado anterior y verifica su respaldo original antes de añadir valores por defecto', async () => {
    const { book } = setup();
    const session = await create('personal', '123456', book);
    const legacy: Record<string, unknown> = { ...book };
    for (const key of ['people', 'receivables', 'receivableInstallments', 'receivablePayments', 'receivableAudit']) delete legacy[key];
    const settings: Record<string, unknown> = { ...book.settings };
    delete settings.receivableAlertDays;
    legacy.settings = settings;
    const row = (await db.vault.get('personal'))!;
    row.payload = await seal(session.key, legacy, 'creditos:vault:1:personal:1');
    await db.vault.put(row);
    const migrated = await unlock('personal', '123456');
    expect(migrated.book).toMatchObject({ people: [], receivables: [], accounts: book.accounts, settings: { receivableAlertDays: 7 } });
    const oldBackup = await exportBackup(legacy as typeof book);
    expect(await readBackup(oldBackup, '')).toEqual(migrated.book);
  });
});
