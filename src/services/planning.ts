import { expectedReceipts, paidAmount, paymentsFor, receivableState } from './receivables';
import { occurrence, occurrenceIndex } from '../domain/recurrence';
import { stamp, type Book, type InstallmentPlan, type SimulationScenario } from '../domain/model';
import { addDays, addMonths, dayDifference, monthEnd, monthStart, ratioMoney, sum } from '../domain/value';
import { available, cyclePaid, outstanding, post, settled, summarize } from './ledger';

export type Event = { id: string; name: string; date: string; amount: number; kind: string; estimated: boolean; source?: string; cardId?: string; cash: number; debt: number };

export function installments(plan: InstallmentPlan) {
  const regular = Math.floor(plan.financed / plan.months);
  return Array.from({ length: plan.months }, (_, index) => ({
    date: addMonths(plan.first, index),
    amount: index === plan.months - 1 ? plan.financed - regular * index : regular,
  }));
}

export function confirmInstallment(book: Book, planId: string, installment: string, paymentId: string) {
  const plan = book.plans.find(item => item.id === planId);
  const target = plan && installments(plan).find(item => item.date === installment);
  const payment = book.transactions.find(transaction => transaction.id === paymentId && transaction.kind === 'Pago de tarjeta' &&
    transaction.entries.some(entry => entry.kind === 'Tarjeta' && entry.instrumentId === plan?.cardId));
  if (!plan || !target || !payment || plan.confirmed.some(item => item.installment === installment)) throw new Error('Selecciona una mensualidad pendiente y un pago de la tarjeta.');
  const allocated = sum(book.plans.flatMap(item => item.confirmed.filter(link => link.paymentId === paymentId)
    .map(link => installments(item).find(part => part.date === link.installment)?.amount ?? 0)));
  if (sum([allocated, target.amount]) > payment.amount) throw new Error('El pago no cubre el cargo y las mensualidades ya asignadas.');
  plan.confirmed.push({ installment, paymentId });
  plan.updatedAt = new Date().toISOString();
}

export function createPlan(book: Book, plan: InstallmentPlan, category: string) {
  const { cardId, original, currency, purchased, name, notes, transactionId } = plan;
  if (plan.first < purchased || plan.financed < original) throw new Error('Verifica el primer cargo y el importe financiado.');
  post(book, { id: transactionId, name, notes, amount: plan.financed, currency, date: purchased, kind: 'Compra a MSI', from: cardId, category, project: '', reference: '' });
  book.plans.push(plan);
}

