// Servidor del sitio (empleos.gainco.mx). Reemplaza a `serve dist`: sólo `node:` y el módulo de
// slug compartido con el cliente, sin dependencias. `npm start` → 0.0.0.0:$PORT.
//
// Rutas (todo lo demás es 404; métodos distintos de GET/HEAD, 405):
//   /                     index.html (metadatos generales)
//   /vacante/<slug>       index.html con título, descripción, og:* y canonical de esa vacante;
//                         slug con texto viejo → 301 al canónico; vacante que no está → 404 con el
//                         mismo HTML y metadatos generales (el cliente dice «ya no está disponible»)
//   /d/<token>            index.html; el cliente pasa el token al fragmento (`#d=`) antes de pedir
//                         nada. El token no se registra en ningún log de este proceso.
//   /apoyo-escolar        ESCONDIDA desde 2026-11-30 (decisión del dueño): 404 con una página
//                         mínima sin JS («Esta página no está disponible por ahora.» + «Ir a la
//                         página de empleos»), también en `/apoyo-escolar/`, `.html`, mayúsculas y
//                         con `?t=`. Con `APOYO_ESCOLAR_ACTIVO=1` sirve apoyo-escolar.html como antes
//   /assets/*, /*.svg…    archivos de dist/ (caché inmutable sólo en /assets, que llevan hash)
//   /healthz              «ok», sin tocar la API
//
// Vacantes: `GET <api>/api/public/empleos/vacantes`, en memoria 60 s. Si la API falla o tarda más
// de 1.5 s, el HTML sale con metadatos generales (o con la última lista buena de hasta 10 min): la
// API nunca tumba ni frena al sitio. Todo dato de la vacante que entra al HTML va escapado.
//
// Base de la API (la primera que exista): `EMPLEOS_API_BASE` (variable de ejecución, opcional) →
// `dist/config.json` (`VITE_API_BASE` con la que se compiló el JS; la escribe el build) →
// `VITE_API_BASE` del entorno al arrancar. En el build simulado (`config.json` con `mock: true`) las
// vacantes salen de `config.json`, salvo que `EMPLEOS_API_BASE` diga otra cosa.

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { slugsDe, resuelveSlug, slugDeRuta, rutaVacante } from './src/empleos/slug.js'

const RAIZ = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.resolve(process.env.EMPLEOS_DIST || path.join(RAIZ, 'dist'))
const PORT = Number(process.env.PORT) || 3000
const HOST = process.env.HOST || '0.0.0.0'
const ORIGEN = (process.env.EMPLEOS_ORIGEN || 'https://empleos.gainco.mx').replace(/\/+$/, '')
const TTL_VACANTES = 60_000
const ESPERA_API = Number(process.env.EMPLEOS_ESPERA_API_MS) || 1500 // lo más que un HTML espera a la API
const TOPE_API = 5_000 // la petición sigue en segundo plano hasta aquí y llena la caché para la siguiente
const PAUSA_TRAS_FALLA = 15_000 // tras una falla no se vuelve a esperar a la API en cada visita
const VIGENCIA_RESPALDO = 10 * 60_000 // lista buena anterior que se usa si la API falla
const LARGO_MAX_URL = 2048
// Apoyo escolar se reactiva sólo con esta variable de ejecución (sin tocar código ni rebuild).
const APOYO_ACTIVO = process.env.APOYO_ESCOLAR_ACTIVO === '1'

const log = (...a) => console.log(new Date().toISOString(), ...a)

// ======================= Configuración del build =======================

function leeConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIST, 'config.json'), 'utf8'))
  } catch {
    return {}
  }
}
const CONFIG = leeConfig()
const API_BASE = String(process.env.EMPLEOS_API_BASE || CONFIG.apiBase || process.env.VITE_API_BASE || '').replace(/\/+$/, '')
const API_ORIGEN = /^https?:\/\//.test(API_BASE) ? 'env/config' : null
const SIMULADO = !process.env.EMPLEOS_API_BASE && CONFIG.mock === true && Array.isArray(CONFIG.vacantes)

