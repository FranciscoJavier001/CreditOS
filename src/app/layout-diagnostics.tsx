import { useEffect, useState } from 'react';
import { version } from '../../package.json';

type AppleNavigator = Navigator & { standalone?: boolean };

export function standaloneMode() {
  const apple = navigator as AppleNavigator;
  const media = window.matchMedia('(display-mode: standalone)').matches;
  const legacy = apple.standalone === true;
  const ios = typeof apple.standalone === 'boolean' || /iPhone|iPad|iPod/.test(navigator.userAgent);
  return { active: media || legacy, media, legacy, ios };
}

function assetId(selector: string, attribute: string) {
  const url = document.querySelector(selector)?.getAttribute(attribute);
  return url ? new URL(url, location.href).pathname.split('/').pop() : undefined;
}

export function loadedBuildId() {
  return import.meta.env.DEV ? 'Desarrollo' : assetId('script[type="module"][src]', 'src') ?? 'No disponible';
}

export function measureViewportCSS() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;width:0;box-sizing:content-box';
  document.body.append(probe);
  const height = (unit: 'vh' | 'dvh') => {
    if (!CSS.supports('height', '100' + unit)) return undefined;
    probe.style.height = '100' + unit;
    return probe.getBoundingClientRect().height;
  };
  const vh = height('vh');
  const dvh = height('dvh');
  probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
  probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
  const safeTop = getComputedStyle(probe).paddingTop;
  const safeBottom = getComputedStyle(probe).paddingBottom;
  probe.remove();
  return { vh, dvh, safeTop, safeBottom };
}

export function readDimensions() {
  const root = document.documentElement;
  const nav = document.querySelector('.shell > .nav');
  const group = nav?.firstElementChild;
  const shell = document.querySelector('.shell');
  const viewport = window.visualViewport;
  const mode = standaloneMode();
  const { vh, dvh, safeTop, safeBottom } = measureViewportCSS();

  const px = (value?: number) => value === undefined ? 'No disponible' : `${Math.round(value * 100) / 100} px`;
  const rect = nav?.getBoundingClientRect();
  const navStyle = nav ? getComputedStyle(nav) : undefined;
  return [
    ['Standalone detectado', mode.active ? 'Sí' : 'No'],
    ['Detección', `display-mode ${mode.media ? 'sí' : 'no'} · navigator.standalone ${mode.legacy ? 'sí' : 'no'} · iOS ${mode.ios ? 'sí' : 'no'}`],
    ['Versión', version],
    ['Compilación (JS)', loadedBuildId()],
    ['CSS cargado', assetId('link[rel="stylesheet"][href]', 'href') ?? 'No disponible'],
    ['Service Worker activo', navigator.serviceWorker?.controller ? 'Sí' : 'No'],
    ['window.innerHeight', px(window.innerHeight)],
    ['window.outerHeight', px(window.outerHeight)],
    ['documentElement.clientHeight', px(root.clientHeight)],
    ['visualViewport.height', px(viewport?.height)],
    ['visualViewport.offsetTop', px(viewport?.offsetTop)],
    ['screen.height', px(screen.height)],
    ['100vh / 100dvh', `${px(vh)} / ${px(dvh)}`],
    ['Área segura superior / inferior', `${safeTop} / ${safeBottom}`],
    ['Altura del AppShell', px(shell?.getBoundingClientRect().height)],
    ['Nav arriba / abajo', `${px(rect?.top)} / ${px(rect?.bottom)}`],
    ['Posición CSS del nav', navStyle?.position ?? 'No disponible'],
    ['Padding inferior del nav', navStyle?.paddingBottom ?? 'No disponible'],
    ['Borde inferior de los botones', px(group?.getBoundingClientRect().bottom)],
    ['Borde inferior de los iconos y etiquetas', px(group ? Math.max(...Array.from(group.querySelectorAll('a span'), item => item.getBoundingClientRect().bottom)) : undefined)],
    ['Teclado virtual detectado', root.hasAttribute('data-keyboard-open') ? 'Sí' : 'No'],
    ['Offset de teclado aplicado', root.style.getPropertyValue('--keyboard-offset') || 'Ninguno'],
  ] as const;
}

export function LayoutDiagnostics({ initial }: { initial: ReturnType<typeof readDimensions> }) {
  const [rows, setRows] = useState(initial);
  const refresh = () => setRows(readDimensions());

  useEffect(() => {
    const viewport = window.visualViewport;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setRows(readDimensions()));
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-keyboard-open', 'style'] });
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return <>
    <dl className="layout-diagnostics">{rows.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <button type="button" onClick={refresh}>Actualizar medición</button>
  </>;
}
