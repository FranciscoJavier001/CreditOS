import { occurrence } from '../domain/recurrence';
import { useState } from 'react';
import { assetSchema, budgetSchema, commitmentSchema, frequency, goalSchema, planSchema, stamp, transactionKinds, type Book, type Transaction } from '../domain/model';
import { addDays, decimal, dayDifference, monthEnd, monthStart, ratioMoney, sum } from '../domain/value';
import { deleteMovement, post, settled } from '../services/ledger';
import { budgetProgress, confirmInstallment, createPlan, events, goalRemaining, installments, newPlan } from '../services/planning';
import { Add, Amount, choice, currencies, dateField, Editor, Empty, field, get, numberField, Page } from '../app/ui';
import { useVault } from '../app/session';
import { moneyField, readMoney } from './instruments';

export function instruments(book: Book, currency?: string) {
  return [...book.accounts, ...book.cards].filter(item => !item.archived && (!currency || item.currency === currency)).map(item => [item.id, item.name + ' · ' + item.currency] as [string, string]);
}
type Settlement = { item: Book['commitments'][number]; date: string };
export function MovementEditor({ book, date, close, settlement }: { book: Book; date: string; close: () => void; settlement?: Settlement }) {
  const commitment = settlement?.item;
  const initial = commitment?.kind === 'Ingreso' ? 'Ingreso' : commitment && book.cards.some(c => c.id === commitment.instrumentId) ? 'Compra' : 'Gasto';
  const [kind, setKind] = useState<Transaction['kind']>(initial);
  const save = useVault(state => state.save);
  const [id] = useState(() => crypto.randomUUID());
  const list = instruments(book, commitment?.currency);
  const cards = list.filter(([key]) => book.cards.some(card => card.id === key));
  const accounts = list.filter(([key]) => book.accounts.some(account => account.id === key));
  const from = ['Gasto', 'Compra', 'Pago de tarjeta', 'Transferencia', 'Comisión', 'Interés', 'Disposición', 'Compra a MSI'].includes(kind);
  const pendingAdjustments = book.adjustments.filter(row => row.field === 'Saldo' && !book.transactions.some(t => t.matchedAdjustments.includes(row.id)))
    .map(row => [row.id, (list.find(([id]) => id === row.instrumentId)?.[1] ?? 'Instrumento') + ' · ' + (book.settings.hidden ? '•••' : decimal(row.difference)) + ' · ' + row.createdAt.slice(0, 10)] as [string,string]);
  const to = ['Ingreso', 'Pago de tarjeta', 'Transferencia', 'Cashback', 'Ajuste', 'Disposición'].includes(kind);
  return <Editor key={kind} title={commitment ? 'Liquidar compromiso' : 'Registrar movimiento'} onClose={close} fields={[
    field('name', 'Descripción', commitment?.name), moneyField('amount', 'Importe', commitment ? commitment.amount - settled(book, commitment.id, settlement.date) : 0),
    choice('currency', 'Moneda', commitment ? [commitment.currency] : currencies, commitment?.currency ?? book.settings.currency),
    dateField('date', 'Fecha efectiva', date),
    ...(from ? [choice('from', 'Origen', ['Compra', 'Disposición', 'Compra a MSI'].includes(kind) ? cards : ['Gasto', 'Transferencia', 'Pago de tarjeta'].includes(kind) ? accounts : list, commitment?.instrumentId)] : []),
    ...(to ? [choice('to', 'Destino', kind === 'Pago de tarjeta' ? cards : ['Ingreso', 'Transferencia', 'Disposición'].includes(kind) ? accounts : list, commitment?.instrumentId)] : []),
    ...(kind === 'Pago de tarjeta' ? [choice('cycle', 'Aplicar a ciclo', book.cycles.map(c => [c.id, (book.cards.find(card => card.id === c.cardId)?.name ?? '') + ' · ' + c.due]), undefined, true)] : []),
    ...(kind === 'Reembolso' ? [choice('refund', 'Gasto original', book.transactions.filter(t => t.expense > 0 && t.kind !== 'Compra a MSI').map(t => [t.id, t.name + ' · ' + t.date]))] : []),
    ...(kind === 'Compra a MSI' ? [numberField('months', 'Mensualidades', 12, 1, 120), dateField('first', 'Primer cargo', addDays(date, 30))] : []),
    choice('category', 'Categoría', book.settings.categories, commitment?.category, true), field('project', 'Negocio o proyecto', '', true),
    field('reference', 'Referencia única del banco', '', true), field('notes', 'Notas', commitment?.notes, true),
    ...(kind !== 'Ajuste' && pendingAdjustments.length ? [
      choice('adjustment1', 'Vincular ajuste de saldo ya registrado', pendingAdjustments, undefined, true),
      ...(from && to ? [choice('adjustment2', 'Vincular segundo ajuste si ambos saldos se actualizaron', pendingAdjustments, undefined, true)] : []),
    ] : []),
  ]} onSave={data => save(draft => {
    const input = { id, name: get(data, 'name'), amount: readMoney(data, 'amount'), currency: get(data, 'currency') as Transaction['currency'],
      date: get(data, 'date'), kind, from: get(data, 'from') || undefined, to: get(data, 'to') || undefined, category: get(data, 'category'),
      project: get(data, 'project'), notes: get(data, 'notes'), reference: get(data, 'reference'), cycleId: get(data, 'cycle') || undefined,
      matchedAdjustments: [get(data, 'adjustment1'), get(data, 'adjustment2')].filter(Boolean),
      refundId: get(data, 'refund') || undefined, commitmentId: commitment?.id, occurrence: settlement?.date };
    if (kind === 'Compra a MSI') {
      const plan = planSchema.parse({ ...newPlan(), transactionId: id, name: input.name, notes: input.notes, original: input.amount, financed: input.amount,
        cardId: input.from, currency: input.currency, months: Number(get(data, 'months')), purchased: input.date, first: get(data, 'first'), annualRate: 0 });
      if (plan.first < plan.purchased) throw new Error('El primer cargo debe ser posterior o igual a la compra.');
      post(draft, input);
      draft.plans.push(plan);
    } else post(draft, input);
  })}><label>Tipo de movimiento<select value={kind} onChange={event => setKind(event.target.value as Transaction['kind'])}>
    {(commitment ? commitment.kind === 'Ingreso' ? ['Ingreso'] : ['Gasto', 'Compra'] : transactionKinds).map(kind => <option key={kind}>{kind}</option>)}
  </select></label></Editor>;
}
function MovementCalculator({ book, date }: { book: Book; date: string }) {
  const [income, setIncome] = useState(false);
  const [amount, setAmount] = useState('');
  const [saved, setSaved] = useState('');
  const [revision, setRevision] = useState(0);
  const save = useVault(state => state.save);
  const options = (income ? book.accounts : [...book.accounts, ...book.cards])
    .filter(item => !item.archived);

  return <div className="movement-calculator">
    <Editor key={revision} title="Calculadora de movimientos" button={income ? 'Registrar ingreso' : 'Registrar gasto'} fields={[
      choice(income ? 'destination' : 'source', income ? '¿Dónde depositas el ingreso?' : '¿De dónde pagas?', [
        ['', 'Selecciona una opción'],
        ...options.map(item => [item.id, `${item.name} · ${'limit' in item ? 'Tarjeta' : 'Cuenta'} · ${item.currency}`] as [string, string]),
      ]),
      field('name', 'Descripción', '', true),
    ]} onSave={async data => {
      setSaved('');
      const instrumentId = get(data, income ? 'destination' : 'source');
      const id = crypto.randomUUID();
      await save(draft => {
        const account = draft.accounts.find(item => item.id === instrumentId && !item.archived);
        const card = income ? undefined : draft.cards.find(item => item.id === instrumentId && !item.archived);
        const instrument = account ?? card;
        if (!instrument) throw new Error('Selecciona una cuenta o tarjeta activa.');
        const kind = income ? 'Ingreso' : card ? 'Compra' : 'Gasto';
        post(draft, {
          id, kind, date, amount: readMoney(data, 'amount'), currency: instrument.currency,
          name: get(data, 'name') || (income ? 'Ingreso' : 'Gasto'), category: '', project: '', reference: '', notes: '',
          from: income ? undefined : instrument.id, to: income ? instrument.id : undefined,
        });
      });
      setAmount('');
      setRevision(value => value + 1);
      setSaved(income ? 'Ingreso registrado.' : 'Gasto registrado.');
    }}>
      <div className="actions" role="group" aria-label="Tipo de movimiento">
        <button type="button" aria-pressed={!income} className={income ? undefined : 'primary'} onClick={() => { setIncome(false); setSaved(''); }}>Gasto</button>
        <button type="button" aria-pressed={income} className={income ? 'primary' : undefined} onClick={() => { setIncome(true); setSaved(''); }}>Ingreso</button>
      </div>
      <label>Importe<input className="movement-amount" name="amount" inputMode="decimal" placeholder="0.00" value={amount}
        onChange={event => { setAmount(event.target.value); setSaved(''); }} required /></label>
      <div className="movement-keypad" role="group" aria-label="Teclado numérico">
        {['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'].map(key =>
          <button key={key} type="button" aria-label={key === '⌫' ? 'Borrar último dígito' : key === '.' ? 'Punto decimal' : undefined} onClick={() => {
            setSaved('');
            setAmount(value => {
              if (key === '⌫') return value.slice(0, -1);
              if (key === '.') return /[.,]/.test(value) ? value : (value || '0') + key;
              return /[.,]\d{2}$/.test(value) ? value : value + key;
            });
          }}>{key}</button>)}
      </div>
      {!options.length && <p>{income ? 'Agrega una cuenta activa para registrar el ingreso.' : 'Agrega una cuenta o tarjeta activa para registrar el gasto.'}</p>}
    </Editor>
    {saved && <p role="status">{saved}</p>}
  </div>;
}