export function events(book: Book, from: string, to: string, asOf = from) {
  const currency = book.settings.currency;
  const result: Event[] = [];
  const append = (event: Event) => { if (event.date >= from && event.date <= to) result.push(event); };
  for (const item of book.commitments) {
    if (item.currency !== currency || ['Pagado', 'Recibido', 'Cancelado'].includes(item.status)) continue;
    const first = occurrenceIndex(item, from);
    for (let index = first; ; index++) {
      const date = occurrence(item, index);
      if (!date || date > to) break;
      if (date < from) continue;
      const amount = Math.max(0, sum([item.amount, -settled(book, item.id, date)]));
      if (!amount) continue;
      const card = book.cards.find(card => card.id === item.instrumentId);
      const account = book.accounts.find(account => account.id === item.instrumentId);
      const cash = card || (account && account.availability !== 'Inmediata') ? 0 : item.kind === 'Ingreso' ? amount : -amount;
      append({ id: item.id + date, source: item.id, cardId: card?.id, name: item.name, date, amount, kind: item.kind, estimated: !['Confirmado', 'Programado'].includes(item.status), cash, debt: card && item.kind !== 'Ingreso' ? amount : 0 });
    }
  }
  for (const card of book.cards.filter(card => card.currency === currency)) {
    const cycles = book.cycles.filter(cycle => cycle.cardId === card.id);
    for (const cycle of cycles) {
      const amount = Math.max(0, sum([cycle.full, -cyclePaid(book, cycle.id)]));
      append({ id: cycle.id + 'c', name: card.name, date: cycle.cut, amount: cycle.statement, kind: 'Corte', estimated: !cycle.official, cash: 0, debt: 0 });
      if (amount) append({ id: cycle.id, cardId: card.id, name: card.name, date: cycle.due, amount, kind: 'Pago de tarjeta', estimated: !cycle.official, cash: -amount, debt: -amount });
    }
    if (!card.archived) for (let offset = 0, month = addMonths(monthStart(from), -1); month <= to; month = addMonths(monthStart(from), ++offset - 1)) {
      const cut = addMonths(month, 0, card.cutDay);
      if (!cycles.some(cycle => cycle.cut.startsWith(month.slice(0, 7)))) {
        append({ id: card.id + cut, name: card.name, date: cut, amount: 0, kind: 'Corte', estimated: true, cash: 0, debt: 0 });
        const sameMonth = addMonths(cut, 0, card.dueDay);
        const due = sameMonth > cut ? sameMonth : addMonths(cut, 1, card.dueDay);
        if (!cycles.some(cycle => cycle.due === due)) append({ id: card.id + due, name: card.name, date: due, amount: 0, kind: 'Vencimiento estimado', estimated: true, cash: 0, debt: 0 });
      }
    }
    const covered = new Set(cycles.filter(cycle => cycle.official && cycle.due >= asOf).map(cycle => cycle.due.slice(0, 7)));
    for (const plan of book.plans.filter(plan => plan.cardId === card.id)) {
      for (const payment of installments(plan)) {
        const confirmed = plan.confirmed.some(item => item.installment === payment.date);
        const projected = !confirmed && !covered.has(payment.date.slice(0, 7));
        append({ ...payment, id: plan.id + payment.date, cardId: card.id, name: plan.name,
          kind: confirmed ? 'Mensualidad pagada' : 'Mensualidad', estimated: !confirmed, cash: projected ? -payment.amount : 0, debt: projected ? -payment.amount : 0 });
      }
    }
  }
  for (const debt of book.receivables.filter(item => item.currency === currency)) {
    const person = book.people.find(item => item.id === debt.personId);
    for (const receipt of expectedReceipts(book, debt)) append({
      id: receipt.id, source: debt.id, name: person ? `${debt.name} · ${person.name}` : debt.name,
      date: receipt.date, amount: receipt.pending, kind: 'Cobro esperado', estimated: true, cash: receipt.pending, debt: 0,
    });
  }
  for (const goal of book.goals.filter(goal => goal.currency === currency)) {
    append({ id: goal.id, name: goal.name, date: goal.date, amount: goalRemaining(book, goal.id), kind: 'Objetivo', estimated: true, cash: book.settings.goalReserves ? -goalRemaining(book, goal.id) : 0, debt: 0 });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export function budgetProgress(book: Book, budget: Book['budgets'][number], date: string) {
  const spent = sum(book.transactions.filter(t => t.currency === budget.currency && t.date >= budget.start && t.date <= budget.end && t.date <= date &&
    (!budget.category || t.category === budget.category) && (!budget.project || t.project === budget.project) &&
    (!budget.instrumentId || t.entries.some(entry => entry.instrumentId === budget.instrumentId))).map(t => t.expense));
  const elapsed = Math.max(1, Math.min(dayDifference(budget.start, date) + 1, dayDifference(budget.start, budget.end) + 1));
  return { spent, remaining: sum([budget.amount, -spent]), percent: spent / budget.amount * 100, pace: ratioMoney(spent, 1, elapsed), forecast: ratioMoney(spent, dayDifference(budget.start, budget.end) + 1, elapsed) };
}

export function goalRemaining(book: Book, id: string) {
  const goal = book.goals.find(item => item.id === id);
  return goal ? Math.max(0, sum([goal.target, ...goal.contributions.map(item => -item.amount)])) : 0;
}

export type ProjectionMode = 'Conservador' | 'Base' | 'Optimista';
export function project(book: Book, date: string, mode: ProjectionMode, scenario?: SimulationScenario, days?: number) {
  const initial = summarize(book, date);
  const cards = book.cards.filter(card => card.currency === book.settings.currency);
  const balances = new Map(cards.map(card => [card.id, card.balance]));
  const [lowIncome, highExpense, highIncome, lowExpense] = book.settings.assumptions;
  const incomeFactor = mode === 'Conservador' ? lowIncome : mode === 'Optimista' ? highIncome : book.settings.baseline[0];
  const expenseFactor = mode === 'Conservador' ? highExpense : mode === 'Optimista' ? lowExpense : book.settings.baseline[1];
  let liquidity = initial.liquidity;
  let limit = initial.limit;
  let addedCredit = 0;
  let worth = initial.worth;
  let monthlyCash = -book.settings.investmentMonthly;
  let msi = 0;
  let simulatedPayment = 0;
  let scenarioCard: string | undefined;
  const cash = (delta: number) => { if (liquidity !== null) liquidity = sum([liquidity, delta]); };
  const net = (delta: number) => { if (worth !== null) worth = sum([worth, delta]); };
  const changeDebt = (id: string, delta: number) => balances.set(id, sum([balances.get(id) ?? 0, delta]));
  const credit = () => sum([addedCredit, ...cards.filter(card => !card.archived).map(card => available({ ...card, balance: balances.get(card.id)! }))]);
  const debt = () => sum([...balances.values()].map(balance => Math.max(0, balance)));
  if (scenario) {
    if (scenario.currency !== book.settings.currency) throw new Error('Selecciona la moneda del escenario.');
    const card = cards.find(card => !card.archived && card.id === scenario.cardId);
    const amount = scenario.amount;
    const borrow = () => { if (!card) throw new Error('Selecciona una tarjeta activa.'); changeDebt(card.id, amount); net(-amount); scenarioCard = card.id; };
    switch (scenario.kind) {
      case 'Compra en efectivo': cash(-amount); net(-amount); break;
      case 'Compra con tarjeta': borrow(); break;
      case 'Compra a MSI': borrow(); msi = amount; break;
      case 'Pago de tarjeta':
        if (!card) throw new Error('Selecciona una tarjeta activa.');
        changeDebt(card.id, -amount); cash(-amount); simulatedPayment = Math.min(outstanding(card), amount); scenarioCard = card.id; break;
      case 'Nueva tarjeta': limit = sum([limit, amount]); addedCredit = amount; break;
      case 'Liquidar tarjetas':
        cash(-debt());
        for (const card of cards) changeDebt(card.id, -outstanding(card));
        break;
      case 'Cambio mensual de ingresos':
      case 'Reducir gasto mensual': monthlyCash = sum([monthlyCash, amount]); break;
      case 'Inversión mensual': monthlyCash = sum([monthlyCash, -amount]); break;
    }
  }
  const activeDebt = sum(cards.filter(card => !card.archived).map(card => Math.max(0, balances.get(card.id)!)));
  const starting = { liquidity, debt: debt(), limit, credit: credit(), worth, utilization: limit ? activeDebt / limit * 100 : null,
    monthlyCommitment: scenario && msi ? Math.floor(msi / scenario.months) : 0 };
  const endDate = days ? addDays(date, days) : monthEnd(addMonths(date, 11));
  const schedule = events(book, addDays(date, -365), endDate, date).flatMap(event => {
    if (event.date >= date) return [event];
    return event.cash < 0 && event.kind !== 'Objetivo' ? [{ ...event, date }] : [];
  });
  let minimum = liquidity;
  const budgetBalances = new Map(book.budgets.map(item => [item.id, Math.max(0, budgetProgress(book, item, date).remaining)]));
  const months = Array.from({ length: days ? (Number(endDate.slice(0, 4)) - Number(date.slice(0, 4))) * 12 + Number(endDate.slice(5, 7)) - Number(date.slice(5, 7)) + 1 : 12 }, (_, index) => {
    const month = monthStart(addMonths(date, index));
    const scheduled = schedule.filter(event => event.date.startsWith(month.slice(0, 7)));
    const firstDay = index ? month : date;
    const lastDay = [monthEnd(month), endDate].sort()[0];
    let flow = days ? ratioMoney(monthlyCash, dayDifference(firstDay, lastDay) + 1, Number(monthEnd(month).slice(8))) : monthlyCash;
    let commitments = Math.max(0, -flow);
    const budgetGroups = new Map<string, number>();
    for (const budget of book.budgets.filter(budget => budget.currency === book.settings.currency && budget.start <= lastDay && budget.end >= firstDay)) {
      const key = [budget.category, budget.project, budget.instrumentId].join('|');
      const first = [firstDay, budget.start].sort().at(-1)!;
      const end = [lastDay, budget.end].sort()[0];
      const allocated = ratioMoney(budget.amount, dayDifference(first, end) + 1, dayDifference(budget.start, budget.end) + 1);
      const remaining = budgetBalances.get(budget.id)!;
      const reserved = Math.min(remaining, allocated);
      budgetBalances.set(budget.id, sum([remaining, -reserved]));
      budgetGroups.set(key, Math.max(budgetGroups.get(key) ?? 0, reserved));
    }
    let nonCardExpenses = 0;
    for (const event of scheduled) {
      let actualCash = event.cash;
      if (event.cardId && event.debt) {
        if (event.debt < 0) {
          let requested = -event.debt;
          if (event.cardId === scenarioCard && simulatedPayment && event.kind === 'Pago de tarjeta') {
            const covered = Math.min(requested, simulatedPayment);
            requested -= covered;
            simulatedPayment -= covered;
          }
          const reduction = Math.min(Math.max(0, balances.get(event.cardId) ?? 0), requested);
          changeDebt(event.cardId, -reduction);
          actualCash = -reduction;
        } else {
          changeDebt(event.cardId, ratioMoney(event.debt, expenseFactor, 100));
        }
      } else if (actualCash && event.kind !== 'Objetivo') {
        actualCash = ratioMoney(actualCash, actualCash > 0 ? incomeFactor : expenseFactor, 100);
        if (actualCash < 0) nonCardExpenses = sum([nonCardExpenses, -actualCash]);
      }
      if (actualCash < 0) commitments = sum([commitments, -actualCash]);
      flow = sum([flow, actualCash]);
    }
    const budgetReserve = Math.max(0, sum([...budgetGroups.values(), -nonCardExpenses]));
    if (budgetReserve) { flow = sum([flow, -budgetReserve]); commitments = sum([commitments, budgetReserve]); }
    if (scenario && scenarioCard && msi && index > 0 && index <= scenario.months) {
      const amount = index === scenario.months ? msi - starting.monthlyCommitment * (index - 1) : starting.monthlyCommitment;
      const reduction = Math.min(Math.max(0, balances.get(scenarioCard) ?? 0), amount);
      changeDebt(scenarioCard, -reduction);
      flow = sum([flow, -reduction]); commitments = sum([commitments, reduction]);
    }
    cash(flow);
    if (liquidity !== null) minimum = minimum === null ? liquidity : Math.min(minimum, liquidity);
    return { month, liquidity, debt: debt(), credit: credit(), flow, commitments };
  });
  const lastDebt = months.reduce((last, item, index) => item.debt > 0 ? index : last, -1);
  return { starting, months, minimum, payoff: lastDebt === -1 && starting.debt === 0 ? date : months[lastDebt + 1]?.month ?? null };
}

export type ProjectionResult = ReturnType<typeof project>;
export type InstallmentPayment = ReturnType<typeof installments>[number];

export function recordSnapshot(book: Book, date: string) {
  const { flow, totalDebt, ...snapshot } = summarize(book, date);
  void flow;
  void totalDebt;
  const obligations = sum(events(book, date, monthEnd(date)).filter(e => ['Obligación', 'Suscripción'].includes(e.kind)).map(e => e.amount));
  const currency = book.settings.currency;
  book.snapshots = book.snapshots.filter(s => s.date !== date || s.currency !== currency);
  book.snapshots.push({ date, currency, ...snapshot, obligations });
}

export type FinancialAlert = { id: string; rule: string; level: string; detail: string; amount?: number };

export function alerts(book: Book, date: string): FinancialAlert[] {
  const list: FinancialAlert[] = [];
  const add = (rule: string, key: string, level: string, detail: string, amount?: number) => {
    const id = rule + ':' + key;
    if (!book.settings.disabledRules.includes(rule) && !book.settings.reviewed.includes(id)) list.push({ id, rule, level, detail, amount });
  };
  const summary = summarize(book, date);
  const currency = book.settings.currency;
  const upcoming = events(book, addDays(date, -365), addDays(date, 7), date);
  for (const event of upcoming) {
    if (event.kind === 'Pago de tarjeta') add('Vencimientos', event.id, event.date < date ? 'Crítica' : 'Advertencia', `${event.name} tiene un pago con fecha ${event.date}. Consulta el estado de cuenta antes de pagarlo.`, event.amount);
    if (event.kind === 'Ingreso' && event.date < date) add('Ingresos retrasados', event.id, 'Preventiva', `${event.name} sigue pendiente desde ${event.date}. Revisa su fecha o registra el abono.`, event.amount);
    if (event.kind === 'Suscripción' && event.date >= date) add('Suscripciones', event.id, 'Informativa', `${event.name} se cobrará el ${event.date}. Revisa el método de pago.`, event.amount);
  }
  const horizon = addDays(date, book.settings.receivableAlertDays);
  for (const debt of book.receivables.filter(item => item.currency === currency)) {
    for (const receipt of expectedReceipts(book, debt)) {
      if (receipt.date > horizon) continue;
      const rule = receipt.date < date ? 'Cobros atrasados' : receipt.date === date ? 'Cobros de hoy' :
        receipt.date === addDays(date, 1) ? 'Cobros de mañana' : 'Cobros próximos';
      add(rule, receipt.id + receipt.date, receipt.date < date ? 'Advertencia' : 'Informativa',
        `${debt.name} · Cobro esperado el ${receipt.date}.`, receipt.pending);
    }
    const state = receivableState(book, debt, date);
    if (state === 'Vencida') add('Deudas vencidas', debt.id, 'Advertencia', `${debt.name} tiene saldo vencido.`);
    if (state === 'Liquidada') {
      const last = paymentsFor(book, debt).at(-1);
      add('Deudas liquidadas', debt.id + (last?.id ?? ''), 'Informativa', `${debt.name} se liquidó.`, paidAmount(book, debt));
    }
  }
  const due = sum(upcoming.filter(event => event.date >= date || event.kind === 'Pago de tarjeta').map(event => Math.max(0, -event.cash)));
  if (summary.liquidity !== null && summary.liquidity < due) add('Liquidez', date, 'Crítica', 'La liquidez registrada no cubre los pagos próximos y vencidos. Revisa los vencimientos y sus importes.', sum([due, -summary.liquidity]));
  const projection = project(book, date, 'Base');
  if (projection.minimum !== null && projection.minimum < 0) add('Déficit proyectado', date, 'Advertencia', 'El escenario base presenta un saldo negativo. Revisa las hipótesis y los compromisos.', -projection.minimum);
  for (const card of book.cards.filter(card => card.currency === currency && !card.archived)) {
    const debt = outstanding(card);
    if (card.limit && debt / card.limit * 100 >= book.settings.utilization[1]) add('Utilización', card.id, 'Advertencia', `${card.name} supera el umbral de utilización. Consulta su saldo y fecha de corte.`, debt);
    if (summary.debt && debt / summary.debt >= .75) add('Concentración', card.id, 'Preventiva', `${card.name} concentra al menos el 75 % de la deuda. Revisa sus condiciones.`, debt);
    if (dayDifference(card.updatedAt.slice(0, 10), date) > 30) add('Saldos sin actualizar', card.id, 'Preventiva', `${card.name} lleva más de 30 días sin actualizarse. Verifica el saldo.`, debt);
  }
  for (const account of book.accounts.filter(account => account.currency === currency && !account.archived)) {
    if (dayDifference(account.updatedAt.slice(0, 10), date) > 30) add('Saldos sin actualizar', account.id, 'Preventiva', `${account.name} lleva más de 30 días sin actualizarse. Verifica el saldo.`, account.balance);
    const last = book.adjustments.filter(item => item.instrumentId === account.id && item.field === 'Saldo').at(-1);
    if (account.kind === 'Emergencia' && last && last.difference < 0 && account.balance < last.previous) add('Fondo de emergencia', last.id, 'Preventiva', 'El fondo de emergencia disminuyó tras un ajuste de saldo. Revisa el saldo restante.', account.balance);
  }
  for (const budget of book.budgets.filter(budget => budget.currency === currency && date >= budget.start && date <= budget.end)) {
    const progress = budgetProgress(book, budget, date);
    if (progress.percent >= budget.threshold) add('Presupuesto', budget.id + date.slice(0, 7), progress.percent >= 100 ? 'Advertencia' : 'Preventiva', `${budget.name} alcanzó el ${Math.round(progress.percent)} % del presupuesto. Revisa el gasto restante.`, progress.spent);
  }
  if (summary.income > 0 && summary.expense > summary.income) add('Exceso de gastos', date.slice(0, 7), 'Advertencia', 'Los gastos registrados superan los ingresos del mes. Revisa las categorías con mayor gasto.', sum([summary.expense, -summary.income]));
  const previous = book.snapshots.filter(s => s.currency === currency && s.date < date && s.date >= addDays(date, -30)).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (previous?.debt && summary.debt / previous.debt >= 1.25) add('Crecimiento de deuda', date, 'Advertencia', 'La deuda creció al menos un 25 % desde el último registro. Revisa los movimientos de tarjeta.', sum([summary.debt, -previous.debt]));
  for (const plan of book.plans.filter(plan => plan.currency === currency)) {
    const last = installments(plan).at(-1)!;
    if (last.date >= date && last.date <= addDays(date, 30)) add('Fin de mensualidades', plan.id, 'Logro financiero', `${plan.name} tiene su última mensualidad estimada el ${last.date}. Confírmala en el estado de cuenta.`, last.amount);
  }
  const priority = ['Crítica', 'Advertencia', 'Preventiva', 'Informativa', 'Logro financiero'];
  return list.sort((a, b) => priority.indexOf(a.level) - priority.indexOf(b.level));
}

export const newPlan = () => ({ ...stamp(), transactionId: crypto.randomUUID() });
