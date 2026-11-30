# Historial de cambios

## Cuentas por cobrar

- `src/features/receivables.tsx`, `src/app/main.tsx` y `src/styles/app.css` incorporan **Más → Deudas**. Incluye personas, saldos y filtros, cuotas, abonos y correcciones auditables, fotografías locales y borradores de WhatsApp. Los elementos temporales de diagnóstico se retiraron.
- `src/services/receivables.ts`, `src/services/ledger.ts`, `src/services/planning.ts`, `src/features/overview.tsx`, `src/features/settings.tsx` y `src/features/records.tsx` integran las cuentas por cobrar con movimientos, patrimonio, calendario, proyecciones y alertas configurables.
- `src/domain/model.ts` migra los libros anteriores al abrirlos. Añade listas vacías de personas, deudas, cuotas, cobros y auditoría, además de una anticipación de alertas inicial de siete días. Las asignaciones se guardan dentro de cada cobro. La versión del formato y la estructura de IndexedDB se conservan.
- `src/services/backup.ts` comprueba la huella del JSON original antes de aplicar los valores por defecto y valida las relaciones de los nuevos registros. Los respaldos existentes siguen usando su formato y credenciales originales.
- `src/tests/receivables.test.ts` y `e2e/app.spec.ts` cubren el ejemplo de la cámara, la persistencia, los respaldos, la migración y las reglas de cobro. La validación final de la barra, el teclado y el selector de fotos en la PWA instalada sigue pendiente en un iPhone físico.

## 0.1.0

- Perfil personal y demostración independiente, acceso por PIN o contraseña y bóveda cifrada.
- Cuentas, tarjetas, libro de movimientos, conciliaciones, ciclos, compras financiadas y obligaciones.
- Dashboard, calendario, presupuestos, patrimonio, metas, historial, alertas y escenarios.
- Respaldo cifrado, exportaciones legibles, restauración validada y soporte PWA.
