# Instalación

## Desarrollo y producción

Usa Node.js 22 LTS. Ejecuta `npm ci`, `npm run build` y `npm run preview` para verificar la compilación local. El directorio `dist/` contiene la aplicación estática. Si se autoriza el despliegue, sirve este directorio en la raíz de un origen HTTPS dedicado. CreditOS usa rutas hash y funciona en alojamiento estático. El origen importa: un cambio de hostname, esquema o puerto crea un almacenamiento local distinto.

## iPhone

1. Abre en Safari la URL HTTPS de una instalación autorizada de CreditOS.
2. Abre el menú Compartir y elige **Añadir a pantalla de inicio**. Si Safari presenta la opción **Abrir como app web**, actívala.
3. Abre CreditOS desde el icono. Crea o desbloquea el perfil de esa instalación. Si el almacenamiento de Safari y el de la aplicación instalada aparecen separados, usa un respaldo cifrado para trasladar tus registros.
4. Deja que termine la primera carga antes de activar el modo avión. Desbloquea nuevamente y prueba una consulta. Para probar la instalación desde un equipo local, sirve `dist/` por HTTPS con un certificado confiable en el iPhone y una dirección accesible desde el teléfono.

## Comprobación en dispositivo físico

- En Safari y desde la pantalla de inicio, verifica que los controles superiores quedan debajo de la barra de estado y de la Dynamic Island.
- Comprueba que el fondo de navegación llega al borde inferior, que el indicador de inicio queda libre y que la última fila se puede desplazar entera.
- En vertical y horizontal, prueba formularios largos con el teclado abierto, el desplazamiento dentro del registro rápido y el foco al moverte entre campos.
- Aumenta el tamaño del texto y usa VoiceOver para verificar encabezados, campos, lectura de importes y navegación.
- Prueba modo oscuro y claro, cerrar y reabrir, modo avión, cambio de versión y recuperación del foco tras el tiempo de bloqueo.
- Confirma que iOS descarga y puede volver a abrir un respaldo desde Archivos.
