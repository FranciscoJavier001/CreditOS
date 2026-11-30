import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Add, Amount, choice, currencies, dateField, Editor, Empty, field, get, Page, type Field } from '../app/ui';
import { useVault } from '../app/session';
import { paymentMethods, receivableKinds, receivableSchema, stamp, type Book } from '../domain/model';
import { addDays, formatMoney, parseMoney, sum } from '../domain/value';
import {
  activeReceivable, addReceivableInstallment, cancelReceivable, collectReceivable, correctReceivablePayment, createReceivable,
  expectedReceipts, grantedAmount, installmentBalances, outstandingReceivable, paidAmount, paymentDelta, paymentsFor,
  receivableState, rescheduleReceivableInstallment, reverseReceivablePayment, savePerson, unplannedAmount, type Receivable,
} from '../services/receivables';
import { moneyField, readMoney } from './instruments';

type Person = Book['people'][number];
type Payment = Book['receivablePayments'][number];
type Installment = ReturnType<typeof installmentBalances>[number];
type View = { book: Book; date: string };
const note = (key: string, label: string, value = ''): Field => ({ ...field(key, label, value, true), type: 'textarea' });
const file = (key: string, label: string): Field => ({ key, label, type: 'file', optional: true });
const filters = ['Todas', 'Activas', 'Próximas a vencer', 'Vencidas', 'Liquidadas'] as const;

async function photo(data: FormData, name: string) {
  const image = data.get(name);
  if (!(image instanceof File) || !image.size) return undefined;
  if (!/^image\/(jpeg|png|webp|gif)$/.test(image.type) || image.size > 1_000_000) {
    throw new Error('Selecciona una imagen JPG, PNG, WebP o GIF de hasta 1 MB.');
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(image);
  });
}

function Photo({ src, label }: { src?: string; label: string }) {
  return src ? <details><summary>{label}</summary><img className="receivable-photo" src={src} alt={label} /></details> : null;
}

function Stat({ label, amount, currency }: { label: string; amount: number; currency?: Receivable['currency'] }) {
  return <div className="panel metric"><p>{label}</p><strong>{currency ? <Amount value={amount} currency={currency} /> : amount}</strong></div>;
}

const accounts = (book: Book, currency?: string) => book.accounts.filter(item => !item.archived && (!currency || item.currency === currency))
  .map(item => [item.id, `${item.name} · ${item.currency}`] as [string, string]);

function PersonEditor({ item, close }: { item?: Person; close: () => void }) {
  const save = useVault(state => state.save);
  return <Editor title={item ? 'Editar persona' : 'Registrar persona'} onClose={close} fields={[
    field('name', 'Nombre', item?.name), field('phone', 'Teléfono con código de país', item?.phone, true),
    field('location', 'Ubicación o negocio', item?.location, true), note('notes', 'Notas', item?.notes), file('photo', 'Fotografía opcional'),
  ]} onSave={async data => {
    const image = await photo(data, 'photo');
    await save(draft => savePerson(draft, {
      ...(item ?? stamp()), updatedAt: new Date().toISOString(), name: get(data, 'name'), phone: get(data, 'phone'),
      location: get(data, 'location'), notes: get(data, 'notes'), photo: image ?? item?.photo,
    }));
  }} />;
}

