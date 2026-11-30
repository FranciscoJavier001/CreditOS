import { expect, test, type Page } from '@playwright/test';

async function createProfile(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ir a Inicio' }).click();
  await expect(page.getByRole('heading', { name: 'Resumen financiero' })).toBeVisible();
}
async function addAccount(page: Page) {
  await page.getByRole('link', { name: 'Registrar cuenta' }).click();
  await page.getByRole('button', { name: 'Nueva cuenta' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Efectivo de prueba');
  await page.getByLabel('Saldo inicial').fill('1500.00');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: 'Efectivo de prueba' })).toBeVisible();
}
const nav = (page: Page) => page.getByRole('navigation', { name: 'Navegación principal' });

async function addCard(page: Page) {
  await nav(page).getByRole('link', { name: 'Tarjetas' }).click();
  await page.getByRole('button', { name: 'Nueva tarjeta' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Tarjeta de prueba');
  await page.getByLabel('Límite', { exact: true }).fill('3000');
  await page.getByLabel('Saldo deudor (negativo si está a favor)').fill('700');
  await page.getByRole('button', { name: 'Guardar' }).click();
}

test('perfil, cuenta, movimiento, privacidad y persistencia', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await createProfile(page);
  await expect(page.getByText('Sin determinar').first()).toBeVisible();
  await addAccount(page);
  await page.getByRole('button', { name: 'Registro rápido' }).click();
  await page.getByLabel('Tipo de movimiento').selectOption('Ingreso');
  await page.getByLabel('Descripción', { exact: true }).fill('Ingreso de prueba');
  await page.getByLabel('Importe', { exact: true }).fill('250');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('dialog', { name: 'Registro rápido' })).not.toBeVisible();
  await nav(page).getByRole('link', { name: 'Inicio' }).click();
  await expect(page.locator('.balance')).toHaveText('$1,750.00');
  await page.getByRole('button', { name: 'Ocultar importes' }).click();
  await expect(page.locator('.balance')).toHaveText('••••••');
  await page.reload();
  await expect(page.locator('.balance')).toHaveText('••••••');
  await page.getByRole('button', { name: 'Mostrar importes' }).click();
  await expect(page.locator('.balance')).toHaveText('$1,750.00');
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('navegación móvil y cambio de tema', async ({ page }) => {
  await createProfile(page);
  const navigation = nav(page);
  const movements = navigation.getByRole('link', { name: 'Movimientos' });
  await movements.click();
  await expect(movements).toHaveAttribute('aria-current', 'page');
  const lines = await navigation.locator('a span').evaluateAll(labels => labels.map(label => {
    const range = document.createRange();
    range.selectNodeContents(label);
    return range.getClientRects().length;
  }));
  expect(lines).toEqual([1, 1, 1, 1, 1]);
  await nav(page).getByRole('link', { name: 'Calendario' }).click();
  await expect(page.getByRole('heading', { name: 'Calendario', exact: true })).toBeVisible();
  const boundary = await nav(page).boundingBox();
  expect(boundary).not.toBeNull();
  expect((boundary?.y ?? 0) + (boundary?.height ?? 0)).toBeCloseTo(page.viewportSize()!.height, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await nav(page).getByRole('link', { name: 'Más' }).click();
  await page.getByRole('link', { name: 'Configuración' }).click();
  await page.getByLabel('Tema', { exact: true }).selectOption('light');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('respeta los bordes y permite llegar al final de cada pantalla móvil', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone-17-pro-max', 'Geometría de 440 × 956.');
  await createProfile(page);

  await addCard(page);
  const cardPath = await page.getByRole('link', { name: /Tarjeta de prueba/ }).getAttribute('href');

  await expect(nav(page)).toHaveCSS('position', 'fixed');
  // WebKit de escritorio no reproduce los recortes físicos de iOS.
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-top', '62px');
    document.documentElement.style.setProperty('--safe-bottom', '34px');
  });
  const screens = [
    ['/', 'Resumen financiero'], ['/tarjetas', 'Tarjetas'],
    [cardPath!.slice(1), 'Tarjeta de prueba'],
    ['/movimientos', 'Movimientos'], ['/calendario', 'Calendario'], ['/mas', 'Más'],
    ['/cuentas', 'Cuentas'], ['/ingresos', 'Ingresos'], ['/obligaciones', 'Gastos y obligaciones'],
    ['/mensualidades', 'Meses sin intereses'], ['/presupuestos', 'Presupuestos'], ['/deudas', 'Deudas'],
    ['/inversiones', 'Inversiones y patrimonio'], ['/objetivos', 'Objetivos'],
    ['/proyecciones', 'Proyecciones'], ['/alertas', 'Alertas'],
    ['/configuracion', 'Configuración'], ['/seguridad', 'Seguridad y respaldos'],
  ];
  for (const [path, heading] of screens) {
    await page.evaluate(route => { location.hash = route; }, path);
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    const bounds = await page.locator('.shell').evaluate(shell => {
      const header = shell.querySelector('.top')!;
      const toolbar = shell.querySelector('.top-inner')!;
      const scroller = shell.querySelector('.scrolling')!;
      const navigation = shell.querySelector('.nav')!;
      const navigationBottomBeforeScroll = navigation.getBoundingClientRect().bottom;
      scroller.scrollTop = scroller.scrollHeight;
      const contentEnd = shell.querySelector('.content > :last-child')!.getBoundingClientRect().bottom;
      return {
        header: header.getBoundingClientRect().top,
        toolbar: toolbar.getBoundingClientRect().top,
        navigationBottomBeforeScroll,
        navTop: navigation.getBoundingClientRect().top,
        navBottom: navigation.getBoundingClientRect().bottom,
        linksBottom: navigation.firstElementChild!.getBoundingClientRect().bottom,
        contentEnd,
        scrollBottom: scroller.getBoundingClientRect().bottom,
        height: innerHeight,
      };
    });
    expect(bounds.header, path).toBe(0);
    expect(bounds.toolbar, path).toBe(98);
    expect(bounds.navBottom, path).toBeCloseTo(bounds.height, 0);
    expect(bounds.navBottom, path).toBe(bounds.navigationBottomBeforeScroll);
    expect(bounds.navBottom - bounds.linksBottom, path).toBe(34);
    expect(bounds.scrollBottom, path).toBeCloseTo(bounds.navTop, 0);
    expect(bounds.contentEnd, path).toBeLessThanOrEqual(bounds.scrollBottom);
  }
  // Simula una discrepancia entre la altura del AppShell y la del viewport.
  const detached = await page.locator('.shell').evaluate(shell => {
    (shell as HTMLElement).style.height = '860px';
    const bar = shell.querySelector('.nav')!;
    const label = bar.querySelector('a span')!.getBoundingClientRect();
    const hit = document.elementFromPoint(label.left + label.width / 2, label.top + label.height / 2);
    return {
      shellBottom: shell.getBoundingClientRect().bottom,
      barBottom: bar.getBoundingClientRect().bottom,
      labelBottom: label.bottom,
      clickable: hit !== null && bar.contains(hit),
    };
  });
  expect(detached).toEqual({ shellBottom: 860, barBottom: 956, labelBottom: 922, clickable: true });
});

test('reduce el layout al viewport del teclado y lo restaura al salir del campo', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone-17-pro-max', 'Viewport visual simulado.');
  await createProfile(page);
  await nav(page).getByRole('link', { name: 'Movimientos' }).click();
  await page.getByLabel('Importe', { exact: true }).focus();
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-bottom', '34px');
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: { value: 600 },
      offsetTop: { value: 24 },
    });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('html')).toHaveAttribute('data-keyboard-open', '');
  const keyboardBounds = await nav(page).evaluate(element => element.getBoundingClientRect().bottom);
  expect(keyboardBounds).toBeCloseTo(624, 0);
  await expect(nav(page)).toHaveCSS('padding-bottom', '0px');
  await expect(nav(page)).toHaveCSS('position', 'static');

  await page.getByLabel('Importe', { exact: true }).blur();
  await expect(page.locator('html[data-keyboard-open]')).toHaveCount(0);
  const restored = await page.locator('.shell').evaluate(shell => ({
    top: shell.getBoundingClientRect().top,
    keyboardHeight: document.documentElement.style.getPropertyValue('--keyboard-height'),
    keyboardOffset: document.documentElement.style.getPropertyValue('--keyboard-offset'),
    headerPadding: getComputedStyle(shell.querySelector('.top')!).paddingTop,
  }));
  expect(restored).toEqual({ top: 0, keyboardHeight: '', keyboardOffset: '', headerPadding: '36px' });
  const fullBounds = await nav(page).evaluate(element => element.getBoundingClientRect().bottom);
  expect(fullBounds).toBeCloseTo(956, 0);
  await expect(nav(page)).toHaveCSS('padding-bottom', '34px');
  await expect(nav(page)).toHaveCSS('position', 'fixed');

  await page.getByRole('button', { name: 'Registro rápido' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registro rápido' });
  await dialog.getByLabel('Importe', { exact: true }).focus();
  await expect(page.locator('html')).toHaveAttribute('data-keyboard-open', '');
  const dialogBottom = await dialog.evaluate(element => element.getBoundingClientRect().bottom);
  expect(dialogBottom).toBeLessThanOrEqual(624);
});

