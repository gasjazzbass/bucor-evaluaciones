# Bucor · Evaluaciones

Chequeo automático de la pantalla de ingreso.

## Qué revisa

En cada pull request y en cada push a `main`, GitHub Actions sirve este sitio estático en la propia máquina del workflow y lo abre con Chromium (Playwright, sin ventana).

El chequeo confirma dos cosas:

- la página carga sin errores de JavaScript no capturados;
- se ve la pantalla de ingreso, con el email, la contraseña y los botones «Ingresar» y «Continuar con Google».

No inicia sesión y no escribe en Supabase. Cualquier pedido a `*.supabase.co` se corta en el navegador, así que la prueba no usa credenciales ni depende de la base de producción.

Para correrlo en local: `npm ci`, `npx playwright install chromium` y `npm test`.
