import { StrictMode, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Activity, Bell, CalendarDays, CreditCard, Ellipsis, Eye, EyeOff, Home, List, Plus, Settings as SettingsIcon, Shield, Wallet, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { openLocalProfile } from '../database/vault';
import { today } from '../domain/value';
import { useVault } from './session';
import { Page } from './ui';
import { LayoutDiagnostics, loadedBuildId, measureViewportCSS, readDimensions, standaloneMode } from './layout-diagnostics';
import { Dashboard, Calendar, Alerts } from '../features/overview';
import { CardDetail, InstrumentEditor, Instruments } from '../features/instruments';
import { Assets, Budgets, Commitments, Goals, MovementEditor, Movements, Plans } from '../features/records';
import { Projections } from '../features/forecasts';
import { Security, Settings } from '../features/settings';
import '../styles/app.css';

const navigation = [[Home, 'Inicio', '/'], [CreditCard, 'Tarjetas', '/tarjetas'], [List, 'Movimientos', '/movimientos'], [CalendarDays, 'Calendario', '/calendario'], [Ellipsis, 'Más', '/mas']] as const;
const more = [[Wallet,'Cuentas','cuentas'],[List,'Gastos y obligaciones','obligaciones'],[SettingsIcon,'Configuración','configuracion'],[Shield,'Seguridad y respaldos','seguridad']] as const;

function Brand() {
  return <span className="brand"><span className="brand-icon"><Activity size={19} /></span>Credit<span className="brand-accent">OS</span></span>;
}

function useUpdate() {
  const busy = useVault(state => state.busy);
  const { needRefresh: [ready], updateServiceWorker } = useRegisterSW();
  return ready ? <div className="update" role="status"><span>Nueva versión disponible</span><button disabled={busy} onClick={() => void updateServiceWorker(true)}>Actualizar</button></div> : null;
}

function Startup({ update }: { update: ReactNode }) {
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
  return <main className="gate"><Brand />{update}{error ? <>
    <p className="error" role="alert">{error}</p>
    <button onClick={() => { setError(''); setAttempt(value => value + 1); }}>Reintentar</button>
  </> : <p role="status">Abriendo CreditOS…</p>}</main>;
}

function More() {
  const [diagnostics, setDiagnostics] = useState<ReturnType<typeof readDimensions> | null>(null);
  const { search } = useLocation();
  const mode = standaloneMode();
  const showDiagnostics = (mode.ios && mode.active) ||
    [location.search, search].some(query => new URLSearchParams(query).get('diagnostico') === '1');
  return <Page title="Más">
    <div className="menu">{more.map(([Icon,label,path]) => <Link key={path} to={'/' + path}><Icon size={21} /><span>{label}</span></Link>)}</div>
    {showDiagnostics && <button type="button" onClick={() => setDiagnostics(readDimensions())}>Diagnóstico de pantalla</button>}
    {diagnostics && <Dialog title="Diagnóstico de pantalla" close={() => setDiagnostics(null)}><LayoutDiagnostics initial={diagnostics} /></Dialog>}
  </Page>;
}

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="spread"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Cerrar"><X size={21} /></button></div>{children}
  </dialog>;
}

