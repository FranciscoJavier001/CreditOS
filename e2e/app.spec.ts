import { expect, test, type Page } from '@playwright/test';

async function createProfile(page: Page) {
  await page.goto('/');
  await page.getByLabel('PIN de seis dígitos o contraseña').fill('123456');
  await page.getByLabel('Repite el secreto').fill('123456');
  await page.getByRole('button', { name: 'Crear perfil' }).click();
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
  await page.getByLabel('PIN o contraseña').fill('123456');
  await page.getByRole('button', { name: 'Desbloquear' }).click();
  await expect(page.locator('.balance')).toHaveText('••••••');
  await page.getByRole('button', { name: 'Mostrar importes' }).click();
  await expect(page.locator('.balance')).toHaveText('$1,750.00');
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('navegación móvil, tema y aislamiento de la demostración', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Abrir demostración' }).click();
  await expect(page.locator('.balance')).toHaveText('$12,500.00');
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
  await page.getByRole('button', { name: 'Bloquear', exact: true }).click();
  await createProfile(page);
  await expect(page.locator('.balance')).toHaveText('Sin determinar');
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
  await page.getByLabel('PIN o contraseña').fill('123456');
  await page.getByRole('button', { name: 'Desbloquear' }).click();
  await addAccount(page);
  await nav(page).getByRole('link', { name: 'Inicio' }).click();
  await expect(page.locator('.balance')).toHaveText('$1,500.00');
});

test('bloquea el perfil tras el tiempo configurable', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'El reloj controlado se verifica una vez.');
  await page.clock.install();
  await createProfile(page);
  await nav(page).getByRole('link', { name: 'Más' }).click();
  await page.getByRole('link', { name: 'Configuración' }).click();
  await page.getByLabel('Bloqueo tras minutos de inactividad').fill('1');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Preferencias guardadas.' })).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole('heading', { name: 'Desbloquea tu bóveda' })).toBeVisible();
  await expect(nav(page)).not.toBeVisible();
});

test('concilia un pago de tarjeta y restaura un respaldo cifrado desde la interfaz', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'Descarga e importación se verifican en Chromium.');
  await createProfile(page);
  await addAccount(page);
  await nav(page).getByRole('link', { name: 'Tarjetas' }).click();
  await page.getByRole('button', { name: 'Nueva tarjeta' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Tarjeta de prueba');
  await page.getByLabel('Límite', { exact: true }).fill('3000');
  await page.getByLabel('Saldo deudor (negativo si está a favor)').fill('700');
  await page.getByRole('button', { name: 'Guardar' }).click();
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
