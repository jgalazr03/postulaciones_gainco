# CLAUDE.md — Postulaciones GAINCO (formulario público)

## Qué es este proyecto

Sitio público de GAINCO. **Vanilla JavaScript + Vite + Tailwind CSS v4** (sin framework). Es la app más simple del suite y, desde agosto de 2026, es **multi-página**: dos productos distintos que comparten dominio y deploy. Desde 2026-11-30 lo sirve un **servidor propio** (`server.js`) que da a cada vacante su ruta `/vacante/<slug>` con vista previa propia; no hay router de cliente (el sitio de empleos elige la vista con `history.state` y la dirección, ver «Cómo se sirve el sitio»).

| Página | URL | Para quién | Estado |
|---|---|---|---|
| `index.html` | `empleos.gainco.mx` | Candidato externo | Reescrita 2026-11-30 (sitio de empleos, M3); abre/cierra con `PUBLIC_EMPLEOS_ENABLED` del servidor |
| `apoyo-escolar.html` | `empleos.gainco.mx/apoyo-escolar` | **Trabajador ya contratado** | Escondida desde 2026-11-30 (decisión del dueño); se reactiva con `APOYO_ESCOLAR_ACTIVO=1` en Railway |

> **El nombre que ve el trabajador es «Apoyo para estudios»**, no «apoyo de útiles escolares» (backend mig. 180): con dinero de por medio, amarrarlo a «útiles» prometía menos de lo que el apoyo es. En el código, los archivos, la ruta `/apoyo-escolar` y la clave `escolar_2026_2027` **siguen llamándose así a propósito** — son identidad, no etiqueta, y renombrarlos rompería enlaces ya emitidos. Si encuentras «útiles escolares» en un texto visible, es un resto: quítalo. Este documento sigue diciendo «apoyo escolar» para referirse al módulo.

El formulario de postulación es el primer punto de contacto del candidato y alimenta el funnel que continúa en `rh-worker-management-frontend`. El registro de apoyo escolar es un trámite interno de RH que casualmente vive aquí: es la única superficie pública del suite, y montarlo aquí evita un repo y un deploy nuevos.

> **Dos sistemas de diseño coexisten en este repo, a propósito.** Antes de unificarlos, leer la sección «Dos sistemas de diseño».

> Workspace padre: ver `../CLAUDE.md` (`gainco-suite`) para mapa de repos, convenciones cruzadas y la regla "commits por sub-repo".

## Comandos

```bash
npm run dev          # Vite dev server (http://localhost:5173)
npm run build        # Build a dist/
npm run preview      # Preview del build (Vite; no es producción: no inyecta metadatos por vacante)
npm start            # node server.js: sirve dist/ en 0.0.0.0:$PORT (default 3000) — para Railway
npm test             # node --test: slug (test/slug.test.js) y token en cabecera (test/token-cabecera.test.js)
```

Sin linter ni TypeScript. Las únicas pruebas del repo son las del slug y las del token en cabecera; las comprobaciones de navegador y del servidor viven en `Suite/.agent-workspace/empleos-publico/rutas-vacante/guiones/`. Para probar como en producción: `npm run build && PORT=4391 npm start` (con `VITE_EMPLEOS_MOCK=1` en el build, el servidor sirve las vacantes simuladas).

## Stack

- **Vanilla JS (ES2020)** — sin React, sin router, sin state manager. Intencional.
- **Vite 7** como bundler, en modo **multi-página** (`build.rollupOptions.input` en `vite.config.js`). Cada HTML de la raíz es una entrada; agregar una página nueva = agregar su entrada ahí, o Vite no la compila.
- **Tailwind CSS v4** vía `@tailwindcss/vite` — desde la reescritura de 2026-11-30 ninguna página lo importa (el plugin queda en `vite.config.js` sin efecto).
- **`@material/web` 2.5.0** — sólo `index.html` (decisión del dueño para el sitio de empleos; ver «Dos sistemas de diseño»).
- **`@fontsource-variable/roboto-flex`** — tipografía de Android, self-hosted; la usan las dos páginas.
- **`@fontsource/outfit`** — títulos del sitio de empleos (sólo latin 600 y 700), self-hosted desde 2026-11-30: la hoja de Google Fonts bloqueaba la primera pintura (con la hoja retrasada 8 s, pantalla en blanco 9 s).
- **`server.js`** (Node ≥ 20, sólo módulos `node:`; sin dependencias) sirve el build en runtime (Railway). Reemplazó a `serve` el 2026-11-30; ver «Cómo se sirve el sitio».