export function Movements({ book, date }: { book: Book; date: string }) {
  const [search, setSearch] = useState('');
  const save = useVault(state => state.save);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const records = book.transactions.filter(t => [t.name, t.kind, t.category, t.reference].join(' ').toLowerCase().includes(search.toLowerCase()))
    .slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  return <Page title="Movimientos" subtitle="Registro de operaciones y conciliación bancaria.">
    <MovementCalculator book={book} date={date} />
    <label>Buscar<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Descripción, categoría o referencia" /></label>
    {!records.length && <Empty>{search ? 'Sin coincidencias.' : 'Los saldos iniciales se registran en Cuentas y Tarjetas. Aquí aparecen tus operaciones.'}</Empty>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="panel">{records.map(t => <div className="row" key={t.id}>
      <div><strong>{t.name}</strong><p>{t.date} · {t.kind}{t.category && ' · ' + t.category}</p><small>{t.entries.map(entry => [...book.accounts, ...book.cards].find(item => item.id === entry.instrumentId)?.name).join(' → ')}</small></div>
      <div className="right"><strong><Amount value={t.amount} currency={t.currency} /></strong><label className="check"><input type="checkbox" checked={t.reconciled} onChange={event => {
        const checked = event.target.checked;
        setError('');
        void save(draft => { const item = draft.transactions.find(item => item.id === t.id); if (!item) return; item.reconciled = checked; item.updatedAt = new Date().toISOString(); }).catch(cause => setError(cause.message));
      }} />Conciliado</label><button type="button" className="danger movement-delete" aria-label={`Eliminar movimiento: ${t.name}`} disabled={deleting !== null} onClick={async () => {
        const plan = book.plans.some(item => item.transactionId === t.id);
        const confirmation = `¿Eliminar «${t.name}» del ${t.date}?` + (plan ? ' También se eliminará su plan de mensualidades.' : '');
        if (!window.confirm(confirmation)) return;
        setDeleting(t.id);
        setError('');
        try {
          await save(draft => deleteMovement(draft, t.id));
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'No se pudo eliminar el movimiento.');
        } finally {
          setDeleting(null);
        }
      }}>Eliminar</button></div></div>)}</div>
  </Page>;
}
export function Commitments({ book, date, income }: { book: Book; date: string; income: boolean }) {
  const [editing, setEditing] = useState<Book['commitments'][number] | true | null>(null);
  const [settling, setSettling] = useState<Settlement | null>(null);
  const save = useVault(state => state.save);
  const item = editing === true ? undefined : editing ?? undefined;
  const rows = book.commitments.filter(item => (item.kind === 'Ingreso') === income);
  const upcoming = events(book, addDays(date, -365), addDays(date, 90), date);
  return <Page title={income ? 'Ingresos' : 'Gastos y obligaciones'} subtitle={income ? 'Ingresos esperados, confirmados y recibidos.' : 'Pagos programados, servicios y suscripciones.'} action={<Add onClick={() => setEditing(true)}>{income ? 'Nuevo ingreso' : 'Nueva obligación'}</Add>}>
    {editing && <Editor title={income ? 'Datos del ingreso' : 'Datos de la obligación'} onClose={() => setEditing(null)} fields={[
      field('name', 'Nombre', item?.name), choice('kind', 'Tipo', income ? ['Ingreso'] : ['Obligación', 'Suscripción'], item?.kind),
      moneyField('amount', 'Importe', item?.amount), choice('currency', 'Moneda', item ? [item.currency] : currencies, item?.currency ?? book.settings.currency),
      dateField('date', 'Fecha esperada', item?.date ?? date), choice('frequency', 'Frecuencia', frequency.options, item?.frequency),
      numberField('interval', 'Días entre ocurrencias personalizadas', item?.intervalDays ?? 30, 1, 365),
      choice('status', 'Estado', [...(income ? ['Proyectado', 'Confirmado'] : ['Pendiente', 'Programado']), ...(item && ['Recibido','Pagado'].includes(item.status) ? [item.status] : []), 'Cancelado'], item?.status),
      choice('instrument', income ? 'Cuenta de destino' : 'Método de pago', instruments(book).filter(([id]) => !income || book.accounts.some(a => a.id === id)), item?.instrumentId, true),
      choice('category', 'Categoría', book.settings.categories, item?.category, true), field('subcategory', 'Subcategoría', item?.subcategory, true),
      choice('priority', 'Prioridad', ['Baja', 'Normal', 'Alta'], item?.priority ?? 'Normal'), field('notes', 'Notas', item?.notes, true),
    ]} onSave={data => save(draft => {
      const updated = commitmentSchema.parse({ ...(item ?? stamp()), updatedAt: new Date().toISOString(), name: get(data, 'name'), kind: get(data, 'kind'),
        amount: readMoney(data, 'amount'), currency: get(data, 'currency'), date: get(data, 'date'), frequency: get(data, 'frequency'), intervalDays: Number(get(data, 'interval')),
        status: get(data, 'status'), instrumentId: get(data, 'instrument') || undefined, category: get(data, 'category'), subcategory: get(data, 'subcategory'), priority: get(data, 'priority'), notes: get(data, 'notes') });
      const instrument = [...draft.accounts, ...draft.cards].find(instrument => instrument.id === updated.instrumentId);
      if (instrument && instrument.currency !== updated.currency) throw new Error('El método y el compromiso deben usar la misma moneda.');
      if (item && draft.transactions.some(t => t.commitmentId === item.id) && (item.date !== updated.date || item.frequency !== updated.frequency || item.intervalDays !== updated.intervalDays || item.kind !== updated.kind || item.amount !== updated.amount)) {
        throw new Error('Los términos de una serie con pagos registrados son fijos. Cancela la serie para crear otra.');
      }
      draft.commitments = [...draft.commitments.filter(record => record.id !== updated.id), updated];
    })} />}
    {settling && <MovementEditor book={book} date={date} settlement={settling} close={() => setSettling(null)} />}
    {!rows.length && <Empty>{income ? 'Programa un ingreso para incluirlo en las proyecciones.' : 'Registra servicios, suscripciones y otros compromisos con vencimiento.'}</Empty>}
    <div className="tile-grid">{rows.map(item => {
      const occurrences = upcoming.filter(event => event.source === item.id);
      const event = occurrences.find(event => event.date >= date) ?? occurrences.at(-1);
      const effective = book.transactions.filter(t => t.commitmentId === item.id).at(-1);
      const open = !['Cancelado', 'Pagado', 'Recibido'].includes(item.status);
      const upcomingDate = event?.date ?? occurrence(item, 0)!;
      const applied = settled(book, item.id, upcomingDate);
      return <article className="panel" key={item.id}><div className="spread"><span className="kicker">{item.kind}</span><button onClick={() => setEditing(item)}>Editar</button></div>
        <h3>{item.name}</h3><strong><Amount value={event?.amount ?? item.amount} currency={item.currency} /></strong>
        <p>{upcomingDate} · {item.frequency} · {open && applied ? 'Pagado parcialmente' : open && upcomingDate < date ? income ? 'Retrasado' : 'Vencido' : item.status}</p>
        {effective && <p>Último movimiento {effective.date}</p>}
        {open && <button onClick={() => setSettling({ item, date: upcomingDate })}>{income ? 'Registrar abono' : 'Registrar pago'}</button>}
        {open && item.frequency !== 'Única' && occurrences.length > 1 && <details><summary>Ver otras fechas pendientes</summary>
          {occurrences.filter(record => record.date !== upcomingDate).map(record => <div className="row" key={record.id}>
            <div>{record.date}<p><Amount value={record.amount} currency={item.currency} /></p></div>
            <button onClick={() => setSettling({ item, date: record.date })}>Registrar</button>
          </div>)}
        </details>}
      </article>;
    })}</div>
  </Page>;
}
export function Plans({ book, date }: { book: Book; date: string }) {
  const [adding, setAdding] = useState(false);
  const [assignment, setAssignment] = useState<{ id: string; date: string } | null>(null);
  const save = useVault(state => state.save);
  return <Page title="Meses sin intereses" subtitle="Compras financiadas y calendario de mensualidades." action={<Add onClick={() => setAdding(true)}>Nueva compra</Add>}>
    {adding && <Editor title="Compra financiada" onClose={() => setAdding(false)} fields={[
      field('name', 'Descripción'), choice('card', 'Tarjeta', instruments(book).filter(([key]) => book.cards.some(card => card.id === key))),
      moneyField('original', 'Importe original'), moneyField('financed', 'Importe total financiado', 0, true), moneyField('rate', 'Tasa anual (%)'),
      numberField('months', 'Mensualidades', 12, 1, 120), dateField('purchase', 'Fecha de compra', date), dateField('first', 'Primer cargo', addDays(date, 30)),
      choice('category', 'Categoría', book.settings.categories, undefined, true), field('notes', 'Notas', '', true),
    ]} onSave={data => save(draft => {
      const card = draft.cards.find(card => card.id === get(data, 'card'));
      const original = readMoney(data, 'original');
      const plan = planSchema.parse({ ...newPlan(), name: get(data, 'name'), notes: get(data, 'notes'), cardId: card?.id, currency: card?.currency,
        original, financed: get(data, 'financed') ? readMoney(data, 'financed') : original, months: Number(get(data, 'months')),
        purchased: get(data, 'purchase'), first: get(data, 'first'), annualRate: readMoney(data, 'rate') });
      createPlan(draft, plan, get(data, 'category'));
    })} />}
    {assignment && <Editor title="Confirmar mensualidad pagada" onClose={() => setAssignment(null)} fields={[
      choice('payment', 'Pago de tarjeta registrado', book.transactions.filter(t => t.kind === 'Pago de tarjeta' && t.entries.some(entry => entry.instrumentId === book.plans.find(plan => plan.id === assignment.id)?.cardId)).map(t => [t.id, t.date + ' · ' + t.name])),
    ]} onSave={data => save(draft => confirmInstallment(draft, assignment.id, assignment.date, get(data, 'payment')))}>
      <p>Vincula un pago existente para actualizar el plan sin cambiar el saldo de la tarjeta.</p>
    </Editor>}
    {!book.plans.length && <Empty>Las compras financiadas generan un calendario de cargos estimados.</Empty>}
    {book.plans.map(plan => {
      const schedule = installments(plan);
      const unpaid = schedule.filter(payment => !plan.confirmed.some(link => link.installment === payment.date));
      return <article className="panel" key={plan.id}><h2>{plan.name}</h2><p>{book.cards.find(card => card.id === plan.cardId)?.name} · {plan.months} mensualidades · Último cargo estimado {schedule.at(-1)?.date}</p>
        <p>{plan.confirmed.length} pagadas · {unpaid.length} pendientes · <Amount value={sum(unpaid.map(payment => payment.amount))} currency={plan.currency} /></p>
        <details><summary>Ver calendario y montos</summary>{schedule.map(payment => <div className="row" key={payment.date}><span>{payment.date} · {plan.confirmed.some(link => link.installment === payment.date) ? 'Pagada' : 'Pendiente'}</span><Amount value={payment.amount} currency={plan.currency} />{unpaid.includes(payment) && <button onClick={() => setAssignment({ id: plan.id, date: payment.date })}>Vincular pago</button>}</div>)}</details></article>;
    })}
  </Page>;
}

