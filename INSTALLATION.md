# Instalación

## Desarrollo y producción

Usa Node.js 22 LTS. Ejecuta `npm ci`, `npm run build` y `npm run preview` para verificar la compilación local. El directorio `dist/` contiene la aplicación estática. Si se autoriza el despliegue, sirve este directorio en la raíz de un origen HTTPS dedicado. CreditOS usa rutas hash y funciona en alojamiento estático. El origen importa: un cambio de hostname, esquema o puerto crea un almacenamiento local distinto.

## iPhone

1. Abre en Safari la URL HTTPS de una instalación autorizada de CreditOS.
2. Abre el menú Compartir y elige **Añadir a pantalla de inicio**. Si Safari presenta la opción **Abrir como app web**, actívala.
3. Abre CreditOS desde el icono. Crea o desbloquea el perfil de esa instalación. Si el almacenamiento de Safari y el de la aplicación instalada aparecen separados, usa un respaldo cifrado para trasladar tus registros.
4. Deja que termine la primera carga antes de activar el modo avión. Desbloquea nuevamente y prueba una consulta. Para probar la instalación desde un equipo local, sirve `dist/` por HTTPS con un certificado confiable en el iPhone y una dirección accesible desde el teléfono.

## Layout de iOS y verificación

El layout anterior combinaba un contenedor de altura fija al viewport con un documento que también podía desplazarse. El encabezado añadía el área segura a una fila con 64 px de altura mínima. Si Safari desplazaba el documento o ajustaba el viewport visual durante la edición, la barra inferior podía quedar separada del borde visible.

- `index.html` conserva `viewport-fit=cover` y la barra de estado `black-translucent`. Declara explícitamente la compatibilidad con el modo de app web de Apple.
- `src/styles/app.css` limita el desplazamiento al panel de contenido. El encabezado y la navegación ocupan los extremos del contenedor flexible. Cada uno incorpora su área segura y pinta su propio fondo.
- `src/app/main.tsx` ajusta la altura y el desplazamiento visual mientras el teclado reduce el espacio disponible. El aviso de actualización se muestra dentro del encabezado.
- `playwright.config.ts` y `e2e/app.spec.ts` verifican la geometría en un viewport representativo de 440 × 956 px. WebKit verificó el final desplazable de 17 pantallas, incluido el detalle de tarjeta, y el ajuste del panel y del diálogo con el teclado. La suite de WebKit y Chromium completó 13 pruebas aplicables. Las áreas seguras y el teclado de esas pruebas son simulados. Safari de macOS tenía la automatización remota deshabilitada.

### Ajuste vertical del encabezado y la navegación

En WebKit a 440 × 956 px el borde de la navegación ya coincidía con el viewport. El espacio sobrante venía de los enlaces de 60 px con contenido centrado y de 4 px añadidos al área segura inferior. La medición mostró una sola aplicación del área segura inferior. El encabezado reservaba 8 px sobre sus controles, además del área segura superior.

Los siguientes valores se midieron en píxeles CSS con áreas seguras de 62 px arriba y 34 px abajo inyectadas en WebKit. El navegador de escritorio reportó 0 px de área segura sin esa simulación.

| Medición | Antes | Después |
| --- | ---: | ---: |
| `innerHeight`, `clientHeight` y `visualViewport.height` | 956 cada uno | 956 cada uno |
| `visualViewport.offsetTop` | 0 | 0 |
| Altura del AppShell | 956 | 956 |
| Altura del encabezado | 125 | 153 |
| Padding superior e inferior del encabezado | 70 / 10 | 98 / 10 |
| Altura de la navegación | 102 | 83 |
| Padding superior e inferior de la navegación | 3 / 38 | 3 / 34 |
| Altura de un enlace inferior | 60 | 45 |
| Borde inferior de la etiqueta de Inicio | 908,5 | 920 |
| Borde inferior de la navegación | 956 | 956 |

`src/styles/app.css` define los 28 px adicionales mediante `--header-extra-top` en pantallas táctiles estrechas o instaladas. Ese espaciado se suspende mientras se detecta el teclado. `e2e/app.spec.ts` comprueba las cinco etiquetas en una sola línea y que se restauren el padding y la posición al cerrar el teclado simulado. Este apartado de `INSTALLATION.md` registra la auditoría.

### Diagnóstico temporal de la PWA instalada en iOS

En la PWA abre **Más → Diagnóstico de pantalla**. En Safari y Chrome abre la misma URL con `?diagnostico=1#/mas` al final, por ejemplo `https://tu-instalacion/?diagnostico=1#/mas`. Compara capturas en la misma orientación, con el teclado cerrado y después de abrirlo y cerrarlo. Puedes usar **Actualizar medición** para repetir la lectura.

El panel identifica la versión de CreditOS, los archivos JS y CSS que se cargaron y si un Service Worker controla la página. El identificador de compilación es el nombre con huella del archivo JS. Compáralo con el JS que referencia `dist/index.html` de la compilación publicada. Si la app muestra **Nueva versión disponible**, pulsa **Actualizar** y vuelve a comprobar ambos identificadores.

La configuración declara `display: standalone` en el manifiesto y `viewport-fit=cover`, `apple-mobile-web-app-capable=yes` y `black-translucent` en el HTML. Workbox precachea el HTML y los archivos con huella, y limpia precachés obsoletos al activar una versión. La actualización requiere aceptar el aviso de la app. El controlador de `VisualViewport` aplica la altura y el desplazamiento temporales mientras detecta el teclado. El panel mide el área segura mediante un elemento CSS independiente y muestra también el padding efectivo del nav. Falta comparar estas lecturas en Safari y la PWA instalada en el mismo iPhone antes de ajustar el posicionamiento específico de iOS.

## Comprobaciones pendientes en un iPhone físico

- En Safari y al abrir la PWA desde la pantalla de inicio, verifica en tema claro y oscuro que la barra de estado sea legible y que la Dynamic Island quede libre. El fondo superior debe llegar al borde físico.
- Confirma que el color de navegación llega al borde inferior y que sus botones quedan por encima del indicador de inicio, tanto en vertical como en horizontal.
- Desplázate hasta el final de las pantallas y de los formularios largos. Abre y cierra el teclado en Movimientos y en el diálogo de registro rápido. Comprueba que el campo enfocado sea visible y que la barra vuelva al borde inferior al cerrar el teclado.
- Prueba el texto aumentado y VoiceOver. Comprueba también la carga sin conexión, una actualización y la descarga de respaldos en Archivos.