## Dos sistemas de diseño

Cada página tiene el suyo y no se unifican (cada uno responde a una decisión distinta del dueño):

- **`src/empleos/empleos.css`** (postulación) — M3 con los componentes oficiales de `@material/web` (botones, campos, select, radio, checkbox, progreso, ripple; sólo se importan los que se usan, en `src/main.js`). Mismo esquema generado de `#004979` que apoyo escolar; títulos en Outfit. Lo que la librería no trae (tarjeta de vacante, barra superior, hoja inferior, pasos) se arma con los mismos tokens `--md-sys-color-*`. La regla de no importar `@material/web` (`.claude/rules/apoyo-escolar.md`) sigue valiendo para apoyo escolar; en empleos el dueño eligió la librería (2026-11-30) y el riesgo del destello sin estilo no aplica porque toda la pantalla la pinta el JS después de registrar los elementos.
- **`src/apoyo-escolar.css`** (apoyo escolar) — **M3 de verdad**. El esquema completo lo generó el algoritmo oficial de Google (`@material/material-color-utilities`, `SchemeTonalSpot`, semilla `#004979` = azul GAINCO), que es el mismo cálculo que corre Android para Material You. Ningún color está elegido a ojo. Tipografía Roboto Flex.

El motivo de la fidelidad no es estético: quien llena el apoyo escolar es un trabajador de planta con poco manejo de tecnología y un Android en la mano, y los componentes que ya toca a diario no le exigen aprender nada nuevo.

**El rojo de marca (`#b60f21`) no es color de acción ni de estado** en la página de apoyos: es casi idéntico al rol `error` de M3 (`#ba1a1a`) y en un botón leería «peligro» donde dice «continuar». Vive sólo en la franja superior de identidad — que además es la señal de que el link no es una estafa, algo que importa cuando se piden actas de nacimiento por WhatsApp.

Para regenerar el esquema si cambia el color semilla, la librería está instalada en `rh-worker-management-frontend`:

```bash
cd ../rh-worker-management-frontend && node --input-type=module -e "
const { Hct, SchemeTonalSpot, MaterialDynamicColors: M, argbFromHex, hexFromArgb } = await import('@material/material-color-utilities');
const s = new SchemeTonalSpot(Hct.fromInt(argbFromHex('#004979')), false, 0);
console.log(hexFromArgb(M.primary.getArgb(s)));
"
```

## Variables de entorno

```bash
# .env (no commitear; ya está en .gitignore)
VITE_API_BASE=https://<backend-host>             # ej. https://api.gainco.mx
VITE_CONTACT_WHATSAPP=+52 81 XXXX XXXX            # WhatsApp de la vista de pausa / servidor caído
VITE_EMPLEOS_MOCK=                                # sólo desarrollo: 1 = servidor simulado (nunca en Railway)
```

`.env.example` está commiteado con valores de referencia. Si `VITE_CONTACT_WHATSAPP` está vacío, la card de fallback no se renderiza.

## Despliegue

**Producción es Railway** (verificado por header `server: railway-hikari` en `empleos.gainco.mx`). Auto-deploy al pushear `main`: `railway.json` construye con `npm run build` y arranca con `npm start` (= `node server.js`). `vercel.json` sigue en el repo como configuración alterna y **ya no equivale a producción**: no tiene las rutas por vacante, ni `/d/<token>`, ni esconde apoyo escolar.

### Cómo se sirve el sitio (`server.js`)