test('carga instalada y escritura offline después del precache', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'chromium', 'Control del modo offline y del service worker en Chromium.');
  await createProfile(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const manifest = await page.request.get('/manifest.webmanifest');
  expect((await manifest.json()).display).toBe('standalone');
  await context.setOffline(true);
  await page.reload();
  await addAccount(page);
  await nav(page).getByRole('link', { name: 'Inicio' }).click();
  await expect(page.locator('.balance')).toHaveText('$1,500.00');
});

test('mantiene el perfil abierto tras un periodo de inactividad', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'El reloj controlado se verifica una vez.');
  await page.clock.install();
  await createProfile(page);
  await page.clock.fastForward(121 * 60_000);
  await expect(nav(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Resumen financiero' })).toBeVisible();
});

test('concilia un pago de tarjeta y restaura un respaldo cifrado desde la interfaz', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'Descarga e importación se verifican en Chromium.');
  await createProfile(page);
  await addAccount(page);
  await addCard(page);
  await page.getByRole('link', { name: /Tarjeta de prueba/ }).click();
  await page.getByRole('button', { name: 'Registrar ciclo' }).click();
  await page.getByLabel('Saldo al corte', { exact: true }).fill('500');
  await page.getByLabel('Pago mínimo', { exact: true }).fill('50');
  await page.getByLabel('Pago para no generar intereses', { exact: true }).fill('500');
  await page.getByRole('button', { name: 'Guardar' }).click();
  const cyclePanel = page.getByRole('heading', { name: 'Ciclos de facturación' }).locator('xpath=../..');
  await expect(cyclePanel.getByText('Pendiente $500.00', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Registro rápido' }).click();
  await page.getByLabel('Tipo de movimiento').selectOption('Pago de tarjeta');
  await page.getByLabel('Descripción', { exact: true }).fill('Pago parcial');
  await page.getByLabel('Importe', { exact: true }).fill('200');
  await page.getByLabel('Aplicar a ciclo', { exact: true }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(cyclePanel.getByText('Pendiente $300.00', { exact: false })).toBeVisible();
  await nav(page).getByRole('link', { name: 'Más' }).click();
  await page.getByRole('link', { name: 'Seguridad y respaldos' }).click();
  await page.getByLabel('Secreto del respaldo', { exact: true }).fill('567890');
  await page.getByRole('heading', { name: 'Exportar respaldo cifrado' }).locator('..').getByLabel('Confirmación', { exact: true }).fill('567890');
  const downloadReady = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar respaldo' }).click();
  const download = await downloadReady;
  const path = await download.path();
  const { readFile } = await import('node:fs/promises');
  const encrypted = await readFile(path);
  expect(encrypted.toString()).not.toContain('Tarjeta de prueba');
  await page.getByLabel('Archivo JSON').setInputFiles({ buffer: encrypted, name: 'respaldo.json', mimeType: 'application/json' });
  await page.getByLabel('Secreto del respaldo cifrado').fill('567890');
  await page.getByRole('button', { name: 'Validar respaldo' }).click();
  await expect(page.getByText('1 cuentas · 1 tarjetas · 1 movimientos', { exact: false })).toBeVisible();
  await page.getByLabel('Escribe RESTAURAR para reemplazar los datos').fill('RESTAURAR');
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Respaldo restaurado.' })).toBeVisible();
  await nav(page).getByRole('link', { name: 'Inicio' }).click();
  await expect(page.locator('.balance')).toHaveText('$1,300.00');
});

test('registra y liquida la cámara en Deudas, con cobros vigentes después de recargar', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone-17-pro-max', 'Flujo de cuentas por cobrar en WebKit móvil.');
  await createProfile(page);
  await addAccount(page);
  await nav(page).getByRole('link', { name: 'Más' }).click();
  await page.getByRole('link', { name: 'Deudas' }).click();
  await page.getByRole('button', { name: 'Registrar persona' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Ana Cámara');
  await page.getByLabel('Teléfono con código de país').fill('525512345678');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('link', { name: /Ana Cámara/ })).toBeVisible();

  await page.getByRole('button', { name: 'Nueva deuda' }).click();
  const creation = page.getByLabel('Fecha de creación', { exact: true });
  const end = new Date((await creation.inputValue()) + 'T12:00:00Z');
  const day = (offset: number) => new Date(end.getTime() + (offset - 19) * 86_400_000).toISOString().slice(0, 10);
  const concept = 'Cámara de seguridad con memoria';
  await page.getByLabel('Concepto', { exact: true }).fill(concept);
  await page.getByLabel('Precio total acordado').fill('2500');
  await page.getByLabel('Anticipo recibido').fill('1230');
  await creation.fill(day(0));
  await page.getByLabel('Fecha y hora del anticipo').fill(day(0) + 'T12:00');
  await page.getByLabel('Fecha límite de liquidación').fill(day(17));
  await page.getByLabel('Cuenta receptora del anticipo').selectOption({ label: 'Efectivo de prueba · MXN' });
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('link', { name: new RegExp(concept) }).click();
  await expect(page.locator('.balance')).toHaveText('$1,270.00');

  for (const [offset, amount] of [[3, '100'], [10, '456'], [17, '714']] as const) {
    await page.getByRole('button', { name: 'Programar cuota' }).click();
    await page.getByLabel('Fecha personalizada', { exact: true }).fill(day(offset));
    if (offset === 17) {
      await page.getByRole('button', { name: 'Liquidar saldo restante' }).click();
      await expect(page.getByText(/Importe de la última cuota/)).toContainText('$714.00');
    } else {
      await page.getByLabel('Importe esperado').fill(amount);
    }
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('heading', { name: 'Programar cuota' })).toHaveCount(0);
  }
  await expect(page.getByText(/Pendiente por programar/)).toHaveCount(0);

  for (const [offset, amount, balance] of [[3, '100', '$1,170.00'], [10, '456', '$714.00'], [17, '714', '$0.00']] as const) {
    await page.getByRole('button', { name: 'Registrar abono' }).click();
    await page.getByLabel('Importe recibido').fill(amount);
    await page.getByLabel('Fecha y hora real del pago').fill(day(offset) + 'T12:00');
    await page.getByLabel('Cuenta receptora', { exact: true }).selectOption({ label: 'Efectivo de prueba · MXN' });
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.locator('.balance')).toHaveText(balance);
  }

  await page.reload();
  await expect(page.getByText('Liquidada · Saldo pendiente')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Compartir comprobante' })).toHaveCount(4);
  await nav(page).getByRole('link', { name: 'Inicio' }).click();
  await expect(page.locator('.balance')).toHaveText('$4,000.00');
});
