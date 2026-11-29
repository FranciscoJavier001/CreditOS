import type { Book } from './model';
import { addDays, addMonths, dayDifference } from './value';

const monthly = { Mensual: 1, Bimestral: 2, Trimestral: 3, Anual: 12 } as const;
const daily = { Diaria: 1, Semanal: 7, Quincenal: 15 } as const;
type Rule = Book['commitments'][number];

export function occurrence(rule: Rule, index: number) {
  if (rule.frequency === 'Única') return index === 0 ? rule.date : null;
  if (rule.frequency in monthly) return addMonths(rule.date, index * monthly[rule.frequency as keyof typeof monthly]);
  return addDays(rule.date, index * (rule.frequency === 'Personalizada' ? rule.intervalDays : daily[rule.frequency as keyof typeof daily]));
}

export function occurrenceIndex(rule: Rule, date: string) {
  if (date <= rule.date || rule.frequency === 'Única') return 0;
  if (rule.frequency in monthly) {
    const months = (Number(date.slice(0, 4)) - Number(rule.date.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(rule.date.slice(5, 7));
    return Math.floor(months / monthly[rule.frequency as keyof typeof monthly]);
  }
  const step = rule.frequency === 'Personalizada' ? rule.intervalDays : daily[rule.frequency as keyof typeof daily];
  return Math.floor(dayDifference(rule.date, date) / step);
}