Servidor propio mínimo sobre `node:http`. Carga todo `dist/` en memoria al arrancar (~0.4 s), con brotli y gzip precalculados y `ETag` (304 con `If-None-Match`). Nada de la ruta pedida toca el disco: un `..`, `%00` o una ruta rara sólo puede dar 4xx.

| Ruta | Responde |
|---|---|
| `/` | `index.html`, `no-cache`, metadatos generales |
| `/vacante/<slug>` | `index.html` con `<title>`, `description`, `og:title`, `og:description`, `og:url` y `<link rel="canonical">` de esa vacante (todo escapado; `og:image` la general). Sin sueldo y sin datos estructurados de oferta de empleo (decisión del dueño) |
| `/vacante/<texto-viejo>-<sufijo>` | **301** al slug canónico (conserva la consulta) |
| `/vacante/<slug>` de una vacante que ya no está | **404** con el mismo `index.html` y metadatos generales; el cliente dice «Esa vacante ya no está disponible.» con la lista |
| `/d/<token>` | `index.html` con `no-store` y `Referrer-Policy: no-referrer`; el cliente mueve el token a `#d=` antes de pedir nada. Este proceso no registra el token (Railway sí ve la ruta en sus registros HTTP: el enlace preferido sigue siendo `#d=`) |
| `/apoyo-escolar` (y `/`, `.html`, mayúsculas, con `?t=`) | **Escondida:** 404 con una página mínima sin JS («Esta página no está disponible por ahora.» + «Ir a la página de empleos», `noindex`). Con `APOYO_ESCOLAR_ACTIVO=1` sirve `apoyo-escolar.html` como antes (y las variantes redirigen a `/apoyo-escolar`) |
| `/assets/*` | `public, max-age=31536000, immutable` (llevan hash) |
| otros archivos de `dist/` (`/favicon.svg`, `/og-image.png`, logos) | `no-cache` |
| `/healthz` | `ok`, `no-store`; no toca la API |
| `/index.html` | 301 a `/` |
| `/config.json`, cualquier otra ruta | 404 (la página mínima) |
| método distinto de GET/HEAD | 405 con `Allow: GET, HEAD` |

**Vacantes para los metadatos:** `GET <api>/api/public/empleos/vacantes`, en memoria 60 s. Una vista de vacante espera a la API como mucho **1.5 s**; la petición sigue en segundo plano hasta 5 s y llena la caché para la siguiente. Si la API falla, se usa la última lista buena (hasta 10 min) o se sirve el HTML con metadatos generales (el cliente resuelve la vacante él mismo), y durante 15 s no se vuelve a esperar a la API. La API nunca tumba ni frena al sitio.

**Base de la API del servidor** (la primera que exista): `EMPLEOS_API_BASE` (variable de ejecución, opcional; no existe en Railway) → **`dist/config.json`**, que escribe el build con la `VITE_API_BASE` con la que compiló el JS (así el servidor pregunta al mismo lugar que el navegador sin pedir variables nuevas) → `VITE_API_BASE` del entorno al arrancar. En el build simulado (`VITE_EMPLEOS_MOCK=1`), `config.json` lleva `mock: true` y las vacantes de `src/empleos/mock-vacantes.js`, y el servidor no pide nada. Otras variables de ejecución: `PORT`, `HOST`, `EMPLEOS_ORIGEN` (por omisión `https://empleos.gainco.mx`, para `og:url`/canonical), `EMPLEOS_DIST`, `APOYO_ESCOLAR_ACTIVO`.

**Por qué `/apoyo-escolar` ya no corre el riesgo de antes:** con `serve`, un rewrite tipo SPA (`-s`) se aplicaba antes de resolver el archivo y `/apoyo-escolar` servía el formulario de postulación; por eso el sitio no se servía en modo SPA. Con `server.js` cada ruta es explícita (la tabla de arriba): `/apoyo-escolar` sólo puede dar su propia página (o la mínima, escondida), y una ruta desconocida da 404, nunca el `index.html`.