export function Budgets({ book, date }: { book: Book; date: string }) {
  const [editing, setEditing] = useState<Book['budgets'][number] | true | null>(null);
  const save = useVault(state => state.save);
  const model = editing === true ? undefined : editing ?? undefined;
  return <Page title="Presupuestos" subtitle="Seguimiento del gasto por periodo, categoría, cuenta o proyecto." action={<Add onClick={() => setEditing(true)}>Nuevo presupuesto</Add>}>
    {editing && <Editor title="Datos del presupuesto" onClose={() => setEditing(null)} fields={[
      field('name', 'Nombre', model?.name), moneyField('amount', 'Asignación', model?.amount), choice('currency', 'Moneda', currencies, model?.currency ?? book.settings.currency),
      dateField('start', 'Inicio', model?.start ?? monthStart(date)), dateField('end', 'Fin', model?.end ?? monthEnd(date)),
      choice('category', 'Categoría', book.settings.categories, model?.category, true), field('project', 'Negocio o proyecto', model?.project, true),
      choice('instrument', 'Cuenta o tarjeta', instruments(book), model?.instrumentId, true), numberField('threshold', 'Umbral de alerta (%)', model?.threshold ?? 80, 1, 100), field('notes', 'Notas', model?.notes, true),
    ]} onSave={data => save(draft => {
      const next = budgetSchema.parse({ ...(model ?? stamp()), updatedAt: new Date().toISOString(), name: get(data, 'name'), currency: get(data, 'currency'), amount: readMoney(data, 'amount'),
        start: get(data, 'start'), end: get(data, 'end'), category: get(data, 'category'), project: get(data, 'project'), instrumentId: get(data, 'instrument') || undefined,
        threshold: Number(get(data, 'threshold')), notes: get(data, 'notes') });
      if (next.end < next.start) throw new Error('El fin debe ser posterior al inicio.');
      const instrument = [...draft.accounts, ...draft.cards].find(item => item.id === next.instrumentId);
      if (instrument && instrument.currency !== next.currency) throw new Error('La moneda del instrumento debe coincidir con el presupuesto.');
      draft.budgets = [...draft.budgets.filter(item => item.id !== next.id), next];
    })} />}
    {!book.budgets.length && <Empty>Crea un presupuesto para seguir el gasto registrado durante un periodo.</Empty>}
    <div className="tile-grid">{book.budgets.map(item => {
      const progress = budgetProgress(book, item, date);
      return <div className="panel" key={item.id}><div className="spread"><h3>{item.name}</h3><button onClick={() => setEditing(item)}>Editar</button></div>
        <p>{item.start} a {item.end}</p><strong><Amount value={progress.spent} currency={item.currency} /> / <Amount value={item.amount} currency={item.currency} /></strong>
        {!book.settings.hidden && <progress max={100} value={Math.max(0, Math.min(100, progress.percent))} aria-label="Presupuesto consumido" />}
        <p>{book.settings.hidden ? '•••' : progress.percent.toFixed(1) + ' %'} · Restante <Amount value={progress.remaining} currency={item.currency} /></p>
        <p>Ritmo diario <Amount value={progress.pace} currency={item.currency} /> · Proyección <Amount value={progress.forecast} currency={item.currency} /></p></div>;
    })}</div>
  </Page>;
}