// ======================= Archivos de dist/ =======================

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json; charset=utf-8',
}
const COMPRIMIBLE = /^(text\/|application\/(json|xml|manifest\+json)|image\/svg\+xml)/
// No se publican: los lee el servidor, no el navegador.
const PRIVADOS = new Set(['/config.json', '/serve.json'])

const etag = (buf, sufijo = '') => `"${crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 27)}${sufijo}"`

// Cuerpo listo para servir: original, brotli y gzip (sólo si comprimir ahorra), con su ETag.
function preparaCuerpo(buf, tipo, calidad) {
  const r = { tipo, crudo: buf, etag: etag(buf), br: null, gz: null }
  if (COMPRIMIBLE.test(tipo) && buf.length > 512) {
    const br = zlib.brotliCompressSync(buf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: calidad, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length },
    })
    const gz = zlib.gzipSync(buf, { level: calidad >= 9 ? 9 : 6 })
    if (br.length < buf.length) r.br = br
    if (gz.length < buf.length) r.gz = gz
  }
  return r
}

function recorre(dir, base = '') {
  const salida = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base + '/' + e.name
    if (e.isDirectory()) salida.push(...recorre(path.join(dir, e.name), rel))
    else if (e.isFile()) salida.push(rel)
  }
  return salida
}

const ARCHIVOS = new Map() // ruta pública → cuerpo (todo dist/ en memoria: ~1 MB)
function cargaDist() {
  const t0 = Date.now()
  for (const rel of recorre(DIST)) {
    if (PRIVADOS.has(rel)) continue
    const tipo = TIPOS[path.extname(rel).toLowerCase()] || 'application/octet-stream'
    ARCHIVOS.set(rel, preparaCuerpo(fs.readFileSync(path.join(DIST, rel)), tipo, 11))
  }
  log(`dist/ en memoria: ${ARCHIVOS.size} archivos en ${Date.now() - t0} ms`)
}
cargaDist()

const INDEX = ARCHIVOS.get('/index.html')
const APOYO = ARCHIVOS.get('/apoyo-escolar.html')
if (!INDEX) {
  console.error(`No existe ${path.join(DIST, 'index.html')}: corre «npm run build» antes de «npm start».`)
  process.exit(1)
}
const PLANTILLA = INDEX.crudo.toString('utf8')

// Página mínima para lo que está escondido (apoyo escolar): identidad del sitio, sin JS, noindex.
// Usa la Roboto Flex y la Outfit que ya publica el build (si el build las trae).
function paginaNoDisponible() {
  const fuente = (re) => [...ARCHIVOS.keys()].find((k) => re.test(k))
  const roboto = fuente(/^\/assets\/roboto-flex-latin-wght-normal-[^/]+\.woff2$/)
  const outfit = fuente(/^\/assets\/outfit-latin-700-normal-[^/]+\.woff2$/)
  const caras = [
    roboto && `@font-face{font-family:'Roboto Flex';font-style:normal;font-weight:100 1000;font-display:swap;src:url(${roboto}) format('woff2')}`,
    outfit && `@font-face{font-family:'Outfit';font-style:normal;font-weight:700;font-display:swap;src:url(${outfit}) format('woff2')}`,
  ].filter(Boolean).join('\n    ')
  const html = `<!DOCTYPE html>
<html lang="es-MX">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="robots" content="noindex" />
  <meta name="theme-color" content="#ffffff" />
  <title>Empleos GAINCO</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <style>
    ${caras}
    body { margin: 0; background: #eceef4; font-family: 'Roboto Flex', Roboto, system-ui, sans-serif; color: #191c20; }
    main { max-width: 480px; min-height: 100vh; margin: 0 auto; background: #f8f9ff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 24px; text-align: center; padding: 24px 16px; box-sizing: border-box; }
    img { width: 180px; height: auto; }
    h1 { margin: 0; font: 700 24px/1.25 Outfit, 'Roboto Flex', Roboto, system-ui, sans-serif; }
    a { display: flex; align-items: center; justify-content: center; box-sizing: border-box; width: 100%; min-height: 56px; padding: 14px 24px; border-radius: 28px; background: #33618d; color: #ffffff; font: 600 18px/1.4 'Roboto Flex', Roboto, system-ui, sans-serif; text-decoration: none; }
    a:focus-visible { outline: 3px solid #191c20; outline-offset: 3px; }
  </style>
</head>
<body>
  <main>
    <img src="/logo-gainco-color.svg" alt="GAINCO" width="180" height="39" />
    <h1>Esta página no está disponible por ahora.</h1>
    <a href="/">Ir a la página de empleos</a>
  </main>
</body>
</html>
`
  return preparaCuerpo(Buffer.from(html), TIPOS['.html'], 11)
}
const NO_DISPONIBLE = paginaNoDisponible()

