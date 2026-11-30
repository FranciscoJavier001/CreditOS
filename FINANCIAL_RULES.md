# Reglas financieras

- Todas las cantidades persistidas son enteros seguros en unidades menores y pertenecen a una moneda explícita.
- El crédito disponible representa capacidad de endeudamiento. La liquidez se deriva de cuentas propias de disponibilidad inmediata.
- El saldo deudor y el saldo a favor se presentan por separado.
- Una compra se reconoce una vez. El pago de tarjeta y la transferencia interna aplican apuntes sin volver a reconocer el gasto.
- La conciliación registra diferencias auditables. El saldo inicial se registra independientemente de los ingresos.
- Los eventos futuros tienen fecha y no alteran la liquidez actual. Los escenarios trabajan sobre una copia lógica.

## Fórmulas y fechas

- Disponible de tarjeta = límite − saldo firmado − retenciones + diferencia de disponibilidad informada. Un saldo firmado negativo es un saldo a favor.
- Utilización = deuda de las tarjetas activas / suma de sus límites × 100. Si el límite agregado es cero, la utilización está sin determinar.
- Patrimonio = saldo de cuentas + valuación de activos − pasivos adicionales − saldo firmado de tarjetas. Evita registrar una inversión en cuentas y en patrimonio a la vez.
- Flujo del mes = apuntes del mes sobre cuentas de disponibilidad inmediata. Una compra con crédito registra gasto, y el pago registra la salida de efectivo. Las transferencias entre dos cuentas inmediatas se compensan.
- En MSI, las mensualidades anteriores a la última se redondean hacia abajo al centavo y la última absorbe el remanente. Vincular un pago confirma el cargo sin crear apuntes.
- Las fechas de corte estimadas usan el último día del mes cuando falta el día configurado. El vencimiento se deriva del corte hasta registrar el estado de cuenta.
- Quincenal representa intervalos de 15 días. Las repeticiones mensuales conservan el día original después de meses cortos.
- El redondeo de cálculos proporcionales usa el entero más cercano y las mitades se alejan de cero.
- Si ya actualizaste un saldo informado, puedes vincular el ajuste con un movimiento posterior cuando coinciden instrumento e importe firmado. El apunte queda documentado y el saldo ajustado se conserva. Solo se admite un vínculo por ajuste.
- La liquidez actual utiliza cuentas activas de disponibilidad inmediata. Archivar una cuenta conserva su saldo registrado a efectos patrimoniales.
- La estimación de liquidación por tarjeta usa pagos mensuales fijos. Calcula el interés con la tasa anual nominal dividida entre 12 y excluye las mensualidades pendientes registradas del principal estimado. Es independiente de la proyección general.

## Cuentas por cobrar

El saldo se deriva del precio menos los abonos válidos, incluido el anticipo, y aumenta cuando se registra una reversión. El crédito original se deriva del precio menos el anticipo válido. Una cuota programada representa un cobro esperado. El saldo pendiente sin cuota se prevé en la fecha límite cuando una deuda anterior tiene ese dato. Las deudas nuevas se proyectan conforme se programan sus cuotas. Los cobros vencidos siguen visibles en el calendario y las alertas. Las proyecciones excluyen los cobros ya vencidos de los ingresos futuros.

Los cobros con cuenta receptora generan un solo movimiento de cuenta y se guardan en la misma operación que el abono. Un cobro convierte el activo por cobrar en efectivo registrado. La devolución del principal de un préstamo y la cobranza de una venta o servicio se muestran como cobros del saldo, con efecto en el flujo de caja. El módulo no reconoce de nuevo el ingreso de la venta o servicio. El costo y la utilidad acordada se pueden consultar en el detalle. Vincular un gasto existente conserva su movimiento original.

Una reprogramación conserva la fecha prevista original de las asignaciones ya cobradas. Una corrección guarda una reversión y un nuevo cobro. Una cancelación retira el saldo del patrimonio y de los cobros esperados, y conserva el motivo y los pagos previos. Los pagos mayores al saldo se rechazan. La referencia y los datos del cobro permiten detectar repeticiones.

Las fotografías opcionales se guardan en la bóveda local, junto con el resto del libro. Cada archivo admite hasta 1 MB en JPG, PNG, WebP o GIF. WhatsApp se abre como borrador por acción explícita. Las alertas se calculan cuando se consulta CreditOS.
