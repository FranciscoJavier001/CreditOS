# Arquitectura de CreditOS

1. Configurar el cliente estático, bóveda local y navegación adaptable.
2. Implementar el libro de movimientos y la conciliación con operaciones atómicas.
3. Añadir compromisos fechados, calendarios y presupuestos.
4. Derivar alertas, historial y proyecciones del libro.
5. Verificar respaldos, funcionamiento offline y experiencia móvil.

La bóveda usa un documento financiero cifrado y versionado por perfil. Cada edición valida el documento y lo persiste con control optimista de revisión. Una operación que afecta cuentas, tarjetas y obligaciones se confirma completa o se rechaza. El coste de lectura y escritura crece con el historial; es una decisión inicial para evitar índices con datos financieros sin cifrar.

El dominio separa instrumentos, movimientos con apuntes, compromisos, ciclos, planes, patrimonio, objetivos, proyecciones y ajustes. Las consultas derivadas no escriben en el libro. Todas las fechas financieras se representan como fechas civiles ISO.

`src/domain` define entidades y operaciones monetarias y de fechas. `src/services` aloja el libro, proyecciones, alertas, cifrado y respaldos. `src/database` gestiona Dexie y revisiones. `src/app` lleva la ruta, sesión y componentes comunes. `src/features` contiene las pantallas. Vite genera el service worker y los assets de instalación para el cliente estático.

La versión 2 de IndexedDB agrega valores predeterminados a los metadatos de los intentos de acceso. El documento cifrado tiene su propia versión. Los campos opcionales incorporados al documento v1 se inicializan tras descifrar y validar. El respaldo portátil tiene un encabezado independiente. Una revisión obsoleta debe volver a desbloquear antes de intentar guardar.

Los saldos de apertura, conciliaciones, apuntes, cronogramas, cortes confirmados y pagos se conservan en sus respectivas entidades. Los snapshots guardan el último estado observado de cada fecha y moneda. Las proyecciones mantienen saldos simulados por tarjeta y nunca escriben en IndexedDB. Para los eventos vencidos, el motor revisa hasta un año hacia atrás. Los indicadores no convierten monedas automáticamente.