// ======================= Metadatos por vacante =======================

const escapa = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const DESCRIPCION_VACANTE = 'Trabajo en planta con pago cada semana. Postúlate desde tu teléfono.'
const tituloVacante = (v) => `${[v.titulo || v.puesto, v.planta, v.ciudad].filter((x) => String(x ?? '').trim()).join(' · ')} | Empleos GAINCO`

// Reemplaza el `content` de una etiqueta <meta> concreta; si la plantilla cambió y no la encuentra,
// el HTML sale sin ese cambio (nunca roto).
function poneMeta(html, atributo, nombre, valor) {
  const re = new RegExp(`(<meta\\s+${atributo}="${nombre.replace(/[:.]/g, '\\$&')}"\\s+content=")[^"]*(")`)
  return html.replace(re, (_, a, b) => a + escapa(valor) + b)
}

function htmlVacante(v, slug) {
  const titulo = tituloVacante(v)
  const url = ORIGEN + rutaVacante(slug)
  let h = PLANTILLA.replace(/<title>[^<]*<\/title>/, () => `<title>${escapa(titulo)}</title>`)
  h = poneMeta(h, 'name', 'description', DESCRIPCION_VACANTE)
  h = poneMeta(h, 'property', 'og:title', titulo)
  h = poneMeta(h, 'property', 'og:description', DESCRIPCION_VACANTE)
  h = poneMeta(h, 'property', 'og:url', url)
  h = h.replace('</head>', () => `  <link rel="canonical" href="${escapa(url)}" />\n</head>`)
  return h
}

// ======================= Vacantes (caché de 60 s) =======================

const cache = { lista: null, slugs: null, en: 0, buenaEn: 0, fallaEn: 0, vuelo: null, html: new Map() }

function guardaLista(vacantes) {
  cache.lista = vacantes
  cache.slugs = slugsDe(vacantes)
  cache.en = cache.buenaEn = Date.now()
  cache.html.clear()
}

if (SIMULADO) guardaLista(CONFIG.vacantes)

async function pideVacantes() {
  const ctrl = new AbortController()
  const reloj = setTimeout(() => ctrl.abort(), TOPE_API)
  try {
    const r = await fetch(API_BASE + '/api/public/empleos/vacantes', { headers: { Accept: 'application/json' }, signal: ctrl.signal })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const cuerpo = await r.json()
    const vacantes = cuerpo && cuerpo.data && Array.isArray(cuerpo.data.vacantes) ? cuerpo.data.vacantes : null
    if (!vacantes) throw new Error('respuesta sin data.vacantes')
    guardaLista(vacantes)
    cache.fallaEn = 0
  } catch (e) {
    cache.fallaEn = Date.now()
    log(`vacantes: la API no respondió (${e.name === 'AbortError' ? 'más de 5 s' : e.message}); metadatos generales`)
  } finally {
    clearTimeout(reloj)
    cache.vuelo = null
  }
}

// La lista vigente, o null (sin API o sin respuesta a tiempo). Nunca lanza.
async function vacantes() {
  if (SIMULADO) return cache.lista
  const ahora = Date.now()
  const fresca = cache.lista && ahora - cache.en < TTL_VACANTES
  if (fresca) return cache.lista
  const respaldo = cache.lista && ahora - cache.buenaEn < VIGENCIA_RESPALDO ? cache.lista : null
  if (!API_ORIGEN) return respaldo
  if (cache.fallaEn && ahora - cache.fallaEn < PAUSA_TRAS_FALLA) return respaldo
  if (!cache.vuelo) cache.vuelo = pideVacantes()
  let reloj
  const tarde = new Promise((r) => (reloj = setTimeout(r, ESPERA_API)))
  await Promise.race([cache.vuelo, tarde])
  clearTimeout(reloj)
  return cache.lista && Date.now() - cache.buenaEn < VIGENCIA_RESPALDO ? cache.lista : null
}