**Slug:** `<puesto>-<planta>-<ciudad>-<6 hex del id>` (`src/empleos/slug.js`, el mismo módulo en servidor y cliente; sin dependencias del navegador). Se resuelve por el sufijo; el texto sólo es legible. Si dos vacantes publicadas comparten los 6 hex, las dos usan 8. Planta nula se omite. Cambiar la función cambia los enlaces ya compartidos: los viejos siguen funcionando mientras el sufijo resuelva (301).

**Revertir:** el arreglo de emergencia es revertir los commits de la rama `feat/empleos-rutas-vacante` (vuelven `serve` y `public/serve.json`); Railway reinstala con el `package-lock.json` revertido.

## Estructura del código

El detalle por archivo, las decisiones de cada flujo y los presupuestos de peso viven en dos reglas que se cargan solas al tocar esos archivos:

- `.claude/rules/empleos.md`: sitio de empleos (`index.html`, `server.js`, `src/main.js`, `src/empleos/**`, `test/**`). Estructura, decisiones de la revisión de UX, piso de navegador (Chrome/WebView 99, iOS 16.4) y peso medido.
- `.claude/rules/apoyo-escolar.md`: apoyo escolar (`apoyo-escolar.html`, `src/apoyo-escolar.*`). Estructura, decisiones del flujo con su motivo, piso de navegador (Chrome 84) y presupuesto de ~13 kB gzip.

Las dos páginas son para trabajadores de planta con teléfonos de gama baja y la red de una planta: el peso y la compatibilidad son requisito, y se miden con `npm run build` al tocar cada página.

## Endpoints públicos del backend que consume

Todos son **públicos** (sin JWT) y llevan rate limit por IP en el backend.

**Documentos de una candidatura de Reclutamiento** (`index.html#d=<token>`, módulo de Reclutamiento del backend; **todavía no existe en el servidor**, se construyó contra el simulado):
- `GET /api/public/reclutamiento/documentos` y `POST …` (multipart `archivo`, `clave`, `parte`), con `X-Enlace-Documentos: <token>`. 404 = enlace que ya no sirve (sin distinguir causas), 409 = RH ya lo recibió (se vuelve a pedir el `GET`), 413/415/422/429 por casilla. El servidor debe aceptar `X-Enlace-Documentos` en `Access-Control-Allow-Headers`: contesta una lista FIJA, no refleja la cabecera pedida en el preflight; una cabecera nueva exige añadirla en la CORS del servidor. `X-Enlace-Documentos` está en `develop` del servidor desde el 2026-12-02 (`src/middleware/corsMiddleware.js`) y llega a producción con la promoción del tramo 3c de Reclutamiento; antes de darlo por hecho, comprobarlo con un `OPTIONS` contra `api.gainco.mx` (la lista de producción hoy: `Content-Type, Authorization, X-Idempotency-Key, X-Token-Postulacion`)

**Sitio de empleos** (`index.html`, módulo `empleos` del backend, mig. 252):
- `GET /api/public/empleos/vacantes` — `postulaciones_abiertas`, `aviso_version`, vacantes publicadas
- `POST /api/public/empleos/postulaciones` — crea/retoma el borrador (al terminar el paso de experiencia)
- `POST /api/public/empleos/acceso` — teléfono + fecha de nacimiento → token
- `GET /api/public/empleos/mi-postulacion` · `POST …/mi-postulacion/documentos` · `POST …/mi-postulacion/enviar` — el token va sólo en la cabecera `X-Token-Postulacion` (no simple → preflight CORS), nunca en la URL; token vencido (30 días), inexistente o cabecera ausente = el mismo 404. Las rutas viejas `…/postulaciones/:token…` siguen vivas en el servidor pero el sitio ya no las usa (el simulado lanza si se piden)

