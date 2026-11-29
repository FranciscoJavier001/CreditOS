import { useState } from 'react';
import { scenarioSchema, stamp, type Book, type SimulationScenario } from '../domain/model';
import { summarize } from '../services/ledger';
import { project, type ProjectionMode, type ProjectionResult } from '../services/planning';
import { Add, Amount, choice, Editor, Empty, field, get, numberField, Page } from '../app/ui';
import { useVault } from '../app/session';
import { moneyField, readMoney } from './instruments';

function ProjectionRows({ result, other }: { result: ProjectionResult; other?: ProjectionResult }) {
  return <section className="panel"><h2>Proyección mensual estimada</h2>
    <p>Saldo mínimo <Amount value={result.minimum} /> · Liquidación de deuda {result.payoff ?? 'Sin fecha dentro del horizonte'}</p>
    {result.months.map((item, index) => <details key={item.month} className="forecast-row"><summary>
      <strong>{item.month.slice(0, 7)}</strong><span><Amount value={item.liquidity} />{item.liquidity !== null && item.liquidity < 0 && ' · Déficit'}</span>
    </summary><dl className="summary-grid">{([['Liquidez estimada', item.liquidity, other?.months[index].liquidity], ['Deuda', item.debt, other?.months[index].debt], ['Crédito disponible', item.credit, other?.months[index].credit], ['Flujo', item.flow, other?.months[index].flow], ['Compromisos', item.commitments, other?.months[index].commitments]] as const).map(([label,value,baseline]) =>
      <div key={label}><dt>{label}{other && ' · Escenario'}</dt><dd><Amount value={value} /></dd>{other && <><dt>Comparación</dt><dd><Amount value={baseline ?? null} /></dd></>}</div>)}</dl></details>)}
  </section>;
}
export function Projections({ book, date }: { book: Book; date: string }) {
  const [mode, setMode] = useState<ProjectionMode>('Base');
  return <Page title="Proyecciones" subtitle="Horizonte de 12 meses con tus datos registrados y las hipótesis del escenario.">
    <div className="panel spread wrap"><label>Escenario<select value={mode} onChange={e => setMode(e.target.value as ProjectionMode)}><option>Conservador</option><option>Base</option><option>Optimista</option></select></label>
      <div><p>Liquidez de partida · Registrada</p><strong><Amount value={summarize(book, date).liquidity} /></strong></div></div>
    <ProjectionRows result={project(book, date, mode)} />
  </Page>;
}
export function Simulator({ book, date }: { book: Book; date: string }) {
  const [editing, setEditing] = useState<SimulationScenario | true | null>(null);
  const [selected, setSelected] = useState('');
  const [comparison, setComparison] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const save = useVault(state => state.save);
  const model = editing === true ? undefined : editing ?? undefined;
  const scenarios = book.scenarios.filter(item => item.currency === book.settings.currency);
  const active = scenarios.find(item => item.id === selected) ?? scenarios[0];
  const compare = scenarios.find(item => item.id === comparison && item.id !== active?.id);
  let results: { result: ProjectionResult; baseline: ProjectionResult } | undefined;
  let projectionError = '';
  try { if (active) results = { result: project(book, date, 'Base', active), baseline: project(book, date, 'Base', compare) }; }
  catch (cause) { projectionError = cause instanceof Error ? cause.message : String(cause); }
  return <Page title="Simulador" subtitle="Prueba decisiones y compara su efecto sobre tus finanzas." action={<Add onClick={() => setEditing(true)}>Nuevo escenario</Add>}>
    {editing && <Editor title="Datos del escenario" onClose={() => setEditing(null)} fields={[
      field('name', 'Nombre', model?.name), choice('kind', 'Operación', scenarioSchema.shape.kind.options, model?.kind), moneyField('amount', 'Importe (admite signo para cambios de ingresos)', model?.amount),
      choice('card', 'Tarjeta para compras o pagos', book.cards.filter(c => !c.archived && c.currency === book.settings.currency).map(c => [c.id,c.name]), model?.cardId, true),
      numberField('months', 'Mensualidades para MSI', model?.months ?? 12, 1, 120), field('notes', 'Notas', model?.notes, true),
    ]} onSave={async data => {
      const next = scenarioSchema.parse({ ...(model ?? stamp()), updatedAt: new Date().toISOString(), currency: book.settings.currency, name: get(data,'name'),
        kind: get(data,'kind'), amount: readMoney(data,'amount'), cardId: get(data,'card') || undefined, months: Number(get(data,'months')), notes: get(data,'notes') });
      if (next.amount < 0 && next.kind !== 'Cambio mensual de ingresos') throw new Error('El importe debe ser positivo.');
      project(book, date, 'Base', next);
      await save(draft => { draft.scenarios = [...draft.scenarios.filter(item => item.id !== next.id), next]; });
      setSelected(next.id);
    }} />}
    {!active && <Empty>Crea un escenario de compra, pago, MSI, cambio de ingresos o inversión.</Empty>}
    {(error || projectionError) && <p role="alert" className="error">{error || projectionError}</p>}
    {active && <section className="panel">
      <div className="fields"><label>Escenario<select value={active.id} onChange={e => { setSelected(e.target.value); setDeleting(false); }}>{scenarios.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Comparar con<select value={compare?.id ?? ''} onChange={e => setComparison(e.target.value)}><option value="">Finanzas actuales</option>{scenarios.filter(item => item.id !== active.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
      <div className="actions"><button onClick={() => setEditing(active)}>Editar escenario</button><button onClick={() => setDeleting(true)}>Eliminar escenario</button></div>
      {deleting && <div className="actions"><button className="danger" onClick={() => void save(draft => { draft.scenarios = draft.scenarios.filter(item => item.id !== active.id); }).then(() => setDeleting(false)).catch(cause => setError(cause.message))}>Confirmar eliminación</button><button onClick={() => setDeleting(false)}>Cancelar</button></div>}
    </section>}
    {results && <><section className="panel"><h2>Efecto inicial</h2>{([['Liquidez','liquidity'],['Deuda','debt'],['Crédito disponible','credit'],['Patrimonio','worth'],['Nueva mensualidad','monthlyCommitment']] as const).map(([label,key]) =>
      <div className="row" key={key}><span>{label}</span><div><Amount value={results.baseline.starting[key]} /> → <Amount value={results.result.starting[key]} /></div></div>)}
      <div className="row"><span>Utilización</span><span>{book.settings.hidden ? '•••' : [results.baseline.starting.utilization, results.result.starting.utilization].map(value => value === null ? 'Sin límite' : value.toFixed(2) + ' %').join(' → ')}</span></div>
    </section><ProjectionRows result={results.result} other={results.baseline} /></>}
  </Page>;
}
