# CreditOS · 0.1.0

**Controla tu presente. Anticipa tu futuro.**

PWA de finanzas personales en español para registrar cuentas, tarjetas, movimientos, compromisos y patrimonio. Usa IndexedDB y Web Crypto en el navegador. El perfil personal se inicia vacío y la demostración usa un perfil independiente.

## Ejecutar localmente

Requisito recomendado: Node.js 22.13 o posterior dentro de la línea 22 LTS, y npm.

```bash
npm ci
npm run dev
```

Para probar el service worker y el modo offline, usa la compilación de producción:

```bash
npm run build
npm run preview
```

Abre la dirección local que muestra Vite. Consulta el [manual de instalación](INSTALLATION.md) para HTTPS, iPhone y comprobaciones físicas, y el [manual de respaldo y recuperación](BACKUP_RECOVERY.md) para conservar tus datos.

## Verificación

```bash
npx playwright install chromium webkit
npm run lint
npm run typecheck
npm run test
npm run test:e2e
npm run build
```

Consulta [arquitectura](ARCHITECTURE.md), [reglas financieras](FINANCIAL_RULES.md), [seguridad](SECURITY.md) e [historial de cambios](CHANGELOG.md).

## Límites del modelo

Los saldos y estados de cuenta son manuales. El dashboard distingue la liquidez desconocida de un saldo de cero. Las proyecciones cubren el mes en curso y los once siguientes. La fecha de liquidación depende de los pagos proyectados y de los términos registrados. El detalle de tarjeta estima la liquidación con un pago fijo y la tasa anual registrada. Esa estimación no se aplica al libro ni al horizonte general. Para compras financiadas con intereses se captura el importe total pactado.

El presupuesto proyectado utiliza una distribución proporcional por días y descuenta las salidas programadas. Los presupuestos con filtros cruzados pueden solaparse. Un estado de cuenta oficial reemplaza la estimación de las mensualidades con fecha en su mes de vencimiento. Ajusta las fechas de primer cargo según tu banco.

Un enlace opcional entre un pago de tarjeta y un ciclo o mensualidad permite conciliarlos. Las mensualidades sin un pago vinculado se muestran pendientes. La referencia bancaria permite detectar movimientos duplicados. Para evitar duplicar una operación al capturar un saldo de banco, consulta el libro antes de registrar la diferencia.

Las pruebas de navegador emulan el viewport y WebKit. La Dynamic Island en hardware, el teclado de iOS y la instalación desde Safari requieren un iPhone físico.
