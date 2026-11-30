import { receivableAsset } from './receivables';
import { accountSchema, cardSchema, stamp, transactionSchema, type Account, type Book, type CreditCard, type Transaction, type TransactionEntry } from '../domain/model';
import { occurrence, occurrenceIndex } from '../domain/recurrence';
import { safe, sum, today } from '../domain/value';

export const available = (card: CreditCard) => sum([card.limit, -card.balance, -card.holds, card.availabilityAdjustment]);
export const outstanding = (card: CreditCard) => Math.max(0, card.balance);
export const cardCredit = (card: CreditCard) => Math.max(0, -card.balance);
export const cyclePaid = (book: Book, id: string) => sum(book.transactions.filter(t => t.cycleId === id).map(t => t.amount));

export function saveInstrument(book: Book, kind: 'Cuenta' | 'Tarjeta', input: Account | CreditCard, reason: string) {
  const update = (records: (Account | CreditCard)[], next: Account | CreditCard) => {
    const index = records.findIndex(item => item.id === next.id);
    if (index < 0) { records.push(next); return; }
    const previous = records[index];
    if (previous.currency !== next.currency) throw new Error('La moneda de un instrumento existente es fija.');
    const record = (field: string, from: number, to: number) => {
      if (from === to) return;
      book.adjustments.push({ ...stamp(), instrumentId: next.id, field, previous: from, next: to, difference: sum([to, -from]), reason });
    };
    record('Saldo', previous.balance, next.balance);
    if ('limit' in previous && 'limit' in next) {
      record('Límite', previous.limit, next.limit);
      record('Crédito disponible', available(previous), available(next));
      record('Autorizaciones', previous.holds, next.holds);
    }
    records[index] = next;
  };
  if (kind === 'Cuenta') update(book.accounts, accountSchema.parse(input));
  else update(book.cards, cardSchema.parse(input));
}

export function instrumentHasLinks(book: Book, id: string) {
  return book.transactions.some(transaction => transaction.entries.some(entry => entry.instrumentId === id)) ||
    book.adjustments.some(adjustment => adjustment.instrumentId === id) ||
    book.commitments.some(commitment => commitment.instrumentId === id) ||
    book.budgets.some(budget => budget.instrumentId === id) ||
    book.cycles.some(cycle => cycle.cardId === id) ||
    book.plans.some(plan => plan.cardId === id) ||
    book.scenarios.some(scenario => scenario.cardId === id);
}

export function deleteAccount(book: Book, id: string) {
  if (instrumentHasLinks(book, id)) throw new Error('La cuenta tiene registros vinculados. Puedes archivarla desde Estado.');
  book.accounts = book.accounts.filter(account => account.id !== id);
}

export function removeInstrument(book: Book, id: string, kind: 'Cuenta' | 'Tarjeta', archive: boolean) {
  const record = (kind === 'Cuenta' ? book.accounts : book.cards).find(item => item.id === id);
  if (!record) throw new Error('El registro ya no está disponible.');
  if (archive) {
    record.archived = true;
    record.updatedAt = new Date().toISOString();
    return;
  }
  if (kind === 'Cuenta') {
    deleteAccount(book, id);
    return;
  }
  if (instrumentHasLinks(book, id)) throw new Error('La tarjeta tiene registros vinculados. Puedes archivarla para conservarlos.');
  book.cards = book.cards.filter(card => card.id !== id);
}

type PostInput = Pick<Transaction, 'id' | 'name' | 'kind' | 'amount' | 'currency' | 'date' | 'category' | 'project' | 'reference' | 'notes' | 'commitmentId' | 'occurrence' | 'cycleId' | 'refundId'> & {
  from?: string; to?: string; matchedAdjustments?: string[];
};