// ======================= Respuestas =======================

const CABECERAS_BASE = { 'X-Content-Type-Options': 'nosniff' }

function aceptaCodificacion(req) {
  const ae = String(req.headers['accept-encoding'] || '')
  const quiere = (c) => new RegExp(`(^|,)\\s*${c}\\s*(;\\s*q=(?!0(\\.0*)?\\s*(,|$))[\\d.]+)?\\s*(,|$)`, 'i').test(ae)
  if (quiere('br')) return 'br'
  if (quiere('gzip')) return 'gzip'
  return null
}

function envia(req, res, estado, cuerpo, cabeceras = {}) {
  const cod = aceptaCodificacion(req)
  let datos = cuerpo.crudo
  let et = cuerpo.etag
  const h = { ...CABECERAS_BASE, 'Content-Type': cuerpo.tipo, ...cabeceras }
  if (cuerpo.br || cuerpo.gz) h.Vary = 'Accept-Encoding'
  if (cod === 'br' && cuerpo.br) {
    datos = cuerpo.br
    et = et.slice(0, -1) + '-br"'
    h['Content-Encoding'] = 'br'
  } else if (cod && cuerpo.gz) {
    datos = cuerpo.gz
    et = et.slice(0, -1) + '-gz"'
    h['Content-Encoding'] = 'gzip'
  }
  h.ETag = et
  if (estado === 200) {
    const inm = String(req.headers['if-none-match'] || '')
    if (inm && inm.split(',').some((x) => x.trim().replace(/^W\//, '') === et)) {
      delete h['Content-Type']
      delete h['Content-Encoding']
      res.writeHead(304, h)
      res.end()
      return
    }
  }
  h['Content-Length'] = datos.length
  res.writeHead(estado, h)
  res.end(req.method === 'HEAD' ? undefined : datos)
}

const texto = (s) => ({ tipo: 'text/plain; charset=utf-8', crudo: Buffer.from(s), etag: etag(Buffer.from(s)), br: null, gz: null })
const NO_ENCONTRADO = texto('No encontrado\n')

function simple(req, res, estado, s, cabeceras = {}) {
  const b = Buffer.from(s)
  res.writeHead(estado, { ...CABECERAS_BASE, 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store', ...cabeceras })
  res.end(req.method === 'HEAD' ? undefined : b)
}

function redirige(res, destino) {
  res.writeHead(301, { ...CABECERAS_BASE, Location: destino, 'Cache-Control': 'no-cache', 'Content-Length': 0 })
  res.end()
}

const HTML = { 'Cache-Control': 'no-cache' }

async function sirveVacante(req, res, slug, consulta) {
  const lista = await vacantes()
  if (!lista) return envia(req, res, 200, INDEX, HTML) // sin API: el cliente resuelve
  const r = resuelveSlug(lista, slug)
  if (!r) return envia(req, res, 404, INDEX, HTML)
  if (r.canonico !== slug) return redirige(res, rutaVacante(r.canonico) + consulta)
  let cuerpo = cache.html.get(r.canonico)
  if (!cuerpo) {
    cuerpo = preparaCuerpo(Buffer.from(htmlVacante(r.vacante, r.canonico)), INDEX.tipo, 5)
    cache.html.set(r.canonico, cuerpo)
  }
  return envia(req, res, 200, cuerpo, HTML)
}

async function atiende(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return simple(req, res, 405, 'Método no permitido\n', { Allow: 'GET, HEAD' })
  }
  const url = String(req.url || '/')
  if (url.length > LARGO_MAX_URL) return simple(req, res, 414, 'Dirección demasiado larga\n')
  const q = url.indexOf('?')
  const crudo = q < 0 ? url : url.slice(0, q)
  const consulta = q < 0 ? '' : url.slice(q)
  let ruta
  try {
    ruta = decodeURIComponent(crudo)
  } catch {
    return simple(req, res, 400, 'Dirección mal formada\n')
  }
  // Nada de la ruta toca el disco (todo sale del mapa en memoria), pero lo raro se corta aquí.
  if (!ruta.startsWith('/') || /[\0\\]/.test(ruta) || /(^|\/)\.\.?(\/|$)/.test(ruta)) {
    return envia(req, res, 404, NO_ENCONTRADO, { 'Cache-Control': 'no-store' })
  }

  if (ruta === '/healthz') return simple(req, res, 200, 'ok\n')
  if (ruta === '/') return envia(req, res, 200, INDEX, HTML)
  if (ruta === '/index.html') return redirige(res, '/' + consulta)

  // Apoyo escolar: escondido salvo `APOYO_ESCOLAR_ACTIVO=1`. Cualquier variante (mayúsculas,
  // `/` final, `.html`, con `?t=`) da la página mínima; su HTML no se alcanza por ningún camino.
  if (/^\/apoyo-escolar(\.html|\/)?$/i.test(ruta)) {
    if (!APOYO_ACTIVO || !APOYO) return envia(req, res, 404, NO_DISPONIBLE, { 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex' })
    if (ruta === '/apoyo-escolar') return envia(req, res, 200, APOYO, HTML)
    return redirige(res, '/apoyo-escolar' + consulta)
  }

  const slug = slugDeRuta(ruta)
  if (slug !== null) {
    if (ruta.endsWith('/')) return redirige(res, rutaVacante(slug) + consulta)
    return sirveVacante(req, res, slug, consulta)
  }

  // `/d/<token>`: la página de siempre; el cliente mueve el token al fragmento. Sin caché ni
  // Referer, y el token no aparece en ningún log de este proceso.
  if (/^\/d\/[^/]{1,200}$/.test(ruta)) {
    return envia(req, res, 200, INDEX, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
  }

  const archivo = ruta.endsWith('.html') ? null : ARCHIVOS.get(ruta)
  if (archivo) {
    const cc = ruta.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    return envia(req, res, 200, archivo, { 'Cache-Control': cc })
  }
  // Cualquier otra ruta: 404 con la misma página mínima (logo y «Ir a la página de empleos»).
  return envia(req, res, 404, NO_DISPONIBLE, { 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex' })
}

// Para el registro: la ruta sin el token de `/d/…` ni la consulta (puede llevar `?t=` de apoyos).
const rutaSegura = (u) => String(u || '').split('?')[0].replace(/^\/d\/.*/, '/d/[oculto]').slice(0, 200)

const servidor = http.createServer((req, res) => {
  atiende(req, res).catch((e) => {
    log(`error en ${req.method} ${rutaSegura(req.url)}: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`)
    if (!res.headersSent) simple(req, res, 500, 'Error del servidor\n')
    else res.destroy()
  })
})
servidor.keepAliveTimeout = 65_000 // por encima del proxy de Railway
servidor.headersTimeout = 66_000
servidor.requestTimeout = 30_000
servidor.on('clientError', (err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  else socket.destroy()
})

process.on('uncaughtException', (e) => log('excepción no atrapada (el servidor sigue):', e && e.stack ? e.stack : e))
process.on('unhandledRejection', (e) => log('promesa rechazada no atrapada (el servidor sigue):', e && e.stack ? e.stack : e))
for (const senal of ['SIGTERM', 'SIGINT']) {
  process.on(senal, () => {
    log(`${senal}: cerrando`)
    servidor.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 5000).unref()
  })
}

servidor.listen(PORT, HOST, () => {
  const fuente = SIMULADO ? 'simulado (dist/config.json)' : API_ORIGEN ? API_BASE : 'ninguna (sólo metadatos generales)'
  log(`empleos: http://${HOST}:${PORT} · vacantes de ${fuente} · apoyo escolar ${APOYO_ACTIVO ? 'ACTIVO' : 'escondido'}`)
  // Precalienta la caché para que la primera vista de una vacante no espere a la API.
  if (!SIMULADO && API_ORIGEN) vacantes().catch(() => {})
})
