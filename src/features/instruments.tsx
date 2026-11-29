import { useState } from 'react';
import { CreditCard as CardIcon, Wallet } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { accountSchema, cardSchema, cycleSchema, stamp, type Account, type Book, type CreditCard } from '../domain/model';
import { addDays, addMonths, decimal, parseMoney, sum } from '../domain/value';
import { available, cardCredit, cyclePaid, instrumentHasLinks, outstanding, removeInstrument, saveInstrument } from '../services/ledger';
import { Add, Amount, choice, currencies, dateField, Editor, Empty, field, get, numberField, Page, type Field } from '../app/ui';
import { useVault } from '../app/session';
import { estimatePayoff } from '../services/payoff';
import { events, installments } from '../services/planning';

export const moneyField = (key: string, label: string, amount = 0, optional = false): Field => ({ key, label, value: optional && !amount ? '' : decimal(amount), type: 'money', optional });
export const readMoney = (data: FormData, key: string) => parseMoney(get(data, key) || '0');
const notes = (value = ''): Field => ({ key: 'notes', label: 'Notas', type: 'textarea', value, optional: true });

function InstrumentDeletion({ book, record, close }: { book: Book; record: Account | CreditCard; close?: () => void }) {
  const save = useVault(state => state.save);
  const busy = useVault(state => state.busy);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const kind = 'limit' in record ? 'Tarjeta' : 'Cuenta';
  const linked = instrumentHasLinks(book, record.id);
  const label = kind.toLowerCase();

  if (!confirm) return <div className="actions"><button className="danger" disabled={busy}
    aria-label={`Eliminar ${label} ${record.name}`} onClick={() => setConfirm(true)}>Eliminar</button></div>;

  return <div className="panel">
    <h3>{linked ? 'Archivar' : 'Eliminar'} «{record.name}»</h3>
    <p>{linked ? `La ${label} tiene registros vinculados. Archívala para retirarla del listado activo y conservar su historial.` :
      `Se eliminará la ${label} y su saldo registrado. Esta acción es definitiva.`}</p>
    <div className="actions">
      {(!linked || !record.archived) && <button className="danger" disabled={busy} onClick={() => {
        setError('');
        void save(draft => removeInstrument(draft, record.id, kind, linked)).then(() => {
          setConfirm(false);
          close?.();
        }).catch(cause => setError(cause.message));
      }}>{linked ? 'Confirmar archivo' : 'Confirmar eliminación'}</button>}
      <button disabled={busy} onClick={() => { setConfirm(false); setError(''); }}>Cerrar</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}

