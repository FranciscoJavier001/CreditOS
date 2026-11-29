import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Bell, CalendarDays, CreditCard, Landmark, Wallet } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { type Book } from '../domain/model';
import { addDays, addMonths, dayDifference, formatMoney, monthEnd, monthStart, sum } from '../domain/value';
import { summarize } from '../services/ledger';
import { alerts, events, goalRemaining, project, type Event } from '../services/planning';
import { Amount, Empty, Page } from '../app/ui';
import { useVault } from '../app/session';
import { CardView } from './instruments';

export function EventRows({ list }: { list: Event[] }) {
  if (!list.length) return <p className="quiet">Sin eventos en este periodo.</p>;
  return <div>{list.map(event => <div className="row event" key={event.id}>
    <span className={'event-icon ' + (event.kind === 'Ingreso' ? 'positive' : event.kind.includes('tarjeta') ? 'warning' : '')}><CalendarDays size={17} /></span>
    <div><strong>{event.name}</strong><p>{event.date} · {event.kind}{event.estimated ? ' · Estimado' : ''}</p></div>
    {event.amount !== 0 && <strong className="right"><Amount value={event.amount} /></strong>}
  </div>)}</div>;
}
const metrics = {
  liquidity: 'Liquidez', worth: 'Patrimonio', debt: 'Deuda', limit: 'Límite', credit: 'Crédito disponible', utilization: 'Utilización', income: 'Ingresos', expense: 'Gastos',
} as const;
export function Trend({ book, date }: { book: Book; date: string }) {
  const [period, setPeriod] = useState('30');
  const [metric, setMetric] = useState<keyof typeof metrics>('liquidity');
  const rows = book.snapshots.filter(snapshot => snapshot.currency === book.settings.currency && (period === 'all' || snapshot.date >= addDays(date, -Number(period))))
    .slice().sort((a, b) => a.date.localeCompare(b.date));
  const visible = rows.filter(row => row[metric] !== null);
  const visualize = (value: number) => metric === 'utilization' ? value.toFixed(1) + ' %' : formatMoney(value, book.settings.currency);
  return <section className="panel"><div className="spread wrap"><div><h2>Evolución financiera</h2><p>Historial de tus saldos registrados</p></div>
    <select aria-label="Indicador" value={metric} onChange={e => setMetric(e.target.value as keyof typeof metrics)}>{Object.entries(metrics).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select>
    <select aria-label="Periodo histórico" value={period} onChange={e => setPeriod(e.target.value)}>{[['7','7 días'],['30','30 días'],['90','90 días'],['183','6 meses'],['365','12 meses'],['all','Histórico']].map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></div>
    {book.settings.hidden ? <Empty>Importes ocultos.</Empty> : visible.length < 2 ? <div className="chart-placeholder"><Activity size={26} /><p>{visible.length ? 'La gráfica aparecerá con registros de dos fechas.' : 'Todavía no hay datos para este indicador.'}</p></div> :
      <div className="chart"><ResponsiveContainer width="100%" height={200}><AreaChart data={rows} margin={{ left: 5, right: 12, top: 12, bottom: 0 }}>
        <CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="date" tickFormatter={value => value.slice(5)} minTickGap={24} />
        <YAxis hide /><Tooltip formatter={value => visualize(Number(value))} /><Area dataKey={metric} name={metrics[metric]} stroke="var(--accent)" fill="var(--accent)" fillOpacity={.15} type="linear" />
        {metric === 'income' && <Area dataKey="expense" name="Gastos" stroke="#f49986" fill="#f49986" fillOpacity={.12} type="linear" />}
      </AreaChart></ResponsiveContainer>
      <details><summary>Ver datos históricos</summary>{rows.map(item => <div key={item.date} className="row"><span>{item.date}</span><span>{item[metric] === null ? 'Sin determinar' : visualize(item[metric])}</span></div>)}</details></div>}
  </section>;
}

export function Dashboard({ book, date }: { book: Book; date: string }) {
  const totals = summarize(book, date);
  const upcoming = events(book, date, addDays(date, 30), date);
  const overdue = events(book, addDays(date, -365), addDays(date, -1), date).filter(e => !e.estimated || e.kind === 'Pago de tarjeta');
  const outflow = sum([...overdue, ...upcoming].map(event => Math.max(0, -event.cash)));
  const projected = project(book, date, 'Base', undefined, 30).months.at(-1)?.liquidity ?? null;
  const monthPayments = sum(events(book, monthStart(date), monthEnd(date), date).filter(e => e.kind === 'Pago de tarjeta' || e.kind === 'Obligación' || e.kind === 'Suscripción' || (e.kind === 'Mensualidad' && e.cash < 0)).map(e => e.amount));
  const capacity = totals.liquidity === null ? null : Math.max(0, sum([totals.liquidity, -outflow]));
  const priority = alerts(book, date);
  const cards = book.cards.filter(card => !card.archived && card.currency === book.settings.currency);
  const buckets = new Map<string, number>();
  for (const t of book.transactions.filter(t => t.currency === book.settings.currency && t.date.startsWith(date.slice(0, 7)))) {
    if (t.expense) buckets.set(t.category || 'Sin categoría', sum([buckets.get(t.category || 'Sin categoría') ?? 0, t.expense]));
  }
  const maxCategory = Math.max(1, ...buckets.values());
  const dateLabel = book.settings.dateFormat === 'ISO' ? date : new Intl.DateTimeFormat('es-MX', {
    dateStyle: book.settings.dateFormat === 'Larga' ? 'long' : 'short', timeZone: 'UTC',
  }).format(new Date(date + 'T12:00:00Z'));
  return <Page title="Resumen financiero" subtitle={dateLabel} action={<Link className="button" to="/simulador">Simulador</Link>}>
    <section className="hero">
      <div className="spread"><span className="hero-label"><Wallet size={18} /> Liquidez real</span><span className="currency">{book.settings.currency}</span></div>
      <div className="balance"><Amount value={totals.liquidity} /></div>
      <p>{totals.liquidity === null ? 'Agrega una cuenta de disponibilidad inmediata.' : 'Saldo disponible en tus cuentas propias.'}</p>
      <div className="hero-bottom"><div><span>Patrimonio registrado</span><strong><Amount value={totals.worth} /></strong></div><div><span>Capacidad de gasto a 30 días</span><strong><Amount value={capacity} /></strong></div></div>
      {totals.liquidity === null && <Link className="hero-link" to="/cuentas">Registrar cuenta</Link>}
    </section>
    <div className="metrics">
      {[[CreditCard, 'Crédito disponible', totals.credit], [Landmark, 'Deuda de tarjetas', totals.debt], [CalendarDays, 'Pagos del mes', monthPayments], [Activity, 'Flujo del mes', totals.flow]].map(([Icon, label, value]) => {
        const MetricIcon = Icon as typeof CreditCard;
        return <div className="panel metric" key={String(label)}><MetricIcon size={19} /><p>{String(label)}</p><strong><Amount value={value as number} /></strong></div>;
      })}
    </div>
    <div className="split">
      <section className="panel"><div className="spread"><h2>Próximos vencimientos</h2><Link to="/calendario">Calendario</Link></div><EventRows list={upcoming.filter(e => !['Corte', 'Vencimiento estimado', 'Ingreso', 'Objetivo'].includes(e.kind)).slice(0, 5)} /></section>
      <section className="panel"><div className="spread"><h2>Alertas</h2><Link to="/alertas">Ver todas</Link></div>{priority.length ? priority.slice(0, 3).map(item => <div className="row" key={item.id}><div><strong>{item.rule}</strong><p>{item.detail}</p></div></div>) :
        <div className="chart-placeholder compact"><Bell size={21} /><p>Sin alertas activas.</p></div>}</section>
    </div>
    <div className="split">
      <section className="panel"><h2>Crédito y flujo</h2>
        {([['Crédito total', totals.limit], ['Crédito utilizado', totals.debt], ['Deuda total registrada', totals.totalDebt], ['Ingresos del mes', totals.income], ['Gastos del mes', totals.expense], ['Liquidez estimada a 30 días', projected]] as const)
          .map(([label,value]) => <div key={label} className="row"><span>{label}</span><strong><Amount value={value} /></strong></div>)}
        <div className="row"><span>Utilización global</span><strong>{book.settings.hidden ? '•••' : totals.utilization === null ? 'Sin límite registrado' : totals.utilization.toFixed(2) + ' %'}</strong></div>
      </section>
      <section className="panel"><h2>Distribución de gastos</h2>{buckets.size ? [...buckets.entries()].sort((a,b) => b[1] - a[1]).map(([label,amount]) => <div className="category-row" key={label}><div className="spread"><span>{label}</span><strong><Amount value={amount} /></strong></div>{!book.settings.hidden && <progress aria-label={label} max={maxCategory} value={Math.max(0, amount)} />}</div>) : <p>Registra gastos para ver su distribución.</p>}
        <h2>Compromisos recurrentes</h2><EventRows list={upcoming.filter(event => book.commitments.some(c => c.id === event.source && c.frequency !== 'Única')).slice(0, 4)} /></section>
    </div>
    <section><div className="spread"><h2>Tarjetas</h2><Link to="/tarjetas">Administrar</Link></div>
      {cards.length ? <div className="tile-grid">{cards.slice(0, 3).map(card => <CardView key={card.id} card={card} book={book} date={date} />)}</div> : <Empty>Agrega una tarjeta para consultar su deuda y crédito disponible.</Empty>}</section>
    <Trend book={book} date={date} />
    {!!book.goals.filter(goal => goal.currency === book.settings.currency).length && <section className="panel">
      <div className="spread"><h2>Cumplimiento de objetivos</h2><Link to="/objetivos">Ver metas</Link></div>
      {book.goals.filter(goal => goal.currency === book.settings.currency).map(goal => <div className="category-row" key={goal.id}>
        <div className="spread"><span>{goal.name}</span><Amount value={goalRemaining(book, goal.id)} /></div>
        {!book.settings.hidden && <progress aria-label={'Progreso de ' + goal.name} max={goal.target} value={goal.target - goalRemaining(book, goal.id)} />}
      </div>)}
    </section>}
  </Page>;
}
export function Calendar({ book, date }: { book: Book; date: string }) {
  const [mode, setMode] = useState('Mes');
  const [selected, setSelected] = useState(date);
  const [month, setMonth] = useState(monthStart(date));
  const [range, setRange] = useState(30);
  const list = events(book, month, monthEnd(month), date);
  const horizon = events(book, date, addDays(date, range - 1), date);
  const startDay = (new Date(month + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const monthLabel = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + 'T00:00:00Z'));
  return <Page title="Calendario" subtitle="Fechas de corte, ingresos y compromisos.">
    <div className="split"><section className="panel">
      <div className="spread"><h2>{mode === 'Mes' ? monthLabel : 'Agenda'}</h2><select aria-label="Vista del calendario" value={mode} onChange={e => setMode(e.target.value)}><option>Mes</option><option>Agenda</option></select></div>
      {mode === 'Mes' ? <><div className="spread"><button aria-label="Mes anterior" onClick={() => setMonth(addMonths(month, -1))}>Anterior</button><button aria-label="Mes siguiente" onClick={() => setMonth(addMonths(month, 1))}>Siguiente</button></div>
        <div className="calendar">{['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(day => <span key={day}>{day}</span>)}
        {Array.from({ length: startDay }, (_, index) => <span key={'blank' + index} />)}
        {Array.from({ length: dayDifference(month, monthEnd(month)) + 1 }, (_, index) => {
          const key = addDays(month, index); const items = list.filter(item => item.date === key);
          return <button key={key} aria-label={key + (items.length ? ` · ${items.length} eventos` : '')} aria-pressed={key === selected} onClick={() => setSelected(key)}>{index + 1}{items.length > 0 && <span className={'day-dot ' + (items.some(item => item.kind === 'Pago de tarjeta') ? 'warning' : items.some(item => item.kind === 'Ingreso') ? 'positive' : '')} />}</button>;
        })}</div><h3>{selected}</h3><EventRows list={list.filter(item => item.date === selected)} /></> : <EventRows list={horizon} />}
    </section><section className="panel"><div className="spread"><h2>Próximos días</h2><select aria-label="Días del resumen" value={range} onChange={e => setRange(Number(e.target.value))}>{[7, 15, 30, 60, 90].map(value => <option key={value} value={value}>{value} días</option>)}</select></div><p>Salidas programadas <Amount value={sum(horizon.map(e => Math.max(0, -e.cash)))} /></p><p>Entradas esperadas <Amount value={sum(horizon.map(e => Math.max(0, e.cash)))} /></p>
      {mode === 'Mes' && <EventRows list={horizon.slice(0, 10)} />}</section></div>
  </Page>;
}
export function Alerts({ book, date }: { book: Book; date: string }) {
  const save = useVault(state => state.save);
  const list = alerts(book, date);
  const [error, setError] = useState('');
  return <Page title="Alertas" subtitle="Reglas evaluadas en el dispositivo al usar CreditOS." action={<Link className="button" to="/configuracion">Configurar</Link>}>
    {!list.length && <Empty>Sin alertas activas.</Empty>}
    {error && <p role="alert" className="error">{error}</p>}
    {list.map(item => <article className="panel" key={item.id}><div className="spread"><span className="kicker">{item.level}</span>{item.amount !== undefined && <strong><Amount value={item.amount} /></strong>}</div>
      <h2>{item.rule}</h2><p>{item.detail}</p><button onClick={() => void save(draft => { draft.settings.reviewed.push(item.id); }).catch(cause => setError(cause.message))}>Marcar revisada</button></article>)}
  </Page>;
}
