import { ratioMoney, sum } from '../domain/value';

export function estimatePayoff(principal: number, annualRate: number, payment: number, periods = 12) {
  let balance = Math.max(0, principal);
  const months = [];
  for (let month = 1; month <= periods && balance > 0; month++) {
    const interest = ratioMoney(balance, annualRate, 120000);
    const due = sum([balance, interest]);
    const applied = Math.min(due, payment);
    balance = sum([due, -applied]);
    months.push({ month, applied, interest, balance });
  }
  return { months, payoffMonth: months.at(-1)?.balance === 0 ? months.length : null };
}