function DebtEditor({ book, date, personId, close }: View & { personId?: string; close: () => void }) {
  const save = useVault(state => state.save);
  const [id] = useState(() => crypto.randomUUID());
  const [credit, setCredit] = useState<{ amount: number; currency: Receivable['currency'] }>();
  return <div onChange={event => {
    if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) ||
        !['price', 'advance', 'currency'].includes(event.target.name) || !event.target.form) return;
    const values = new FormData(event.target.form);
    try {
      const remaining = sum([parseMoney(get(values, 'price')), -parseMoney(get(values, 'advance') || '0')]);
      const currency = currencies.find(item => item === get(values, 'currency')) ?? book.settings.currency;
      setCredit(remaining >= 0 ? { amount: remaining, currency } : undefined);
    } catch {
      setCredit(undefined);
    }
  }}>
    <Editor title="Nueva cuenta por cobrar" onClose={close} fields={[
      choice('person', 'Persona', book.people.map(item => [item.id, item.name]), personId ?? book.people[0]?.id),
      field('name', 'Concepto'), choice('kind', 'Tipo', receivableKinds),
      choice('currency', 'Moneda', currencies, book.settings.currency), note('description', 'Descripción detallada'),
      moneyField('cost', 'Costo original', undefined, true), moneyField('price', 'Precio total acordado'),
      moneyField('advance', 'Anticipo recibido'),
      dateField('date', 'Fecha de creación', date), dateField('delivery', 'Fecha de entrega', undefined, true),
      dateField('due', 'Fecha límite de liquidación', addDays(date, 30)),
      { ...field('advanceAt', 'Fecha y hora del anticipo', localInputTime(new Date().toISOString()), true), type: 'datetime-local' },
      choice('method', 'Método de pago inicial', paymentMethods), choice('account', 'Cuenta receptora del anticipo', accounts(book), undefined, true),
      choice('purchase', 'Compra o gasto vinculado', book.transactions.filter(item => item.expense > 0).map(item => [
        item.id, `${item.name} · ${item.date} · ${item.currency}`,
      ]), undefined, true),
      note('notes', 'Notas'), file('photo', 'Evidencia fotográfica opcional'),
    ]} onSave={async data => {
      const image = await photo(data, 'photo');
      const advance = readMoney(data, 'advance');
      if (advance < 0) throw new Error('El anticipo debe ser mayor o igual a cero.');
      const debt = receivableSchema.parse({
        ...stamp(), id, name: get(data, 'name'), personId: get(data, 'person'), kind: get(data, 'kind'), currency: get(data, 'currency'),
        description: get(data, 'description'), originalCost: get(data, 'cost') ? readMoney(data, 'cost') : undefined,
        price: readMoney(data, 'price'), date: get(data, 'date'), delivery: get(data, 'delivery') || undefined,
        due: get(data, 'due'), purchaseId: get(data, 'purchase') || undefined, notes: get(data, 'notes'), photo: image,
      });
      const advanceAt = get(data, 'advanceAt') ? new Date(get(data, 'advanceAt')) : new Date();
      if (advance && !Number.isFinite(advanceAt.getTime())) throw new Error('Ingresa una fecha válida para el anticipo.');
      await save(draft => createReceivable(draft, debt, advance ? {
        id: crypto.randomUUID(), amount: advance, receivedAt: advanceAt.toISOString(),
        method: paymentMethods.find(item => item === get(data, 'method')) ?? 'Efectivo',
        accountId: get(data, 'account') || undefined, reference: '', description: 'Anticipo inicial', photo: undefined,
      } : undefined));
    }}>
      {credit && <p>Crédito otorgado <strong><Amount value={credit.amount} currency={credit.currency} /></strong></p>}
    </Editor>
  </div>;
}

function DebtCard({ book, date, debt }: View & { debt: Receivable }) {
  const state = receivableState(book, debt, date);
  const tone = state === 'Liquidada' ? 'positive' : state === 'Vencida' ? 'error' : state === 'Próxima a vencer' ? 'warning' : 'quiet';
  const person = book.people.find(item => item.id === debt.personId);
  const next = expectedReceipts(book, debt)[0];
  return <Link className="panel receivable-card" to={'/deudas/cobro/' + debt.id}>
    <span className={`receivable-status ${tone}`}>{state}</span>
    <h2>{debt.name}</h2><p>{person?.name} · {debt.kind}</p>
    <p>Saldo pendiente</p><strong className="receivable-balance"><Amount value={debt.canceled ? 0 : outstandingReceivable(book, debt)} currency={debt.currency} /></strong>
    {!book.settings.hidden && <progress value={paidAmount(book, debt)} max={debt.price} aria-label="Progreso de liquidación" />}
    {next && <p>Próximo cobro {next.date} · <Amount value={next.pending} currency={debt.currency} /></p>}
  </Link>;
}

