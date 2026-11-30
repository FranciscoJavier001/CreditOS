import { z } from 'zod';

export const money = z.number().int().safe();
const amount = money.nonnegative();
const date = z.iso.date();
const currency = z.enum(['MXN', 'USD', 'EUR']);
const id = z.uuid();
const base = z.object({ id, createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() });
const named = base.extend({ name: z.string().trim().min(1), notes: z.string() });
const instrument = named.extend({ institution: z.string(), currency, color: z.string().regex(/^#[0-9a-f]{6}$/i), archived: z.boolean() });
export const accountSchema = instrument.extend({
  kind: z.enum(['Efectivo', 'Banco', 'Débito', 'Ahorro', 'Cartera', 'Emergencia', 'Otra']),
  availability: z.enum(['Inmediata', 'Reservada', 'Invertida', 'Futura']), opening: money, balance: money,
});
export const cardSchema = instrument.extend({
  network: z.enum(['Visa', 'Mastercard', 'American Express', 'Otra']), lastFour: z.string().regex(/^(\d{4})?$/),
  limit: amount, balance: money, holds: amount, availabilityAdjustment: money,
  cutDay: z.number().int().min(1).max(31), dueDay: z.number().int().min(1).max(31),
  annualRate: amount, cat: amount, annualFee: amount, cashback: amount, benefits: z.string(), opened: date.optional(),
});
export const frequency = z.enum(['Única', 'Diaria', 'Semanal', 'Quincenal', 'Mensual', 'Bimestral', 'Trimestral', 'Anual', 'Personalizada']);
export const commitmentSchema = named.extend({
  kind: z.enum(['Ingreso', 'Obligación', 'Suscripción']), amount, date, currency, frequency, intervalDays: z.number().int().min(1).max(365),
  status: z.enum(['Proyectado', 'Confirmado', 'Pendiente', 'Programado', 'Recibido', 'Pagado', 'Cancelado']),
  category: z.string(), subcategory: z.string(), priority: z.enum(['Baja', 'Normal', 'Alta']),
  instrumentId: id.optional(),
});
export const cycleSchema = base.extend({
  cardId: id, start: date, cut: date, due: date, statement: amount, minimum: amount, full: amount, official: z.boolean(),
});
export const planSchema = named.extend({
  cardId: id, currency, original: amount, financed: amount, months: z.number().int().min(1).max(120),
  purchased: date, first: date, annualRate: amount, transactionId: id, confirmed: z.array(z.object({ installment: date, paymentId: id })).default([]),
});
export const transactionKinds = ['Ingreso', 'Gasto', 'Compra', 'Pago de tarjeta', 'Transferencia', 'Comisión', 'Interés', 'Reembolso', 'Cashback', 'Ajuste', 'Disposición', 'Compra a MSI'] as const;
export const transactionSchema = named.extend({
  kind: z.enum([...transactionKinds, 'Cobro', 'Reversión de cobro']), amount, currency, date, category: z.string(), project: z.string(),
  entries: z.array(z.object({ instrumentId: id, kind: z.enum(['Cuenta', 'Tarjeta']), delta: money })),
  income: amount, expense: money, reconciled: z.boolean(), reference: z.string(),
  commitmentId: id.optional(), occurrence: date.optional(), cycleId: id.optional(), refundId: id.optional(), matchedAdjustments: z.array(id).default([]),
});
export const adjustmentSchema = base.extend({ instrumentId: id, field: z.string(), previous: money, next: money, difference: money, reason: z.string() });
export const budgetSchema = named.extend({ currency, amount: amount.positive(), start: date, end: date, category: z.string(), project: z.string(), instrumentId: id.optional(), threshold: z.number().int().min(1).max(100) });
export const assetSchema = named.extend({ currency, kind: z.enum(['Inversión', 'Activo', 'Pasivo']), type: z.string(), capital: amount, value: amount, valuation: date, availability: z.string() });
export const goalSchema = named.extend({ currency, type: z.string(), target: amount.positive(), date, contributions: z.array(z.object({ date, amount: amount.positive() })) });
export const scenarioSchema = named.extend({
  currency, kind: z.enum(['Compra en efectivo', 'Compra con tarjeta', 'Pago de tarjeta', 'Nueva tarjeta', 'Cambio mensual de ingresos', 'Compra a MSI', 'Liquidar tarjetas', 'Inversión mensual', 'Reducir gasto mensual']),
  amount: money, cardId: id.optional(), months: z.number().int().min(1).max(120),
});
export const snapshotSchema = z.object({ date, currency, liquidity: money.nullable(), limit: amount, credit: money, debt: amount, utilization: z.number().nullable(), income: amount, expense: money, worth: money.nullable(), obligations: amount });
const photo = z.string().max(1_400_000).regex(/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/);
export const paymentMethods = ['Efectivo', 'Transferencia', 'Depósito', 'Tarjeta', 'Otro'] as const;
export const receivableKinds = ['Venta a crédito', 'Préstamo', 'Servicio', 'Otro'] as const;
export const personSchema = named.extend({ phone: z.string(), location: z.string(), photo: photo.optional() });
export const receivableSchema = named.extend({
  personId: id, kind: z.enum(receivableKinds), description: z.string(), currency,
  originalCost: amount.optional(), price: amount.positive(), date, delivery: date.optional(), due: date.optional(),
  purchaseId: id.optional(), photo: photo.optional(), canceled: z.object({ date, reason: z.string().trim().min(1) }).optional(),
});
export const receivableInstallmentSchema = base.extend({ receivableId: id, date, amount: amount.positive(), notes: z.string() });
export const paymentAllocationSchema = z.object({ installmentId: id, amount: amount.positive(), expectedDate: date });
export const receivablePaymentSchema = base.extend({
  receivableId: id, kind: z.enum(['Anticipo', 'Abono', 'Reversión']), amount: amount.positive(),
  receivedAt: z.iso.datetime(), method: z.enum(paymentMethods), accountId: id.optional(), transactionId: id.optional(),
  reference: z.string(), description: z.string(), photo: photo.optional(), reverses: id.optional(),
  allocations: z.array(paymentAllocationSchema),
});
export const receivableAuditSchema = base.extend({
  receivableId: id, kind: z.enum(['Creación', 'Entrega', 'Cuota programada', 'Reprogramación', 'Cancelación']),
  date, description: z.string(), installmentId: id.optional(), previousDate: date.optional(), expectedDate: date.optional(), amount: amount.optional(),
});
export const settingsSchema = z.object({
  currency, timezone: z.string().refine(value => { try { new Intl.DateTimeFormat('es-MX', { timeZone: value }); return true; } catch { return false; } }),
  theme: z.enum(['dark', 'light']), hidden: z.boolean(), lockMinutes: z.number().int().min(1).max(120),
  dateFormat: z.enum(['Corta', 'Larga', 'ISO']), utilization: z.tuple([amount, amount, amount]).refine(([a,b,c]) => a > 0 && a < b && b < c && c <= 100),
  disabledRules: z.array(z.string()), reviewed: z.array(z.string()), categories: z.array(z.string()),
  assumptions: z.tuple([money, money, money, money]).refine(values => values.every(value => value >= 0 && value <= 300)),
  baseline: z.tuple([money, money]).refine(values => values.every(value => value >= 0 && value <= 300)).default([100,100]),
  lastBackup: z.iso.datetime().nullable(), onboarded: z.boolean().default(false), goalReserves: z.boolean().default(false), investmentMonthly: amount.default(0), receivableAlertDays: z.number().int().min(1).max(90).default(7),
});
export const bookSchema = z.object({
  version: z.literal(1), settings: settingsSchema, accounts: z.array(accountSchema), cards: z.array(cardSchema),
  transactions: z.array(transactionSchema), commitments: z.array(commitmentSchema), cycles: z.array(cycleSchema), plans: z.array(planSchema),
  adjustments: z.array(adjustmentSchema), budgets: z.array(budgetSchema), assets: z.array(assetSchema), goals: z.array(goalSchema),
  scenarios: z.array(scenarioSchema), snapshots: z.array(snapshotSchema),
  people: z.array(personSchema).default([]), receivables: z.array(receivableSchema).default([]),
  receivableInstallments: z.array(receivableInstallmentSchema).default([]),
  receivablePayments: z.array(receivablePaymentSchema).default([]), receivableAudit: z.array(receivableAuditSchema).default([]),
});
export type Book = z.infer<typeof bookSchema>;
export type Account = z.infer<typeof accountSchema>;
export type CreditCard = z.infer<typeof cardSchema>;
export type Transaction = z.infer<typeof transactionSchema>;
export type TransactionEntry = Transaction['entries'][number];
export type BillingCycle = z.infer<typeof cycleSchema>;
export type Income = z.infer<typeof commitmentSchema> & { kind: 'Ingreso' };
export type Obligation = z.infer<typeof commitmentSchema> & { kind: 'Obligación' };
export type Subscription = z.infer<typeof commitmentSchema> & { kind: 'Suscripción' };
export type RecurringRule = Pick<z.infer<typeof commitmentSchema>, 'frequency' | 'intervalDays'>;
export type InstallmentPlan = z.infer<typeof planSchema>;
export type Budget = z.infer<typeof budgetSchema>;
export type Investment = z.infer<typeof assetSchema>;
export type Asset = Investment & { kind: 'Activo' };
export type Liability = Investment & { kind: 'Pasivo' };
export type FinancialGoal = z.infer<typeof goalSchema>;
export type FinancialSnapshot = z.infer<typeof snapshotSchema>;
export type SimulationScenario = z.infer<typeof scenarioSchema>;
export type ReconciliationAdjustment = z.infer<typeof adjustmentSchema>;
export type AuditLog = ReconciliationAdjustment;
export type UserSettings = z.infer<typeof settingsSchema>;
export type Category = string;
export const stamp = () => {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), createdAt: now, updatedAt: now };
};
export const emptyBook = (selected: UserSettings['currency'] = 'MXN'): Book => ({
  version: 1, settings: { currency: selected, timezone: 'America/Mexico_City', theme: 'dark', hidden: false, lockMinutes: 5,
    dateFormat: 'Corta', utilization: [30, 50, 80], disabledRules: [], reviewed: [], categories: ['Alimentación', 'Transporte', 'Vivienda', 'Salud', 'Entretenimiento', 'Servicios', 'Impuestos', 'Negocio', 'Otros'], assumptions: [85, 110, 110, 95], baseline: [100,100], lastBackup: null, onboarded: false, goalReserves: false, investmentMonthly: 0, receivableAlertDays: 7 },
  accounts: [], cards: [], transactions: [], commitments: [], cycles: [], plans: [], adjustments: [], budgets: [], assets: [], goals: [], scenarios: [], snapshots: [], people: [], receivables: [], receivableInstallments: [], receivablePayments: [], receivableAudit: [],
});
