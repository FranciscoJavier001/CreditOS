# Seguridad y privacidad

IndexedDB contiene el documento financiero cifrado y metadatos de la bóveda. El formato actual deriva una clave AES-GCM de 256 bits con PBKDF2-SHA-256, 600,000 iteraciones y una sal aleatoria de 128 bits. Cada cifrado usa un IV aleatorio de 96 bits. La clave no es exportable. El cifrado local autentica el perfil y la revisión como datos asociados. Los respaldos cifrados usan una sal independiente y otro contexto autenticado.

Un PIN de seis dígitos es vulnerable a intentos fuera de línea sobre una copia de la base. El límite progresivo de intentos se aplica en esta instalación de CreditOS. Para proteger copias de la base o respaldos usa una contraseña única y de mayor entropía. Sin el secreto correcto ni un respaldo recuperable, es posible perder el acceso a los datos.

El bloqueo por inactividad libera las referencias al estado y a la clave de la sesión. El navegador y el recolector de basura deciden cuándo se recupera la memoria. El dispositivo desbloqueado, extensiones, herramientas de desarrollo y software con acceso al dispositivo son parte del límite de confianza. El demo usa un secreto público y perfiles de IndexedDB separados.

Los datos de finanzas quedan fuera de localStorage. El service worker almacena recursos estáticos. Los CSV y JSON sin cifrar contienen información legible. En producción, el CSP limita scripts y conexiones al origen. Los estilos en línea son necesarios para el color de tarjetas y los gráficos. Sirve la compilación en un origen dedicado por HTTPS. Puedes enviar desde el host el encabezado CSP adicional `frame-ancestors 'none'`.

CreditOS carece de certificación bancaria. No solicita números de tarjeta completos, CVV, NIP ni credenciales bancarias.
