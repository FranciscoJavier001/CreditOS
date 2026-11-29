import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Activity, Bell, CalendarDays, CreditCard, Ellipsis, Eye, EyeOff, Home, List, Plus, Settings as SettingsIcon, Shield, Wallet, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { create, db, openLocalProfile, unlock } from '../database/vault';
import { accountSchema, cardSchema, emptyBook, stamp } from '../domain/model';
import { today } from '../domain/value';
import { recordSnapshot } from '../services/planning';
import { useVault } from './session';
import { Page } from './ui';
import { Dashboard, Calendar, Alerts } from '../features/overview';
import { CardDetail, InstrumentEditor, Instruments } from '../features/instruments';
import { Assets, Budgets, Commitments, Goals, MovementEditor, Movements, Plans } from '../features/records';
import { Projections, Simulator } from '../features/forecasts';
import { Security, Settings } from '../features/settings';
import '../styles/app.css';

const demoPassphrase = 'CreditOS demo local';
const navigation = [[Home, 'Inicio', '/'], [CreditCard, 'Tarjetas', '/tarjetas'], [List, 'Movimientos', '/movimientos'], [CalendarDays, 'Calendario', '/calendario'], [Ellipsis, 'Más', '/mas']] as const;
const more = [[Wallet,'Cuentas','cuentas'],[List,'Gastos y obligaciones','obligaciones'],[SettingsIcon,'Configuración','configuracion'],[Shield,'Seguridad y respaldos','seguridad']] as const;

function Brand() {
  return <span className="brand"><span className="brand-icon"><Activity size={19} /></span>Credit<span className="brand-accent">OS</span></span>;
}

function Update() {
  const busy = useVault(state => state.busy);
  const { needRefresh: [ready], updateServiceWorker } = useRegisterSW();
  return ready ? <div className="update" role="status"><span>Nueva versión disponible</span><button disabled={busy} onClick={() => void updateServiceWorker(true)}>Actualizar</button></div> : null;
}

function Startup() {
  const open = useVault(state => state.open);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void openLocalProfile().then(session => {
      if (active) open(session);
    }).catch(cause => {
      if (active) setError(cause.message);
    });
    return () => { active = false; };
  }, [attempt, open]);
  return <main className="gate"><Brand />{error ? <>
    <p className="error" role="alert">{error}</p>
    <button onClick={() => { setError(''); setAttempt(value => value + 1); }}>Reintentar</button>
  </> : <p role="status">Abriendo CreditOS…</p>}</main>;
}

async function openDemo() {
  if (await db.vault.get('demo')) return unlock('demo', demoPassphrase);
  const book = emptyBook();
  book.accounts.push(accountSchema.parse({ ...stamp(), name: 'Cuenta principal', institution: 'Ejemplo', currency: 'MXN', color: '#205746', archived: false, notes: '', kind: 'Banco', availability: 'Inmediata', opening: 1250000, balance: 1250000 }));
  book.cards.push(cardSchema.parse({ ...stamp(), name: 'Tarjeta de ejemplo', institution: 'Ejemplo', currency: 'MXN', color: '#29485b', archived: false, notes: '', network: 'Visa', lastFour: '', limit: 2000000, balance: 420000, holds: 0, availabilityAdjustment: 0, cutDay: 9, dueDay: 28, annualRate: 0, cat: 0, annualFee: 0, cashback: 0, benefits: '' }));
  recordSnapshot(book, today(book.settings.timezone));
  return create('demo', demoPassphrase, book);
}

function More() {
  const session = useVault(state => state.session);
  const open = useVault(state => state.open);
  const lock = useVault(state => state.lock);
  const busy = useVault(state => state.busy);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  return <Page title="Más"><div className="menu">{more.map(([Icon,label,path]) => <Link key={path} to={'/' + path}><Icon size={21} /><span>{label}</span></Link>)}</div>
    {session?.id === 'demo' ? <button disabled={busy} onClick={lock}>Salir de demostración</button> :
      <button disabled={busy || opening} onClick={() => {
        setOpening(true);
        void openDemo().then(open).catch(cause => setError(cause.message)).finally(() => setOpening(false));
      }}>Abrir demostración</button>}
    {error && <p role="alert" className="error">{error}</p>}
  </Page>;
}

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="spread"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Cerrar"><X size={21} /></button></div>{children}
  </dialog>;
}