export function Receivables({ book, date }: View) {
  const [editing, setEditing] = useState<'person' | 'debt'>();
  const [currency, setCurrency] = useState(book.settings.currency);
  const [filter, setFilter] = useState<string>('Todas');
  const [search, setSearch] = useState('');
  const selection = book.receivables.filter(item => item.currency === currency);
  const active = selection.filter(item => activeReceivable(book, item));
  const receipts = active.flatMap(item => expectedReceipts(book, item));
  const upcoming = (days: number) => sum(receipts.filter(item => item.date >= date && item.date <= addDays(date, days)).map(item => item.pending));
  const needle = search.trim().toLocaleLowerCase('es-MX');
  const people = new Map(book.people.map(item => [item.id, item]));
  const rows = selection.filter(debt => {
    const status = receivableState(book, debt, date);
    const matches = filter === 'Todas' || (filter === 'Activas' && activeReceivable(book, debt)) ||
      (filter === 'Próximas a vencer' && status === 'Próxima a vencer') || (filter === 'Vencidas' && status === 'Vencida') ||
      (filter === 'Liquidadas' && status === 'Liquidada');
    const person = people.get(debt.personId);
    return matches && [debt.name, debt.description, person?.name, person?.phone].join(' ').toLocaleLowerCase('es-MX').includes(needle);
  });
  return <Page title="Deudas" subtitle="Cuentas por cobrar">
    <div className="actions receivable-actions"><Add onClick={() => setEditing('person')}>Registrar persona</Add>
      {book.people.length > 0 && <Add onClick={() => setEditing('debt')}>Nueva deuda</Add>}</div>
    {editing === 'person' && <PersonEditor close={() => setEditing(undefined)} />}
    {editing === 'debt' && <DebtEditor book={book} date={date} close={() => setEditing(undefined)} />}
    <label>Moneda del resumen<select value={currency} onChange={event => setCurrency(event.target.value as Receivable['currency'])}>
      {currencies.map(item => <option key={item}>{item}</option>)}
    </select></label>
    <section className="hero"><p>Total pendiente por cobrar</p><div className="balance"><Amount value={sum(active.map(item => outstandingReceivable(book, item)))} currency={currency} /></div></section>
    <div className="metrics">
      <Stat label="Importe original de deudas activas" amount={sum(active.map(item => item.price))} currency={currency} />
      <Stat label="Total recuperado" amount={sum(selection.map(item => paidAmount(book, item)))} currency={currency} />
      <Stat label="Crédito otorgado" amount={sum(selection.map(item => grantedAmount(book, item)))} currency={currency} />
      <Stat label="Cobros en 7 días" amount={upcoming(7)} currency={currency} />
      <Stat label="Cobros en 30 días" amount={upcoming(30)} currency={currency} />
      <Stat label="Importe vencido" amount={sum(receipts.filter(item => item.date < date).map(item => item.pending))} currency={currency} />
      <Stat label="Personas con deuda activa" amount={new Set(active.map(item => item.personId)).size} />
      <Stat label="Deudas liquidadas" amount={selection.filter(item => receivableState(book, item, date) === 'Liquidada').length} />
    </div>
    <div className="fields">
      <label>Estado<select value={filter} onChange={event => setFilter(event.target.value)}>{filters.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Buscar cuentas por cobrar<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nombre, teléfono o concepto" /></label>
    </div>
    {rows.length ? <div className="tile-grid">{rows.map(debt => <DebtCard key={debt.id} book={book} date={date} debt={debt} />)}</div> : <Empty>No hay cuentas por cobrar para esta selección.</Empty>}
    <section className="panel"><h2>Personas</h2>
      {book.people.filter(person => [person.name, person.phone].join(' ').toLocaleLowerCase('es-MX').includes(needle)).map(person =>
        <Link className="row" to={'/deudas/persona/' + person.id} key={person.id}><strong>{person.name}</strong>{person.phone && <span>{person.phone}</span>}</Link>)}
      {!book.people.length && <p>Registra una persona para agregar su primera deuda.</p>}
    </section>
  </Page>;
}

export function ReceivablePerson({ book, date }: View) {
  const { id } = useParams();
  const person = book.people.find(item => item.id === id);
  const [editing, setEditing] = useState<'person' | 'debt'>();
  if (!person) return <Page title="Persona"><Empty>La persona no existe.</Empty><Link to="/deudas">Volver a Deudas</Link></Page>;
  const debts = book.receivables.filter(item => item.personId === person.id);
  const active = debts.filter(item => activeReceivable(book, item));
  const settled = debts.filter(item => receivableState(book, item, date) === 'Liquidada');
  const timeline = debts.flatMap(debt => [
    ...book.receivableAudit.filter(item => item.receivableId === debt.id).map(item => ({
      id: item.id, at: item.date, label: item.kind, debt, amount: item.amount,
    })),
    ...paymentsFor(book, debt).map(item => ({ id: item.id, at: item.receivedAt, label: item.kind, debt, amount: paymentDelta(item) })),
  ]).sort((a, b) => b.at.localeCompare(a.at));
  return <Page title={person.name} subtitle={[person.location, person.phone].filter(Boolean).join(' · ')} action={<Link to="/deudas">Deudas</Link>}>
    <div className="actions receivable-actions"><button onClick={() => setEditing('person')}>Editar persona</button><Add onClick={() => setEditing('debt')}>Nueva deuda</Add></div>
    {editing === 'person' && <PersonEditor item={person} close={() => setEditing(undefined)} />}
    {editing === 'debt' && <DebtEditor book={book} date={date} personId={person.id} close={() => setEditing(undefined)} />}
    <div className="panel"><p>Persona registrada el {person.createdAt.slice(0, 10)}</p>{person.notes && <p>{person.notes}</p>}<Photo src={person.photo} label="Fotografía de la persona" /></div>
    <div className="metrics">
      <Stat label="Operaciones históricas" amount={debts.length} /><Stat label="Deudas activas" amount={active.length} /><Stat label="Deudas liquidadas" amount={settled.length} />
      {currencies.filter(currency => debts.some(debt => debt.currency === currency)).map(currency => {
        const rows = debts.filter(debt => debt.currency === currency);
        return <div className="panel metric" key={currency}><h2>{currency}</h2>
          <p>Crédito otorgado <Amount value={sum(rows.map(debt => grantedAmount(book, debt)))} currency={currency} /></p>
          <p>Total abonado <Amount value={sum(rows.map(debt => paidAmount(book, debt)))} currency={currency} /></p>
          <p>Saldo pendiente <Amount value={sum(rows.filter(debt => activeReceivable(book, debt)).map(debt => outstandingReceivable(book, debt)))} currency={currency} /></p>
        </div>;
      })}
    </div>
    <section className="panel"><h2>Próximos pagos</h2>
      {active.flatMap(debt => expectedReceipts(book, debt).map(item => ({ ...item, debt }))).filter(item => item.date >= date)
        .sort((a, b) => a.date.localeCompare(b.date)).map(item => <div className="row" key={item.id}><Link to={'/deudas/cobro/' + item.debt.id}>{item.debt.name}</Link><span>{item.date} · <Amount value={item.pending} currency={item.debt.currency} /></span></div>)}
    </section>
    <section className="tile-grid">{debts.map(debt => <DebtCard key={debt.id} book={book} date={date} debt={debt} />)}</section>
    <section className="panel"><h2>Historial cronológico</h2>
      {timeline.map(item => <div className="row" key={item.id}><div><Link to={'/deudas/cobro/' + item.debt.id}>{item.debt.name}</Link><p>{item.at.slice(0, 10)} · {item.label}</p></div>
        {item.amount !== undefined && <Amount value={item.amount} currency={item.debt.currency} />}</div>)}
    </section>
  </Page>;
}

function ScheduleEditor({ book, date, debt, item, close }: View & { debt: Receivable; item?: Installment; close: () => void }) {
  const save = useVault(state => state.save);
  const [useRemainder, setUseRemainder] = useState(false);
  const [shortcut, setShortcut] = useState('manual');
  const balance = unplannedAmount(book, debt);
  const last = installmentBalances(book, debt).filter(row => row.id !== item?.id).at(-1)?.date;
  return <Editor title={item ? 'Reprogramar cuota' : 'Programar cuota'} onClose={close} fields={[
    ...(shortcut === 'manual' ? [dateField('date', 'Fecha personalizada', item?.date ?? date)] : [
      choice('anchor', 'Calcular a partir de', [['today', 'Fecha actual'], ...(last ? [['previous', `Vencimiento anterior · ${last}`] as [string, string]] : [])], 'today'),
    ]),
    ...(item ? [moneyField('pending', 'Importe pendiente reprogramado', item.pending)] : useRemainder ? [] : [moneyField('amount', 'Importe esperado')]),
    note('notes', 'Notas', item?.notes),
  ]} onSave={data => save(draft => {
    const base = get(data, 'anchor') === 'previous' ? last ?? date : date;
    const expected = shortcut === 'manual' ? get(data, 'date') : addDays(base, Number(shortcut));
    const notes = get(data, 'notes');
    if (item) {
      rescheduleReceivableInstallment(draft, debt.id, item.id, expected, notes, readMoney(data, 'pending'));
    } else {
      const current = draft.receivables.find(row => row.id === debt.id)!;
      addReceivableInstallment(draft, debt.id, { date: expected, amount: useRemainder ? unplannedAmount(draft, current) : readMoney(data, 'amount'), notes });
    }
  })}>
    <label>Acceso rápido para la fecha<select value={shortcut} onChange={event => setShortcut(event.target.value)}>
      {[['manual', 'Fecha personalizada'], ['0', 'Hoy'], ['1', 'Mañana'], ['3', 'En 3 días'], ['7', 'En 7 días'], ['15', 'En 15 días'], ['30', 'En 30 días']].map(([value, label]) =>
        <option key={value} value={value}>{label}</option>)}
    </select></label>
    {!item && <button type="button" aria-pressed={useRemainder} onClick={() => setUseRemainder(value => !value)}>Liquidar saldo restante</button>}
    {!item && useRemainder && <p>Importe de la última cuota <Amount value={balance} currency={debt.currency} /></p>}
  </Editor>;
}

function localInputTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function ReceiptEditor({ book, debt, original, close }: { book: Book; debt: Receivable; original?: Payment; close: () => void }) {
  const save = useVault(state => state.save);
  const [id] = useState(() => crypto.randomUUID());
  const [at] = useState(() => localInputTime(original?.receivedAt ?? new Date().toISOString()));
  const quotas = installmentBalances(book, debt).filter(item => item.pending > 0 || original?.allocations.some(allocation => allocation.installmentId === item.id));
  return <Editor title={original ? 'Corregir cobro' : 'Registrar abono'} onClose={close} fields={[
    moneyField('amount', 'Importe recibido', original?.amount),
    { ...field('receivedAt', 'Fecha y hora real del pago', at), type: 'datetime-local' },
    choice('method', 'Método de pago', paymentMethods, original?.method),
    choice('account', 'Cuenta receptora', accounts(book, debt.currency), original?.accountId, true),
    ...(original?.kind === 'Anticipo' ? [] : [choice('installment', 'Aplicar primero a una cuota específica', quotas.map(item => [
      item.id, `${item.date} · ${book.settings.hidden ? '•••' : formatMoney(item.pending, debt.currency)}`,
    ]), original?.allocations[0]?.installmentId, true)]),
    field('reference', 'Referencia', original?.reference, true), note('description', 'Descripción', original?.description),
    file('photo', 'Evidencia opcional'), ...(original ? [field('reason', 'Motivo de corrección')] : []),
  ]} onSave={async data => {
    const receivedAt = new Date(get(data, 'receivedAt'));
    if (!Number.isFinite(receivedAt.getTime())) throw new Error('Ingresa una fecha y hora válidas.');
    const image = await photo(data, 'photo');
    const input = {
      id, amount: readMoney(data, 'amount'), receivedAt: receivedAt.toISOString(), method: paymentMethods.find(item => item === get(data, 'method')) ?? 'Efectivo',
      accountId: get(data, 'account') || undefined, installmentId: get(data, 'installment') || undefined,
      reference: get(data, 'reference'), description: get(data, 'description'), photo: image ?? original?.photo,
    };
    await save(draft => {
      if (original) correctReceivablePayment(draft, debt.id, original.id, get(data, 'reason'), input);
      else collectReceivable(draft, debt.id, input);
    });
  }}>
    <p>Selecciona una cuenta receptora para actualizar su saldo junto con el cobro.</p>
  </Editor>;
}

function whatsapp(phone: string, text: string, allowShare = false) {
  const number = phone.replace(/\D/g, '');
  if (/^\d{8,15}$/.test(number)) return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
  return allowShare ? `https://wa.me/?text=${encodeURIComponent(text)}` : undefined;
}

export function ReceivableDetail({ book, date }: View) {
  const { id } = useParams();
  const save = useVault(state => state.save);
  const [editor, setEditor] = useState<{ kind: 'collect' | 'schedule' | 'cancel' } |
    { kind: 'correct' | 'reverse'; payment: Payment } | { kind: 'reschedule'; installment: Installment }>();
  const editingSection = useRef<HTMLDivElement>(null);
  useEffect(() => { if (editor) editingSection.current?.scrollIntoView({ block: 'nearest' }); }, [editor]);
  const debt = book.receivables.find(item => item.id === id);
  if (!debt) return <Page title="Deuda"><Empty>La deuda no existe.</Empty><Link to="/deudas">Volver a Deudas</Link></Page>;
  const person = book.people.find(item => item.id === debt.personId)!;
  const installments = installmentBalances(book, debt);
  const payments = paymentsFor(book, debt);
  const reversals = new Set(payments.map(item => item.reverses));
  const active = activeReceivable(book, debt);
  const state = receivableState(book, debt, date);
  const balance = outstandingReceivable(book, debt);
  const unplanned = unplannedAmount(book, debt);
  const next = expectedReceipts(book, debt)[0];
  const price = (value: number) => formatMoney(value, debt.currency);
  const reminder = next ? whatsapp(person.phone,
    `Hola, ${person.name}. Te recuerdo el pago de ${debt.name}. Saldo pendiente: ${price(balance)}. Próximo pago: ${price(next.pending)} el ${next.date}.`) : undefined;
  const close = () => setEditor(undefined);
  let remaining = debt.price;
  const receiptHistory = payments.map(payment => {
    remaining = sum([remaining, -paymentDelta(payment)]);
    return { payment, remaining, totalPaid: sum([debt.price, -remaining]) };
  });
  const liquidated = state === 'Liquidada' ? receiptHistory.findLast(item => item.remaining === 0)?.payment : undefined;
  const timeline = [
    ...book.receivableAudit.filter(item => item.receivableId === debt.id).map(event => ({ at: event.createdAt, event })),
    ...receiptHistory.map(receipt => ({ at: receipt.payment.createdAt, receipt })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return <Page title={debt.name} subtitle={debt.kind} action={<Link to={'/deudas/persona/' + person.id}>{person.name}</Link>}>
    <section className="hero"><p>{state} · Saldo pendiente</p><div className="balance"><Amount value={debt.canceled ? 0 : balance} currency={debt.currency} /></div>
      <div className="hero-bottom"><div><span>Crédito otorgado</span><strong><Amount value={grantedAmount(book, debt)} currency={debt.currency} /></strong></div>
        <div><span>Total abonado</span><strong><Amount value={paidAmount(book, debt)} currency={debt.currency} /></strong></div></div>
      {!book.settings.hidden && <progress value={paidAmount(book, debt)} max={debt.price} aria-label="Progreso de liquidación" />}
    </section>
    {active && <div className="actions receivable-actions"><button className="primary" onClick={() => setEditor({ kind: 'collect' })}>Registrar abono</button>
      {reminder && <a className="button" href={reminder} target="_blank" rel="noopener noreferrer">Recordar por WhatsApp</a>}</div>}
    {editor && <div ref={editingSection}>
      {editor?.kind === 'collect' && <ReceiptEditor book={book} debt={debt} close={close} />}
      {editor?.kind === 'correct' && <ReceiptEditor key={editor.payment.id} book={book} debt={debt} original={editor.payment} close={close} />}
      {editor?.kind === 'schedule' && <ScheduleEditor book={book} date={date} debt={debt} close={close} />}
      {editor?.kind === 'reschedule' && <ScheduleEditor key={editor.installment.id} book={book} date={date} debt={debt} item={editor.installment} close={close} />}
      {editor?.kind === 'reverse' && <Editor title="Revertir cobro" fields={[field('reason', 'Motivo de reversión')]} button="Confirmar reversión" onClose={close}
        onSave={data => save(draft => reverseReceivablePayment(draft, debt.id, editor.payment.id, get(data, 'reason')))}>
        <p>La reversión se agrega al historial y ajusta la cuenta receptora vinculada.</p>
      </Editor>}
      {editor?.kind === 'cancel' && <Editor title="Cancelar deuda" fields={[field('reason', 'Motivo de cancelación')]} button="Confirmar cancelación" onClose={close}
        onSave={data => save(draft => cancelReceivable(draft, debt.id, get(data, 'reason')))}>
        <p>Se conserva el historial de los cobros ya registrados.</p>
      </Editor>}
    </div>}
    <section className="panel"><h2>Datos de la deuda</h2>
      <p>Precio acordado <Amount value={debt.price} currency={debt.currency} /></p>
      {debt.originalCost !== undefined && <p>Costo original <Amount value={debt.originalCost} currency={debt.currency} /> · Utilidad acordada <Amount value={debt.price - debt.originalCost} currency={debt.currency} /></p>}
      <p>Creación {debt.date}{debt.delivery && ` · Entrega ${debt.delivery}`} · Límite {debt.due}</p>
      {debt.purchaseId && <p>Compra vinculada · {book.transactions.find(item => item.id === debt.purchaseId)?.name}</p>}
      {debt.description && <p>{debt.description}</p>}{debt.notes && <p>{debt.notes}</p>}
      {debt.canceled && <p>Cancelada el {debt.canceled.date} · {debt.canceled.reason}</p>}
      {liquidated && <p>Liquidada el {new Date(liquidated.receivedAt).toLocaleDateString('es-MX', { timeZone: book.settings.timezone })}</p>}
      <Photo src={debt.photo} label="Evidencia de la deuda" />
    </section>
    <section className="panel"><h2>Plan de pagos</h2>
      {active && unplanned > 0 && <p className="receivable-status warning">Pendiente por programar <Amount value={unplanned} currency={debt.currency} />. El importe restante se espera en la fecha límite.</p>}
      {active && unplanned > 0 && <Add onClick={() => setEditor({ kind: 'schedule' })}>Programar cuota</Add>}
      {installments.map(item => <div className="panel" key={item.id}>
        <div className="spread"><strong>{item.date}</strong><span>{debt.canceled ? 'Cancelada' : !item.pending ? 'Pagada' : item.date < date ? 'Vencida' : item.received ? 'Parcial' : 'Programada'}</span></div>
        <p>Esperado <Amount value={item.amount} currency={debt.currency} /> · Recibido <Amount value={item.received} currency={debt.currency} /> · Pendiente <Amount value={item.pending} currency={debt.currency} /></p>
        {item.notes && <p>{item.notes}</p>}
        {active && item.pending > 0 && <button onClick={() => setEditor({ kind: 'reschedule', installment: item })}>Cambiar fecha</button>}
      </div>)}
      {!installments.length && <p>Sin cuotas programadas.</p>}
    </section>
    <section className="panel"><h2>Historial cronológico</h2>
      {timeline.map(entry => {
        if ('event' in entry) {
          const item = entry.event;
          return <div className="row" key={item.id}><div><strong>{item.kind}</strong><p>{item.date}{item.previousDate && ` · Antes ${item.previousDate}`}{item.expectedDate && ` · Fecha prevista ${item.expectedDate}`}</p>
            {item.description && <p>{item.description}</p>}</div>{item.amount !== undefined && <Amount value={item.amount} currency={debt.currency} />}</div>;
        }
        const { payment, remaining, totalPaid } = entry.receipt;
        const corrected = reversals.has(payment.id);
        const receipt = !corrected && payment.kind !== 'Reversión' ? whatsapp(person.phone, `Hola, ${person.name}. Comprobante de ${debt.name}. Fecha: ${new Date(payment.receivedAt).toLocaleString('es-MX', { timeZone: book.settings.timezone })}. Recibido: ${price(payment.amount)}. Total abonado: ${price(totalPaid)}. Saldo restante: ${price(remaining)}.`, true) : undefined;
        return <article className="panel" key={payment.id}>
          <div className="spread"><strong>{payment.kind}{corrected && ' · Revertido'}</strong><Amount value={paymentDelta(payment)} currency={debt.currency} /></div>
          <p>{new Date(payment.receivedAt).toLocaleString('es-MX', { timeZone: book.settings.timezone })} · {payment.method}
            {payment.accountId && ` · ${book.accounts.find(item => item.id === payment.accountId)?.name}`}</p>
          <p>Saldo después de la operación <Amount value={remaining} currency={debt.currency} /></p>
          {payment.reference && <p>Referencia {payment.reference}</p>}{payment.description && <p>{payment.description}</p>}
          {payment.allocations.map(allocation => <p key={allocation.installmentId}>Cuota del {allocation.expectedDate} · <Amount value={allocation.amount} currency={debt.currency} /></p>)}
          <Photo src={payment.photo} label="Evidencia del cobro" />
          {!corrected && payment.kind !== 'Reversión' && <div className="actions receivable-actions">
            {receipt && <a className="button" href={receipt} target="_blank" rel="noopener noreferrer">Compartir comprobante</a>}
            {!debt.canceled && <button onClick={() => setEditor({ kind: 'correct', payment })}>Corregir</button>}
            <button className="danger" onClick={() => setEditor({ kind: 'reverse', payment })}>Revertir</button>
          </div>}
        </article>;
      })}
    </section>
    {active && <button className="danger" onClick={() => setEditor({ kind: 'cancel' })}>Cancelar deuda</button>}
  </Page>;
}
