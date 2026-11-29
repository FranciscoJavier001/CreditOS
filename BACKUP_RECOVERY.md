# Respaldo y recuperación

1. Abre **Más → Seguridad y respaldos**.
2. En **Exportar respaldo cifrado**, ingresa y confirma un secreto de respaldo. Puedes usar uno diferente del acceso al perfil. Descarga el JSON y guárdalo en un lugar seguro.
3. Para recuperar, crea o abre tu perfil personal en CreditOS, selecciona **Abrir respaldo** e ingresa el secreto del archivo si está cifrado. Revisa el resumen.
4. Si deseas reemplazar los datos y preferencias del perfil abierto, escribe **RESTAURAR**. La restauración conserva el secreto de acceso del perfil actual y guarda el documento restaurado en una sola transacción.
5. Comprueba que el dashboard, las cuentas, las tarjetas y los movimientos coinciden con el respaldo.

Guarda un respaldo del perfil actual antes de reemplazarlo si necesitas conservar ambos estados. El formato detecta alteraciones mediante AES-GCM en el archivo cifrado. El JSON sin cifrar usa SHA-256 para detectar errores accidentales y contiene información financiera legible. La importación rechaza identificadores y referencias duplicadas. El CSV sirve para consultar o analizar movimientos, tarjetas y obligaciones en una hoja de cálculo.

Eliminar la PWA, borrar los datos del origen o perder el dispositivo puede eliminar el perfil. La solicitud de almacenamiento persistente depende del navegador. Guarda el archivo y su secreto fuera del dispositivo y prueba la recuperación antes de depender del respaldo.
