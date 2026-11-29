import { useState } from 'react';
import { Link } from 'react-router-dom';
import { settingsSchema, type Book } from '../domain/model';
import { db, unlock } from '../database/vault';
import { csv, exportBackup, readBackup } from '../services/backup';
import { choice, Editor, field, get, getSecret, numberField, Page, currencies } from '../app/ui';
import { moneyField, readMoney } from './instruments';
import { currentBook, useVault } from '../app/session';

const rules = ['Vencimientos', 'Ingresos retrasados', 'Suscripciones', 'Liquidez', 'Déficit proyectado', 'Utilización', 'Concentración', 'Conciliación', 'Saldos sin actualizar', 'Fondo de emergencia', 'Presupuesto', 'Exceso de gastos', 'Crecimiento de deuda', 'Fin de mensualidades'];
const password = (key: string, label: string, optional = false) => ({ ...field(key, label, undefined, optional), type: 'password' });
export function Settings({ book }: { book: Book }) {
  const save = useVault(state => state.save);
  const config = book.settings;
  const [saved, setSaved] = useState('');
  return <Page title="Configuración" action={<Link className="button" to="/seguridad">Seguridad y respaldos</Link>}>
    <Editor key={JSON.stringify(config)} title="Preferencias" fields={[
      choice('theme', 'Tema', [['dark','Oscuro'],['light','Claro']], config.theme), choice('currency', 'Moneda del tablero', currencies, config.currency),
      field('timezone', 'Zona horaria IANA', config.timezone), choice('dateFormat', 'Formato de fecha', settingsSchema.shape.dateFormat.options, config.dateFormat),
      choice('hidden', 'Importes', [['no','Visibles'],['yes','Ocultos']], config.hidden ? 'yes' : 'no'),
      numberField('lock', 'Bloqueo tras minutos de inactividad', config.lockMinutes, 1, 120),
      ...config.utilization.map((value, index) => numberField('u' + index, ['Umbral amarillo (%)','Umbral naranja (%)','Umbral rojo (%)'][index], value, 1, 100)),
      choice('goalReserves', 'Reservar el importe pendiente en la fecha objetivo', [['no','No'],['yes','Sí']], config.goalReserves ? 'yes' : 'no'),
      moneyField('investmentMonthly', 'Aportación mensual proyectada a inversiones', config.investmentMonthly),
      numberField('baseIncome', 'Ingreso base (%)', config.baseline[0], 0, 300), numberField('baseExpense', 'Gasto base (%)', config.baseline[1], 0, 300),
      ...config.assumptions.map((value, index) => numberField('a' + index, ['Ingreso conservador (%)','Gasto conservador (%)','Ingreso optimista (%)','Gasto optimista (%)'][index], value, 0, 300)),
      { ...field('categories', 'Categorías, una por línea', config.categories.join('\n'), true), type: 'textarea' },
    ]} onSave={async data => {
      await save(draft => {
        draft.settings = settingsSchema.parse({ ...draft.settings, theme: get(data,'theme'), currency: get(data,'currency'), timezone: get(data,'timezone'), dateFormat: get(data,'dateFormat'),
          hidden: get(data,'hidden') === 'yes', goalReserves: get(data,'goalReserves') === 'yes', investmentMonthly: readMoney(data,'investmentMonthly'), lockMinutes: Number(get(data,'lock')), utilization: [0,1,2].map(index => Number(get(data,'u' + index))),
          baseline: [Number(get(data,'baseIncome')), Number(get(data,'baseExpense'))],
          assumptions: [0,1,2,3].map(index => Number(get(data,'a' + index))), categories: [...new Set(get(data,'categories').split('\n').map(s => s.trim()).filter(Boolean))],
          disabledRules: rules.filter((_, index) => !data.has('rule' + index)) });
      });
      setSaved('Preferencias guardadas.');
    }}>
      <details><summary>Reglas de alerta</summary><div className="fields">{rules.map((rule, index) => <label className="check" key={rule}><input type="checkbox" name={'rule' + index} defaultChecked={!config.disabledRules.includes(rule)} />{rule}</label>)}</div></details>
    </Editor>
    {saved && <p role="status">{saved}</p>}
    <section className="panel"><h2>CreditOS 0.1.0</h2><p>Primera versión local con libro financiero, bóveda cifrada y proyecciones.</p></section>
  </Page>;
}
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Security({ book }: { book: Book }) {
  const session = useVault(state => state.session);
  const save = useVault(state => state.save);
  const busy = useVault(state => state.busy);
  const lock = useVault(state => state.lock);
  const [staged, setStaged] = useState<Book | null>(null);
  const [message, setMessage] = useState('');
  async function exportFile(source: Book, secret?: string) {
    const lastBackup = new Date().toISOString();
    const content = await exportBackup({ ...source, settings: { ...source.settings, lastBackup } }, secret);
    await save(draft => { draft.settings.lastBackup = lastBackup; });
    download('CreditOS-' + lastBackup.slice(0,10) + '.json', content, 'application/json');
    setMessage('Respaldo generado.');
  }
  if (!session) return null;
  return <Page title="Seguridad y respaldos" subtitle="Los datos financieros se guardan cifrados en este dispositivo." action={<button disabled={busy} onClick={lock}>Bloquear ahora</button>}>
    <section className="panel"><p>Un PIN de seis dígitos tiene protección limitada si alguien obtiene una copia de la base. Puedes usar una contraseña de mayor entropía. Conserva el secreto y un respaldo recuperable.</p>
      <p>Eliminar la PWA, limpiar Safari o perder el dispositivo puede ocasionar la pérdida de los datos locales.</p><p>Último respaldo {book.settings.lastBackup?.slice(0,10) ?? 'Sin respaldo'}</p>
      <button onClick={() => {
        void (async () => {
          try { setMessage(await navigator.storage?.persist?.() ? 'El navegador concedió almacenamiento persistente.' : 'El navegador no concedió almacenamiento persistente.'); }
          catch { setMessage('El navegador no pudo solicitar almacenamiento persistente.'); }
        })();
      }}>Solicitar almacenamiento persistente</button>
    </section>
    {session.id === 'personal' && <Editor title="Cambiar PIN o contraseña" fields={[password('current','Secreto actual'), password('next','Nuevo secreto'), password('confirm','Confirmación')]} onSave={async data => {
      if (getSecret(data,'next') !== getSecret(data,'confirm')) throw new Error('Los secretos no coinciden.');
      const verified = await unlock(session.id, getSecret(data,'current'));
      if (verified.versionToken !== session.versionToken) throw new Error('Vuelve a desbloquear antes de cambiar el secreto.');
      await save(() => undefined, getSecret(data,'next'));
      setMessage('Secreto actualizado.');
    }} />}
    {session.id === 'personal' && <><Editor title="Exportar respaldo cifrado" fields={[password('secret','Secreto del respaldo'), password('confirm','Confirmación')]} button="Descargar respaldo" onSave={async data => {
      if (getSecret(data,'secret') !== getSecret(data,'confirm')) throw new Error('Los secretos no coinciden.');
      await exportFile(currentBook(), getSecret(data,'secret'));
    }} />
    <Editor title="Exportar JSON sin cifrar" fields={[field('ack','Escribe EXPORTAR para confirmar')]} button="Descargar JSON" onSave={async data => {
      if (get(data,'ack') !== 'EXPORTAR') throw new Error('Escribe EXPORTAR para continuar.');
      await exportFile(currentBook());
    }}><p>El archivo incluirá tus datos financieros en texto legible.</p></Editor>
    <section className="panel"><h2>Exportación CSV</h2><p>Los archivos CSV contienen datos legibles.</p><div className="actions">{(['movimientos','tarjetas','obligaciones'] as const).map(type =>
      <button key={type} onClick={() => download(type + '.csv', csv(currentBook(), type), 'text/csv;charset=utf-8')}>{type}</button>)}</div></section>
    <Editor title="Abrir respaldo" fields={[{ key: 'file', label: 'Archivo JSON', type: 'file' }, password('secret','Secreto del respaldo cifrado',true)]} button="Validar respaldo" onSave={async data => {
      setStaged(null);
      const file = data.get('file');
      if (!(file instanceof File) || !file.size || file.size > 50_000_000) throw new Error('Selecciona un archivo de hasta 50 MB.');
      setStaged(await readBackup(await file.text(), getSecret(data,'secret')));
    }} />
    {staged && <Editor title="Confirmar restauración" fields={[field('ack','Escribe RESTAURAR para reemplazar los datos')]} button="Restaurar" onClose={() => setStaged(null)} onSave={async data => {
      if (get(data,'ack') !== 'RESTAURAR') throw new Error('Confirma el reemplazo de datos.');
      await save(draft => { Object.assign(draft, staged); });
      setMessage('Respaldo restaurado.');
    }}><p>{staged.accounts.length} cuentas · {staged.cards.length} tarjetas · {staged.transactions.length} movimientos · {staged.commitments.length} compromisos · {staged.budgets.length} presupuestos · {staged.plans.length} planes</p>
      <p>La restauración reemplaza los datos y preferencias del perfil abierto.</p></Editor>}</>}
    <Editor title="Eliminar datos del perfil" fields={[field('ack','Escribe ELIMINAR'), ...(session.id === 'personal' ? [password('secret','Secreto actual')] : [])]} button="Eliminar perfil" onSave={async data => {
      if (get(data,'ack') !== 'ELIMINAR') throw new Error('Confirma la eliminación definitiva.');
      const verified = session.id === 'personal' ? await unlock(session.id,getSecret(data,'secret')) : session;
      await db.transaction('rw', db.vault, async () => {
        const stored = await db.vault.get(session.id);
        if (stored?.payload.iv !== verified.versionToken || verified.versionToken !== session.versionToken) throw new Error('Vuelve a desbloquear antes de eliminar.');
        await db.vault.delete(session.id);
      });
      lock();
    }}><p>La eliminación es definitiva y afecta únicamente al perfil abierto.</p></Editor>
    {message && <p role="status">{message}</p>}
  </Page>;
}