function Shell({ update }: { update: ReactNode }) {
  const session = useVault(state => state.session)!;
  const save = useVault(state => state.save);
  const busy = useVault(state => state.busy);
  const { book } = session;
  const [date, setDate] = useState(() => today(book.settings.timezone));
  const [editor, setEditor] = useState(false);
  const [onboard, setOnboard] = useState(() => !book.settings.onboarded && !book.accounts.length && !book.cards.length);
  const [onboardForm, setOnboardForm] = useState<'Cuenta' | 'Tarjeta' | null>(null);
  const [error, setError] = useState('');
  const location = useLocation();
  const scrolling = useRef<HTMLElement>(null);
  const navigationBar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = navigationBar.current;
    const shell = bar?.parentElement;
    if (!bar || !shell || typeof ResizeObserver === 'undefined') return;
    const reserveSpace = () => shell.style.setProperty('--nav-height', `${bar.getBoundingClientRect().height}px`);
    const observer = new ResizeObserver(reserveSpace);
    shell.dataset.navDocked = '';
    reserveSpace();
    observer.observe(bar, { box: 'border-box' });
    return () => {
      observer.disconnect();
      delete shell.dataset.navDocked;
      shell.style.removeProperty('--nav-height');
    };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let frame = 0;
    const clearKeyboard = () => {
      delete root.dataset.keyboardOpen;
      root.style.removeProperty('--keyboard-height');
      root.style.removeProperty('--keyboard-offset');
    };
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const focused = document.activeElement;
        const editing = focused instanceof HTMLElement && focused.matches(
          'textarea,[contenteditable="true"],input:not([type="checkbox"],[type="radio"],[type="file"],[type="color"],[type="date"])',
        );
        if (!editing || viewport.scale !== 1 || Math.max(innerHeight, root.clientHeight) - viewport.height <= 120) {
          clearKeyboard();
          return;
        }
        root.dataset.keyboardOpen = '';
        root.style.setProperty('--keyboard-height', viewport.height + 'px');
        root.style.setProperty('--keyboard-offset', viewport.offsetTop + 'px');
      });
    };
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    window.addEventListener('focusin', resize);
    window.addEventListener('focusout', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
      window.removeEventListener('focusin', resize);
      window.removeEventListener('focusout', resize);
      cancelAnimationFrame(frame);
      clearKeyboard();
    };
  }, []);
  useEffect(() => { scrolling.current?.scrollTo(0,0); }, [location.pathname]);
  useEffect(() => {
    document.documentElement.dataset.theme = book.settings.theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', book.settings.theme === 'light' ? '#f8fafa' : '#0d131c');
    return () => { delete document.documentElement.dataset.theme; document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0d131c'); };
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
    <header className="top"><div className="top-inner">
      <button className="skip" onClick={() => scrolling.current?.focus()}>Saltar al contenido</button>
      <Link to="/" aria-label="CreditOS, inicio"><Brand /></Link>
      <div className="toolbar">
        <button className="icon-button" disabled={busy} aria-label={book.settings.hidden ? 'Mostrar importes' : 'Ocultar importes'} onClick={() => void save(draft => { draft.settings.hidden = !draft.settings.hidden; }).catch(cause => setError(cause.message))}>{book.settings.hidden ? <EyeOff size={20} /> : <Eye size={20} />}</button>
        <Link to="/alertas" className="icon-button" aria-label="Alertas"><Bell size={20} /></Link>
        <button className="primary quick" aria-label="Registro rápido" onClick={() => setEditor(true)}><Plus size={21} /><span>Registrar</span></button>
      </div></div>{update}</header>
    <main ref={scrolling} id="contenido" className="scrolling" tabIndex={-1}><div className="content">
      {error && <p role="alert" className="error">{error}</p>}
      <Routes>
        <Route path="/" element={<Dashboard {...view} />} /><Route path="/tarjetas" element={<div className="cards-page"><Instruments key="cards" kind="Tarjeta" {...view} /></div>} />
        <Route path="/tarjetas/:id" element={<div className="cards-page"><CardDetail {...view} /></div>} /><Route path="/cuentas" element={<Instruments key="accounts" kind="Cuenta" {...view} />} />
        <Route path="/movimientos" element={<Movements {...view} />} /><Route path="/calendario" element={<Calendar {...view} />} /><Route path="/mas" element={<More />} />
        <Route path="/ingresos" element={<Commitments key="income" income {...view} />} /><Route path="/obligaciones" element={<div className="commitments-page"><Commitments key="expenses" income={false} {...view} /></div>} />
        <Route path="/mensualidades" element={<Plans {...view} />} /><Route path="/presupuestos" element={<Budgets {...view} />} /><Route path="/inversiones" element={<Assets {...view} />} />
        <Route path="/objetivos" element={<Goals {...view} />} /><Route path="/proyecciones" element={<Projections {...view} />} />
        <Route path="/alertas" element={<Alerts {...view} />} /><Route path="/configuracion" element={<Settings book={book} />} /><Route path="/seguridad" element={<Security book={book} />} />
        <Route path="*" element={<Page title="Página no encontrada"><Link to="/">Ir a Inicio</Link></Page>} />
      </Routes>
    </div></main>
    <nav ref={navigationBar} aria-label="Navegación principal" className="nav"><div>{navigation.map(([Icon,label,path]) => <NavLink end={path === '/'} key={path} to={path}><Icon size={21} /><span>{label}</span></NavLink>)}</div></nav>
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
  const update = useUpdate();
  return session ? <HashRouter><Shell key={session.id} update={update} /></HashRouter> : <Startup update={update} />;
}
const probePositions = [880, 890, 900, 910, 920, 930, 940, 950];

function readProbeMetrics() {
  const viewport = window.visualViewport;
  const { dvh, safeTop, safeBottom } = measureViewportCSS();
  const nav = document.querySelector('.shell > .nav')?.getBoundingClientRect();
  return [
    ['window.innerHeight', window.innerHeight],
    ['window.screen.height', window.screen.height],
    ['window.visualViewport.height', viewport?.height],
    ['window.visualViewport.offsetTop', viewport?.offsetTop],
    ['document.documentElement.clientHeight', document.documentElement.clientHeight],
    ['Altura real de 100dvh', dvh],
    ['safe-area-inset-top', safeTop],
    ['safe-area-inset-bottom', safeBottom],
    ['Nav arriba', nav?.top],
    ['Nav abajo', nav?.bottom],
    ['Nav ancho', nav?.width],
    ['Nav alto', nav?.height],
  ] as const;
}

function ViewportProbes() {
  const sessionId = useVault(state => state.session?.id);
  const [metrics, setMetrics] = useState<ReturnType<typeof readProbeMetrics>>();
  useEffect(() => {
    const viewport = window.visualViewport;
    let frame = 0;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setMetrics(readProbeMetrics()));
    };
    refresh();
    window.addEventListener('resize', refresh);
    viewport?.addEventListener('resize', refresh);
    viewport?.addEventListener('scroll', refresh);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', refresh);
      viewport?.removeEventListener('resize', refresh);
      viewport?.removeEventListener('scroll', refresh);
    };
  }, [sessionId]);

  return createPortal(<>
    {probePositions.map((position, index) => (
      <div className="viewport-probe" key={position}
        style={{ left: `${(index + 1) * 100 / (probePositions.length + 1)}%`, top: position, backgroundColor: position <= 890 ? 'lime' : 'yellow' }} />
    ))}
    <div className="viewport-probe-build">
      <div>Compilación {loadedBuildId()}</div>
      {metrics?.map(([name, value]) => <div key={name}>{name}: {
        typeof value === 'number' ? `${Math.round(value * 100) / 100}px` : value ?? 'No disponible'
      }</div>)}
    </div>
  </>, document.body);
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /><ViewportProbes /></StrictMode>);