**Apoyo escolar** (`apoyo-escolar.html`, módulo `apoyos` del backend, mig. 177):
- `GET /api/public/apoyos/catalogo` — plantas y ciudades
- `GET /api/public/apoyos/:clave` — ventana del programa y qué documentos pide
- `POST /api/public/apoyos/:clave/solicitudes` — alta del registro → devuelve `folio` y `token`
- `GET /api/public/apoyos/solicitudes/:token` — estado (pantalla de regreso)
- `POST /api/public/apoyos/solicitudes/:token/documentos` — sube una foto (multipart, campo `archivo`)
- `POST /api/public/apoyos/rescate` — `folio` + `numero_acceso` → token nuevo
- `POST /api/public/apoyos/solicitudes/:token/reenviar` — el trabajador avisa que ya corrigió (mig. 178). Sólo procede si la solicitud está `rechazada` y ya no queda ningún documento en ese estado; el backend aplica la misma regla que expone en `puede_reenviar`.

**No usar `/api/public/catalogo/clientes` para el apoyo escolar.** Ese endpoint prioriza «clientes con vacantes abiertas» y sólo cae al catálogo completo si esa lista viene vacía: con una sola vacante de NEMAK en Monterrey devuelve un cliente y una ciudad, y un trabajador de Ironcast o Saltillo no podría seleccionar su planta. Para eso existe `/api/public/apoyos/catalogo`.

## Convenciones del código

- **Idioma de UI**: español MX, mantener tildes y `ñ`.
- **Teléfono**: capturar 10 dígitos locales o `+52XXXXXXXXXX`. El backend normaliza prefijo WhatsApp `+521`.
- **Datos de campaña (UTM)**: `src/empleos/campana.js`. Al arrancar (`arranca()`), si la dirección trae `utm_source|medium|campaign|content` con valor, se guardan las presentes (sin control, `trim`, 150 caracteres) en `sessionStorage` bajo UNA clave, `gainco_empleos_campana` (JSON), reemplazando lo anterior; sin `utm_*` en la URL no se toca. `altaApi()` suma las guardadas al cuerpo del alta (sólo las que existan; nunca `null` ni `''`) y NO las mete en `cuerpoAlta()` (es la huella de «¿cambió algo?»). Un dato de campaña jamás rompe una postulación: todo va en `try/catch`, y si el servidor es anterior y contesta 400 sin campo se repite sin ellas (orden en `altaConReintentos`: token+campaña → token → ni token ni campaña, máximo 3 peticiones). «Compartir», `canonical` y `og:url` siguen sin consulta a propósito. Simulado: `?mock=sincampana` (servidor sin campaña) y `globalThis.__empleosMockAltas` (lo que recibió). Pruebas: `test/campana.test.js`, `test/server-consulta.test.js` (los 301 de `server.js` conservan la consulta).
- **Folio en confirmación**: la respuesta lee `body.data.folio || body.data.id`. Si el backend agrega un folio corto y legible, se muestra en el card de confirmación. Ver `PENDIENTES_BACKEND.md` (raíz del repo) para el roadmap pendiente.
- **Bottom-sheet de vacante**: detalle expandido al tocar una vacante en mobile. Acepta `descripcion_publica` (texto libre con `whitespace-pre-wrap`).
- **Sin React**: no agregar React/Vue/Svelte. Si una feature pide más complejidad, evaluar primero si se puede resolver con vanilla + Web Components antes de migrar el stack.

## Reglas

- **Sin auth** — endpoints públicos del backend. No agregar lógica que asuma usuario logueado.
- **Sin secretos en el bundle** — `VITE_*` se exponen al cliente. Nunca poner API keys privadas como `VITE_*`.
- **Lo que `.gitignore` ya excluye no se fuerza con `git add -f`:** `.env` (la referencia es `.env.example`), `.claude/settings.local.json` y las capturas `*.png` de prueba. La excepción es un PNG que sea parte del sitio (`public/og-image.png`, los íconos de puesto).

## Documentos relevantes en este repo

- `GUIA_FRONTEND_FORMULARIO_POSTULACION_PUBLICA.md` — guía completa del formulario
- `PENDIENTES_BACKEND.md` — pendientes que dependen del backend (folio, campos extra de vacante, número de fallback)
