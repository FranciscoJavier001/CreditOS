import { useState } from 'react';
import { type Book } from '../domain/model';
import { summarize } from '../services/ledger';
import { project, type ProjectionMode, type ProjectionResult } from '../services/planning';
import { Amount, Page } from '../app/ui';

function ProjectionRows({ result }: { result: ProjectionResult }) {
  return <section className="panel"><h2>Proyección mensual estimada</h2>
    <p>Saldo mínimo <Amount value={result.minimum} /> · Liquidación de deuda {result.payoff ?? 'Sin fecha dentro del horizonte'}</p>
    {result.months.map(item => <details key={item.month} className="forecast-row"><summary>
      <strong>{item.month.slice(0, 7)}</strong><span><Amount value={item.liquidity} />{item.liquidity !== null && item.liquidity < 0 && ' · Déficit'}</span>
    </summary><dl className="summary-grid">{([['Liquidez estimada', item.liquidity], ['Deuda', item.debt], ['Crédito disponible', item.credit], ['Flujo', item.flow], ['Compromisos', item.commitments]] as const).map(([label,value]) =>
      <div key={label}><dt>{label}</dt><dd><Amount value={value} /></dd></div>)}</dl></details>)}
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