function Shell() {
  const session = useVault(state => state.session)!;
  const save = useVault(state => state.save);
  const busy = useVault(state => state.busy);
  const { book } = session;
  const [date, setDate] = useState(() => today(book.settings.timezone));
  const [editor, setEditor] = useState(false);
  const [onboard, setOnboard] = useState(() => session.id !== 'demo' && !book.settings.onboarded && !book.accounts.length && !book.cards.length);
  const [onboardForm, setOnboardForm] = useState<'Cuenta' | 'Tarjeta' | null>(null);
  const [error, setError] = useState('');
  const location = useLocation();
  const scrolling = useRef<HTMLElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      const focused = document.activeElement;
      const editing = focused instanceof HTMLElement && focused.matches('input,textarea,[contenteditable=true]');
      const keyboard = editing && viewport.scale === 1 && innerHeight - viewport.height > 120;
      if (keyboard) document.documentElement.style.setProperty('--keyboard-height', viewport.height + 'px');
      else document.documentElement.style.removeProperty('--keyboard-height');
    };
    viewport.addEventListener('resize', resize);
    window.addEventListener('focusout', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      window.removeEventListener('focusout', resize);
      document.documentElement.style.removeProperty('--keyboard-height');
    };
  }, []);
  useEffect(() => { scrolling.current?.scrollTo(0,0); }, [location.pathname]);
  useEffect(() => {
    document.documentElement.dataset.theme = book.settings.theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', book.settings.theme === 'light' ? '#f3f7f7' : '#0b0f15');
    return () => { delete document.documentElement.dataset.theme; document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0b0f15'); };
  }, [book.settings.theme]);
  useEffect(() => {
    const refresh = () => setDate(today(book.settings.timezone));
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [book.settings.timezone]);
  const currentDate = today(book.settings.timezone);
  const view = { book, date: date === currentDate ? date : currentDate };
  useEffect(() => {
    const latest = useVault.getState().session;
    if (latest && !latest.book.snapshots.some(s => s.date === currentDate && s.currency === latest.book.settings.currency)) {
      void save(() => undefined).catch(cause => setError(cause.message));
    }
  }, [currentDate, save]);
  const finishOnboarding = () => {
    if (busy) return;
    void save(draft => { draft.settings.onboarded = true; }).then(() => setOnboard(false)).catch(cause => setError(cause.message));
  };
  return <div className="shell">
    <button className="skip" onClick={() => scrolling.current?.focus()}>Saltar al contenido</button>
    <header className="top"><div className="top-inner"><Link to="/" aria-label="CreditOS, inicio"><Brand /></Link>
      <div className="toolbar">
        <button className="icon-button" disabled={busy} aria-label={book.settings.hidden ? 'Mostrar importes' : 'Ocultar importes'} onClick={() => void save(draft => { draft.settings.hidden = !draft.settings.hidden; }).catch(cause => setError(cause.message))}>{book.settings.hidden ? <EyeOff size={20} /> : <Eye size={20} />}</button>
        <Link to="/alertas" className="icon-button" aria-label="Alertas"><Bell size={20} /></Link>
        <button className="primary quick" aria-label="Registro rápido" onClick={() => setEditor(true)}><Plus size={21} /><span>Registrar</span></button>
      </div></div></header>
    <main ref={scrolling} id="contenido" className="scrolling" tabIndex={-1}><div className="content">
      {session.id === 'demo' && <p className="demo-label">Modo demostración</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <Routes>
        <Route path="/" element={<Dashboard {...view} />} /><Route path="/tarjetas" element={<div className="cards-page"><Instruments key="cards" kind="Tarjeta" {...view} /></div>} />
        <Route path="/tarjetas/:id" element={<div className="cards-page"><CardDetail {...view} /></div>} /><Route path="/cuentas" element={<Instruments key="accounts" kind="Cuenta" {...view} />} />
        <Route path="/movimientos" element={<Movements {...view} />} /><Route path="/calendario" element={<Calendar {...view} />} /><Route path="/mas" element={<More />} />
        <Route path="/ingresos" element={<Commitments key="income" income {...view} />} /><Route path="/obligaciones" element={<Commitments key="expenses" income={false} {...view} />} />
        <Route path="/mensualidades" element={<Plans {...view} />} /><Route path="/presupuestos" element={<Budgets {...view} />} /><Route path="/inversiones" element={<Assets {...view} />} />
        <Route path="/objetivos" element={<Goals {...view} />} /><Route path="/proyecciones" element={<Projections {...view} />} /><Route path="/simulador" element={<Simulator {...view} />} />
        <Route path="/alertas" element={<Alerts {...view} />} /><Route path="/configuracion" element={<Settings book={book} />} /><Route path="/seguridad" element={<Security book={book} />} />
        <Route path="*" element={<Page title="Página no encontrada"><Link to="/">Ir a Inicio</Link></Page>} />
      </Routes>
    </div></main>
    <nav aria-label="Navegación principal" className="nav"><div>{navigation.map(([Icon,label,path]) => <NavLink end={path === '/'} key={path} to={path}><Icon size={21} /><span>{label}</span></NavLink>)}</div></nav>
    {editor && <Dialog title="Registro rápido" close={() => setEditor(false)}><MovementEditor {...view} close={() => setEditor(false)} /></Dialog>}
    {onboard && <Dialog title="Completa tu perfil" close={finishOnboarding}>
      <p>Registra tu primera cuenta y tarjeta o empieza con el perfil vacío.</p>
      {onboardForm ? <InstrumentEditor kind={onboardForm} book={book} close={() => setOnboardForm(null)} /> :
        <div className="actions"><button onClick={() => setOnboardForm('Cuenta')}>Agregar cuenta</button><button onClick={() => setOnboardForm('Tarjeta')}>Agregar tarjeta</button><button className="primary" disabled={busy} onClick={finishOnboarding}>Ir a Inicio</button></div>}
    </Dialog>}
  </div>;
}

function App() {
  const session = useVault(state => state.session);
  return <><Update />{session ? <HashRouter><Shell key={session.id} /></HashRouter> : <Startup />}</>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