export function post(book: Book, input: PostInput) {
  if (input.kind === 'Cobro' || input.kind === 'Reversión de cobro') throw new Error('Registra los cobros desde Deudas.');
  if (book.transactions.some(t => t.id === input.id || (input.reference && t.currency === input.currency && t.reference === input.reference))) {
    throw new Error('Ya existe un movimiento con esta referencia.');
  }
  if (input.date > today(book.settings.timezone)) throw new Error('Usa un compromiso para registrar operaciones futuras.');
  const commitment = input.commitmentId ? book.commitments.find(item => item.id === input.commitmentId) : undefined;
  const cycle = input.cycleId && book.cycles.find(item => item.id === input.cycleId);
  if (input.cycleId && (!cycle || input.kind !== 'Pago de tarjeta' || cycle.cardId !== input.to)) throw new Error('El ciclo no corresponde al pago.');
  if (input.commitmentId && (!commitment || commitment.currency !== input.currency ||
      ['Pagado', 'Recibido', 'Cancelado'].includes(commitment.status) || !input.occurrence ||
      (commitment.kind === 'Ingreso' ? input.kind !== 'Ingreso' : !['Compra', 'Gasto'].includes(input.kind)) ||
      (commitment.instrumentId && commitment.instrumentId !== (commitment.kind === 'Ingreso' ? input.to : input.from)))) {
    throw new Error('El movimiento no corresponde al compromiso.');
  }
  if (commitment && occurrence(commitment, occurrenceIndex(commitment, input.occurrence!)) !== input.occurrence) throw new Error('La fecha no corresponde a una ocurrencia del compromiso.');
  if (commitment && input.amount > sum([commitment.amount, -settled(book, commitment.id, input.occurrence!)])) throw new Error('El importe supera el pendiente de esta fecha.');
  if ((!Number.isSafeInteger(input.amount) || input.amount <= 0) && input.kind !== 'Ajuste') throw new Error('El importe debe ser positivo.');
  const entries: TransactionEntry[] = [];
  const get = (key: string | undefined, expected?: TransactionEntry['kind']) => {
    const account = book.accounts.find(item => item.id === key && !item.archived);
    const card = book.cards.find(item => item.id === key && !item.archived);
    const kind = account ? 'Cuenta' : 'Tarjeta';
    const item = account ?? card;
    if (!item || item.currency !== input.currency || (expected && expected !== kind)) throw new Error('Selecciona un instrumento activo en la moneda del movimiento.');
    return { item, kind } as const;
  };
  const write = (key: string | undefined, delta: number, expected?: TransactionEntry['kind']) => {
    const { item, kind } = get(key, expected);
    entries.push({ instrumentId: item.id, kind, delta });
  };
  const debit = () => write(input.from, get(input.from).kind === 'Cuenta' ? -input.amount : input.amount);
  let income = 0;
  let expense = 0;
  switch (input.kind) {
    case 'Ingreso': write(input.to, input.amount, 'Cuenta'); income = input.amount; break;
    case 'Gasto': write(input.from, -input.amount, 'Cuenta'); expense = input.amount; break;
    case 'Compra':
    case 'Compra a MSI': write(input.from, input.amount, 'Tarjeta'); expense = input.amount; break;
    case 'Comisión':
    case 'Interés': debit(); expense = input.amount; break;
    case 'Pago de tarjeta': write(input.from, -input.amount, 'Cuenta'); write(input.to, -input.amount, 'Tarjeta'); break;
    case 'Transferencia':
      if (input.from === input.to) throw new Error('El origen y el destino deben ser diferentes.');
      write(input.from, -input.amount, 'Cuenta'); write(input.to, input.amount, 'Cuenta'); break;
    case 'Disposición': write(input.from, input.amount, 'Tarjeta'); write(input.to, input.amount, 'Cuenta'); break;
    case 'Cashback': write(input.to, get(input.to).kind === 'Cuenta' ? input.amount : -input.amount); income = input.amount; break;
    case 'Ajuste': write(input.to, input.amount); break;
    case 'Reembolso': {
      const original = book.transactions.find(t => t.id === input.refundId && t.expense > 0 && t.currency === input.currency);
      if (!original || original.entries.length !== 1 || original.kind === 'Compra a MSI' || input.date < original.date) throw new Error('Selecciona un gasto original elegible.');
      const refunded = sum(book.transactions.filter(t => t.refundId === original.id).map(t => t.amount));
      if (input.amount > sum([original.expense, -refunded])) throw new Error('El reembolso supera el importe pendiente.');
      const entry = original.entries[0];
      write(entry.instrumentId, entry.delta > 0 ? -input.amount : input.amount, entry.kind);
      expense = -input.amount;
      input = { ...input, category: original.category, project: original.project };
      break;
    }
  }
  const selected = input.matchedAdjustments ?? [];
  if (new Set(selected).size !== selected.length || (input.kind === 'Ajuste' && selected.length)) throw new Error('Selecciona ajustes distintos para una operación existente.');
  const covered = new Set<string>();
  for (const id of selected) {
    const adjustment = book.adjustments.find(item => item.id === id && item.field === 'Saldo');
    const entry = entries.find(item => item.instrumentId === adjustment?.instrumentId);
    if (!adjustment || !entry || adjustment.difference !== entry.delta || covered.has(entry.instrumentId) ||
      book.transactions.some(transaction => transaction.matchedAdjustments.includes(id))) {
      throw new Error('El ajuste debe coincidir con el instrumento y el cambio de saldo, y estar sin vincular.');
    }
    covered.add(entry.instrumentId);
  }
  const posting = transactionSchema.parse({ ...stamp(), ...input, amount: Math.abs(input.amount), entries, income, expense, reconciled: selected.length === entries.length });
  const updates = entries.filter(entry => !covered.has(entry.instrumentId)).map(entry => {
    const { item } = get(entry.instrumentId, entry.kind);
    return { item, balance: sum([item.balance, entry.delta]) };
  });
  for (const { item, balance } of updates) {
    if (input.kind === 'Ajuste') book.adjustments.push({ ...stamp(), instrumentId: item.id, field: 'Saldo', previous: item.balance, next: balance, difference: safe(balance - item.balance), reason: input.notes });
    item.balance = balance;
    item.updatedAt = posting.updatedAt;
  }
  book.transactions.push(posting);
  if (commitment?.frequency === 'Única' && settled(book, commitment.id, input.occurrence!) === commitment.amount) {
    commitment.status = commitment.kind === 'Ingreso' ? 'Recibido' : 'Pagado';
    commitment.updatedAt = posting.updatedAt;
  }
  return posting;
}