export function Assets({ book, date }: { book: Book; date: string }) {
  const [editing, setEditing] = useState<Book['assets'][number] | true | null>(null);
  const save = useVault(state => state.save);
  const model = editing === true ? undefined : editing ?? undefined;
  return <Page title="Inversiones y patrimonio" subtitle="Valuaciones manuales de tus activos y pasivos." action={<Add onClick={() => setEditing(true)}>Nuevo registro</Add>}>
    {editing && <Editor title="Registro patrimonial" onClose={() => setEditing(null)} fields={[
      field('name', 'Nombre', model?.name), choice('kind', 'Clase', assetSchema.shape.kind.options, model?.kind), field('type', 'Tipo de activo o pasivo', model?.type, true),
      choice('currency', 'Moneda', currencies, model?.currency ?? book.settings.currency), moneyField('capital', 'Capital aportado', model?.capital), moneyField('value', 'Valor actual', model?.value),
      dateField('date', 'Fecha de valuación', model?.valuation ?? date), field('availability', 'Disponibilidad', model?.availability, true), field('notes', 'Notas', model?.notes, true),
    ]} onSave={data => save(draft => {
      const item = assetSchema.parse({ ...(model ?? stamp()), updatedAt: new Date().toISOString(), name: get(data, 'name'), kind: get(data, 'kind'), type: get(data, 'type'),
        currency: get(data, 'currency'), capital: readMoney(data, 'capital'), value: readMoney(data, 'value'), valuation: get(data, 'date'), availability: get(data, 'availability'), notes: get(data, 'notes') });
      draft.assets = [...draft.assets.filter(record => record.id !== item.id), item];
    })} />}
    {!book.assets.length && <Empty>Registra inversiones, bienes y otros pasivos para completar tu patrimonio.</Empty>}
    <div className="tile-grid">{book.assets.map(item => <div className="panel" key={item.id}><div className="spread"><h3>{item.name}</h3><button onClick={() => setEditing(item)}>Editar</button></div>
      <p>{item.kind} · {item.type} · {item.valuation}</p><strong><Amount value={item.value} currency={item.currency} /></strong>
      {item.kind !== 'Pasivo' && <p>Variación <Amount value={item.value - item.capital} currency={item.currency} /></p>}</div>)}</div>
  </Page>;
}
export function Goals({ book, date }: { book: Book; date: string }) {
  const [editing, setEditing] = useState<Book['goals'][number] | true | null>(null);
  const [contribution, setContribution] = useState<string | null>(null);
  const save = useVault(state => state.save);
  const model = editing === true ? undefined : editing ?? undefined;
  return <Page title="Objetivos" subtitle="Metas, aportaciones y fechas objetivo." action={<Add onClick={() => setEditing(true)}>Nuevo objetivo</Add>}>
    {editing && <Editor title="Datos del objetivo" onClose={() => setEditing(null)} fields={[
      field('name', 'Nombre', model?.name), field('type', 'Tipo de objetivo', model?.type, true), moneyField('target', 'Meta', model?.target),
      choice('currency', 'Moneda', model?.contributions.length ? [model.currency] : currencies, model?.currency ?? book.settings.currency),
      dateField('date', 'Fecha objetivo', model?.date ?? addDays(date, 90)), field('notes', 'Notas', model?.notes, true),
    ]} onSave={data => save(draft => {
      const next = goalSchema.parse({ ...(model ?? stamp()), updatedAt: new Date().toISOString(), name: get(data, 'name'), type: get(data, 'type'), target: readMoney(data, 'target'),
        currency: get(data, 'currency'), date: get(data, 'date'), notes: get(data, 'notes'), contributions: model?.contributions ?? [] });
      draft.goals = [...draft.goals.filter(item => item.id !== next.id), next];
    })} />}
    {contribution && <Editor title="Registrar aportación" onClose={() => setContribution(null)} fields={[moneyField('amount', 'Importe'), dateField('date', 'Fecha efectiva', date)]} onSave={data => save(draft => {
      const item = draft.goals.find(item => item.id === contribution)!;
      const effective = get(data, 'date');
      if (effective > date) throw new Error('La aportación debe haberse realizado.');
      item.contributions.push({ amount: readMoney(data, 'amount'), date: effective });
      item.updatedAt = new Date().toISOString();
    })}><p>La aportación actualiza el seguimiento de la meta. Registra por separado cualquier transferencia entre cuentas.</p></Editor>}
    {!book.goals.length && <Empty>Agrega una meta para calcular cuánto falta y registrar tus aportaciones.</Empty>}
    <div className="tile-grid">{book.goals.map(item => {
      const remaining = goalRemaining(book, item.id);
      return <div className="panel" key={item.id}><div className="spread"><h3>{item.name}</h3><button onClick={() => setEditing(item)}>Editar</button></div>
        <p>{item.date} · {remaining ? date > item.date ? 'Fecha superada' : 'En curso' : 'Completado'}</p>
        {!book.settings.hidden && <progress max={item.target} value={item.target - remaining} aria-label="Progreso del objetivo" />}
        <p>Restante <Amount value={remaining} currency={item.currency} /> de <Amount value={item.target} currency={item.currency} /></p>
        <p>Requerido por mes <Amount value={ratioMoney(remaining, 1, Math.max(1, Math.ceil(dayDifference(date, item.date) / 30)))} currency={item.currency} /></p>
        <details><summary>Aportaciones ({item.contributions.length})</summary>{item.contributions.map((entry, index) => <div className="row" key={index}><span>{entry.date}</span><Amount value={entry.amount} currency={item.currency} /></div>)}</details>
        <button onClick={() => setContribution(item.id)}>Aportar</button></div>;
    })}</div>
  </Page>;
}