export function InstrumentEditor({ book, kind, model, close }: { book: Book; kind: 'Cuenta' | 'Tarjeta'; model?: Account | CreditCard; close: () => void }) {
  const save = useVault(state => state.save);
  const card = model && 'limit' in model ? model : undefined;
  const account = model && 'opening' in model ? model : undefined;
  const fields = [
    field('name', 'Nombre', model?.name), field('institution', 'Institución', model?.institution, true),
    ...(model ? [] : [choice('currency', 'Moneda', currencies, book.settings.currency)]),
    { ...field('color', 'Color', model?.color ?? (kind === 'Tarjeta' ? '#29485b' : '#205746')), type: 'color' },
    choice('state', 'Estado', ['Activa', 'Archivada'], model?.archived ? 'Archivada' : 'Activa'),
  ];
  if (kind === 'Tarjeta') fields.push(
    choice('network', 'Red', cardSchema.shape.network.options, card?.network),
    field('lastFour', 'Últimos cuatro dígitos', card?.lastFour, true),
    moneyField('limit', 'Límite', card?.limit), moneyField('balance', 'Saldo deudor (negativo si está a favor)', card?.balance),
    moneyField('holds', 'Autorizaciones pendientes', card?.holds), { ...moneyField('bankAvailable', 'Disponible informado por el banco', undefined, true), value: card ? decimal(available(card)) : '' },
    numberField('cutDay', 'Día de corte', card?.cutDay ?? 1, 1, 31), numberField('dueDay', 'Día límite estimado', card?.dueDay ?? 20, 1, 31),
    moneyField('annualRate', 'Tasa anual (%)', card?.annualRate), moneyField('cat', 'CAT (%)', card?.cat), moneyField('annualFee', 'Anualidad', card?.annualFee),
    moneyField('cashback', 'Cashback (%)', card?.cashback), field('benefits', 'Beneficios', card?.benefits, true), dateField('opened', 'Fecha de contratación', card?.opened, true),
  );
  else fields.push(choice('kind', 'Tipo', accountSchema.shape.kind.options, account?.kind),
    choice('availability', 'Disponibilidad', accountSchema.shape.availability.options, account?.availability),
    moneyField('balance', account ? 'Saldo actual' : 'Saldo inicial', account?.balance));
  fields.push(notes(model?.notes));
  if (model) fields.push(field('reason', 'Motivo de conciliación', '', true));

  return <><Editor title={model ? `Editar ${kind.toLowerCase()}` : `Nueva ${kind.toLowerCase()}`} fields={fields} onClose={close}
    onSave={data => save(draft => {
      const common = { ...(model ?? stamp()), updatedAt: new Date().toISOString(), name: get(data, 'name'), institution: get(data, 'institution'),
        currency: model?.currency ?? get(data, 'currency'), color: get(data, 'color'), notes: get(data, 'notes'), archived: get(data, 'state') === 'Archivada', balance: readMoney(data, 'balance') };
      if (kind === 'Cuenta') {
        saveInstrument(draft, kind, accountSchema.parse({ ...common, kind: get(data, 'kind'), availability: get(data, 'availability'), opening: account?.opening ?? common.balance }), get(data, 'reason'));
      } else {
        const limit = readMoney(data, 'limit');
        const holds = readMoney(data, 'holds');
        const previous = card ? decimal(available(card)) : '';
        const entered = get(data, 'bankAvailable');
        const availabilityAdjustment = entered === previous ? card?.availabilityAdjustment ?? 0 : entered ? readMoney(data, 'bankAvailable') - limit + common.balance + holds : 0;
        saveInstrument(draft, kind, cardSchema.parse({ ...common, limit, holds, availabilityAdjustment, network: get(data, 'network'),
          lastFour: get(data, 'lastFour'), cutDay: Number(get(data, 'cutDay')), dueDay: Number(get(data, 'dueDay')),
          annualRate: readMoney(data, 'annualRate'), cat: readMoney(data, 'cat'), annualFee: readMoney(data, 'annualFee'), cashback: readMoney(data, 'cashback'),
          benefits: get(data, 'benefits'), opened: get(data, 'opened') || undefined }), get(data, 'reason'));
      }
    })} />
    {account && <InstrumentDeletion book={book} record={account} close={close} />}
  </>;
}
export function CardView({ card, book, date }: { card: CreditCard; book: Book; date: string }) {
  const percent = card.limit ? outstanding(card) / card.limit * 100 : 0;
  const shade = ['mint', 'yellow', 'orange', 'red'][book.settings.utilization.filter(threshold => percent >= threshold).length];
  const next = book.cycles.filter(cycle => cycle.cardId === card.id && cycle.full > cyclePaid(book, cycle.id))
    .sort((a, b) => a.due.localeCompare(b.due))[0];
  const estimated = events({ ...book, cards: [card], commitments: [], goals: [] }, date, addDays(date, 62)).find(event => event.kind === 'Vencimiento estimado');
  return <Link to={'/tarjetas/' + card.id} className="wallet-card" style={{ backgroundColor: card.color }}>
    <div className="spread"><span>{card.institution || card.network}</span><CardIcon size={21} /></div><h3>{card.name}</h3>
    {card.lastFour && <p>•••• {card.lastFour}</p>}
    <div className="card-money"><span>Disponible<strong><Amount value={available(card)} currency={card.currency} /></strong></span><span>Deuda<strong><Amount value={outstanding(card)} currency={card.currency} /></strong></span></div>
    {!book.settings.hidden && <progress className={shade} max={100} value={Math.min(100, percent)} aria-label="Utilización" />}
    <div className="spread small"><span>{book.settings.hidden ? '•••' : card.limit ? percent.toFixed(1) + '%' : 'Sin límite'} · <Amount value={card.limit} currency={card.currency} /></span><span>{card.archived ? 'Archivada' : next?.due ?? (estimated ? estimated.date + ' est.' : 'Sin fecha')}</span></div>
    {next && <p>Pago pendiente <Amount value={next.full - cyclePaid(book, next.id)} currency={card.currency} /></p>}
  </Link>;
}
export function Instruments({ book, date, kind }: { book: Book; date: string; kind: 'Cuenta' | 'Tarjeta' }) {
  const [editing, setEditing] = useState<Account | CreditCard | true | null>(null);
  const records = kind === 'Cuenta' ? book.accounts : book.cards;
  const active = records.filter(record => !record.archived);
  const archived = records.filter(record => record.archived);
  const renderRecord = (record: Account | CreditCard) => <article key={record.id} className="panel">
    {'limit' in record ? <CardView card={record} book={book} date={date} /> : <>
      <div className="spread"><Wallet size={20} style={{ color: record.color }} /><button onClick={() => setEditing(record)}>Editar</button></div>
      <h3>{record.name}</h3><p>{record.kind} · {record.availability}{record.archived ? ' · Archivada' : ''}</p>
      <strong><Amount value={record.balance} currency={record.currency} /></strong>
    </>}
    <InstrumentDeletion book={book} record={record} close={() => setEditing(current => current && current !== true && current.id === record.id ? null : current)} />
  </article>;
  return <Page title={kind === 'Cuenta' ? 'Cuentas' : 'Tarjetas'} subtitle={kind === 'Cuenta' ? 'Dinero propio, reservas y disponibilidad.' : 'Capacidad crediticia, saldos y ciclos.'}
    action={<Add onClick={() => setEditing(true)}>{kind === 'Cuenta' ? 'Nueva cuenta' : 'Nueva tarjeta'}</Add>}>
    {editing && <InstrumentEditor key={editing === true ? 'new' : editing.id} book={book} kind={kind} model={editing === true ? undefined : editing} close={() => setEditing(null)} />}
    {!records.length && <Empty>{kind === 'Cuenta' ? 'Registra una cuenta para conocer tu liquidez real.' : 'Agrega una tarjeta con el saldo y el límite que informa tu banco.'}</Empty>}
    <div className="tile-grid">{active.map(renderRecord)}</div>
    {!!archived.length && <details className="panel"><summary>{kind === 'Cuenta' ? 'Cuentas archivadas' : 'Tarjetas archivadas'} ({archived.length})</summary>
      <div className="tile-grid">{archived.map(renderRecord)}</div>
    </details>}
    {kind === 'Cuenta' && <Adjustments book={book} ids={book.accounts.map(item => item.id)} />}
  </Page>;
}
function Adjustments({ book, ids, currency }: { book: Book; ids: string[]; currency?: string }) {
  const rows = book.adjustments.filter(row => ids.includes(row.instrumentId)).slice().reverse();
  return <section className="panel"><h2>Conciliación</h2>{rows.length ? rows.map(row => <div className="row" key={row.id}>
    <div><strong>{row.field}</strong><p>{row.createdAt.slice(0, 10)} · {row.reason || 'Ajuste manual'}</p></div>
    <div><Amount value={row.previous} currency={currency ?? book.accounts.find(account => account.id === row.instrumentId)?.currency} /> → <Amount value={row.next} currency={currency ?? book.accounts.find(account => account.id === row.instrumentId)?.currency} /></div>
  </div>) : <p>Sin ajustes registrados.</p>}</section>;
}
function CardPayoff({ principal, card, date }: { principal: number; card: CreditCard; date: string }) {
  const [estimate, setEstimate] = useState<ReturnType<typeof estimatePayoff>>();
  if (!principal) return null;
  return <Editor title="Estimar liquidación de deuda revolvente" button="Calcular" fields={[moneyField('payment', 'Pago mensual previsto')]} onSave={async data => {
    const payment = readMoney(data, 'payment');
    if (payment <= 0) throw new Error('Ingresa un pago mensual positivo.');
    setEstimate(estimatePayoff(principal, card.annualRate, payment, 120));
  }}><p>Saldo estimado sujeto a intereses <Amount value={principal} currency={card.currency} />. Usa la tasa anual registrada dividida entre 12, con pagos fijos y sin compras nuevas, impuestos ni comisiones.</p>
    {estimate && <p role="status">{estimate.payoffMonth ? `Liquidación estimada en ${estimate.payoffMonth} meses · ${addMonths(date, estimate.payoffMonth)}.` : 'Con este pago no se liquida la deuda dentro de 120 meses.'} Intereses del periodo estimado <Amount value={sum(estimate.months.map(month => month.interest))} currency={card.currency} />.</p>}
  </Editor>;
}
export function CardDetail({ book, date }: { book: Book; date: string }) {
  const { id } = useParams();
  const card = book.cards.find(card => card.id === id);
  const [edit, setEdit] = useState(false);
  const [cycle, setCycle] = useState<Book['cycles'][number] | true | null>(null);
  const save = useVault(state => state.save);
  if (!card) return <Page title="Tarjeta"><Empty>La tarjeta no existe.</Empty></Page>;
  const values = cycle === true ? undefined : cycle ?? undefined;
  const related = book.transactions.filter(t => t.entries.some(entry => entry.instrumentId === id));
  const unpaidInstallments = sum(book.plans.filter(plan => plan.cardId === card.id).flatMap(plan => installments(plan)
    .filter(item => !plan.confirmed.some(link => link.installment === item.date)).map(item => item.amount)));
  const charges = sum(related.map(t => t.expense));
  const payments = sum(related.filter(t => t.kind === 'Pago de tarjeta').map(t => t.amount));
  return <Page title={card.name} subtitle={card.institution} action={<button onClick={() => setEdit(true)}>Editar tarjeta</button>}>
    <div className="split"><CardView card={card} book={book} date={date} /><div className="panel"><h2>Condiciones</h2>
      <p>Saldo a favor <Amount value={cardCredit(card)} currency={card.currency} /></p><p>Autorizaciones <Amount value={card.holds} currency={card.currency} /></p>
      <p>Tasa anual {decimal(card.annualRate)} % · CAT {decimal(card.cat)} %</p><p>Anualidad <Amount value={card.annualFee} currency={card.currency} /></p>
      <p>Corte día {card.cutDay} · Pago estimado día {card.dueDay}</p>{card.benefits && <p>{card.benefits}</p>}{card.notes && <p>{card.notes}</p>}</div></div>
    {edit && <InstrumentEditor book={book} kind="Tarjeta" model={card} close={() => setEdit(false)} />}
    <section className="panel"><div className="spread"><h2>Ciclos de facturación</h2><Add onClick={() => setCycle(true)}>Registrar ciclo</Add></div>
      {book.cycles.filter(item => item.cardId === id).map(item => <div className="row" key={item.id}><div><strong>{item.cut} · {item.official ? 'Oficial' : 'Estimado'}</strong>
        <p>Vence el {item.due} · Corte <Amount value={item.statement} currency={card.currency} /> · Mínimo <Amount value={item.minimum} currency={card.currency} /></p>
        <p>Pago para no generar intereses <Amount value={item.full} currency={card.currency} /> · Aplicado <Amount value={cyclePaid(book, item.id)} currency={card.currency} /> · Pendiente <Amount value={Math.max(0, item.full - cyclePaid(book, item.id))} currency={card.currency} /></p></div>
        <button onClick={() => setCycle(item)}>Editar</button></div>)}
    </section>
    {cycle && <Editor title="Estado de cuenta" onClose={() => setCycle(null)} fields={[
      dateField('start', 'Inicio del ciclo', values?.start ?? date), dateField('cut', 'Corte', values?.cut ?? date), dateField('due', 'Fecha límite', values?.due ?? addDays(date, 20)),
      moneyField('statement', 'Saldo al corte', values?.statement), moneyField('minimum', 'Pago mínimo', values?.minimum), moneyField('full', 'Pago para no generar intereses', values?.full),
      choice('official', 'Origen', ['Oficial', 'Estimado'], values?.official === false ? 'Estimado' : 'Oficial'),
    ]} onSave={data => save(draft => {
      const updated = cycleSchema.parse({ ...(values ?? stamp()), updatedAt: new Date().toISOString(), cardId: card.id, start: get(data, 'start'), cut: get(data, 'cut'), due: get(data, 'due'),
        statement: readMoney(data, 'statement'), minimum: readMoney(data, 'minimum'), full: readMoney(data, 'full'), official: get(data, 'official') === 'Oficial' });
      if (updated.start > updated.cut || updated.cut > updated.due || updated.minimum > updated.full) throw new Error('Revisa el orden de fechas y los importes de pago.');
      if (draft.cycles.some(item => item.cardId === card.id && item.id !== updated.id && item.cut === updated.cut)) throw new Error('Ya existe un ciclo para esa fecha de corte.');
      draft.cycles = [...draft.cycles.filter(item => item.id !== updated.id), updated];
    })} />}
    <CardPayoff key={card.id + ':' + card.balance + ':' + card.annualRate + ':' + unpaidInstallments} principal={Math.max(0, sum([outstanding(card), -unpaidInstallments]))} card={card} date={date} />
    <section className="panel"><h2>Movimientos de la tarjeta</h2><p>Gastos netos registrados <Amount value={charges} currency={card.currency} /> · Pagos <Amount value={payments} currency={card.currency} /></p>{related.slice().reverse().map(t =>
      <div className="row" key={t.id}><div><strong>{t.name}</strong><p>{t.date} · {t.kind}</p></div><Amount value={t.amount} currency={t.currency} /></div>)}</section>
    <Adjustments book={book} ids={[card.id]} currency={card.currency} />
  </Page>;
}