export function deleteMovement(book: Book, id: string) {
  const movement = book.transactions.find(item => item.id === id);
  if (!movement) return;
  if (movement.kind === 'Cobro' || movement.kind === 'Reversión de cobro') throw new Error('Corrige este cobro desde Deudas.');
  if (book.receivables.some(debt => debt.purchaseId === id)) throw new Error('El movimiento está vinculado a una cuenta por cobrar.');
  if (book.transactions.some(item => item.refundId === id)) {
    throw new Error('Elimina primero los reembolsos vinculados a este movimiento.');
  }

  const covered = new Set(book.adjustments.filter(item => movement.matchedAdjustments.includes(item.id)).map(item => item.instrumentId));
  const updatedAt = new Date().toISOString();
  const balances = movement.entries.filter(entry => !covered.has(entry.instrumentId)).map(entry => {
    const items = entry.kind === 'Cuenta' ? book.accounts : book.cards;
    const item = items.find(record => record.id === entry.instrumentId);
    if (!item) throw new Error('El instrumento del movimiento ya no está disponible.');
    return { item, balance: sum([item.balance, -entry.delta]) };
  });

  for (const { item, balance } of balances) {
    item.balance = balance;
    item.updatedAt = updatedAt;
  }
  book.transactions = book.transactions.filter(item => item.id !== id);
  book.plans = book.plans.filter(plan => plan.transactionId !== id);
  for (const plan of book.plans) {
    if (plan.confirmed.some(link => link.paymentId === id)) {
      plan.confirmed = plan.confirmed.filter(link => link.paymentId !== id);
      plan.updatedAt = updatedAt;
    }
  }
  const commitment = book.commitments.find(item => item.id === movement.commitmentId);
  if (commitment?.frequency === 'Única' && movement.occurrence === commitment.date &&
      ['Pagado', 'Recibido'].includes(commitment.status) && settled(book, commitment.id, commitment.date) < commitment.amount) {
    commitment.status = commitment.kind === 'Ingreso' ? 'Confirmado' : 'Pendiente';
    commitment.updatedAt = updatedAt;
  }
}

export function settled(book: Book, id: string, occurrence: string) {
  return sum(book.transactions.filter(t => t.commitmentId === id && t.occurrence === occurrence).map(t => t.amount));
}

export function summarize(book: Book, date: string) {
  const currency = book.settings.currency;
  const cards = book.cards.filter(card => card.currency === currency);
  const accounts = book.accounts.filter(account => account.currency === currency);
  const immediate = accounts.filter(account => account.availability === 'Inmediata');
  const assets = book.assets.filter(asset => asset.currency === currency);
  const period = book.transactions.filter(t => t.currency === currency && t.date <= date && t.date.startsWith(date.slice(0, 7)));
  const limit = sum(cards.filter(card => !card.archived).map(card => card.limit));
  const debt = sum(cards.map(outstanding));
  const income = sum(period.map(t => t.income));
  const expense = sum(period.map(t => t.expense));
  const receivables = receivableAsset(book, currency, date);
  const cashAccounts = new Set(immediate.map(account => account.id));
  const flow = sum(period.flatMap(transaction => transaction.kind === 'Ajuste' ? [] : transaction.entries
    .filter(entry => entry.kind === 'Cuenta' && cashAccounts.has(entry.instrumentId)).map(entry => entry.delta)));
  return {
    liquidity: immediate.some(account => !account.archived) ? sum(immediate.filter(account => !account.archived).map(account => account.balance)) : null,
    receivables,
    worth: accounts.length || cards.length || assets.length || receivables ? sum([receivables, ...accounts.map(a => a.balance), ...cards.map(c => -c.balance), ...assets.map(a => a.kind === 'Pasivo' ? -a.value : a.value)]) : null,
    limit, debt, credit: sum(cards.filter(card => !card.archived).map(available)),
    utilization: limit ? sum(cards.filter(card => !card.archived).map(outstanding)) / limit * 100 : null,
    income, expense, flow, totalDebt: sum([debt, ...assets.filter(a => a.kind === 'Pasivo').map(a => a.value)]),
  };
}
