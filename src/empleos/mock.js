// Servidor simulado para desarrollo (VITE_EMPLEOS_MOCK=1). Implementa la forma EXACTA del
// contrato (CONTRATO.md §Rutas públicas) y sus reglas, sin ser más permisivo: rechaza claves
// desconocidas en el cuerpo, valida enums y aplica los mismos errores. Guarda en localStorage
// para poder probar «cierro y vuelvo».
//
// Alineado con el servidor real (AVANCE-servidor.md §Desviaciones): el token ROTA en cada
// acceso y en cada retoma; la pausa sólo apaga el alta; `partes_requeridas` baja a 1 con un
// PDF en la parte 1; errores de subida 400 (FILE_UPLOAD_ERROR, BUSINESS_RULE_VIOLATION).
//
// Alta con `token` (ARREGLOS-CONTRATO.md §1): con el token vivo de un borrador NO enviado se
// reescribe ESA postulación, teléfono y fecha incluidos (409 si el teléfono nuevo es de otra
// postulación viva). Token desconocido, enviado o descartado: se ignora y sigue por teléfono.
//
// Los errores de validación salen con la forma del servidor real (`details.issues[].path`)
// y pasan por el mismo `interpreta` que las respuestas de verdad.
//
// Escenarios por query string (sólo aquí): ?mock=cerrado (postulaciones_abiertas=false),
// ?mock=caido (el servidor no responde), ?mock=limite (429 en los POST),
// ?mock=fallasubida (la primera subida de cada parte se cae por red),
// ?mock=viejo (servidor de antes del arreglo: `token` en el alta da 400 por clave desconocida),
// ?mock=error500 (el alta contesta 503 sin código de pausa).
//
// Documentos de una candidatura de Reclutamiento (CONTRATO-VISTA-CANDIDATURA-E3.md): el token
// llega en la cabecera `X-Enlace-Documentos`. Escenarios por token (64 caracteres repetidos):
//   a… mezcla de estados, lista de planta Nemak (con constancia fiscal, sin NSS)
//   b… todo recibido          c… enlace que ya no sirve (404)
//   d… 409: RH confirma la CURP justo cuando el candidato la vuelve a subir
//   6… 409 que completa: sólo falta el comprobante y RH lo confirma al subirlo
//   e… una casilla para repetir y lo demás en revisión
//   f… otra planta: lista distinta (acta, CURP y fotografía), todo por subir
//   0… tope de archivos (422)  ·  cualquier otro token: 404

import { ErrorApi, interpreta } from './api.js'
import { VACANTES } from './mock-vacantes.js'

const AVISO_VERSION = '2026-11-30'
const CIUDADES = ['Monterrey', 'Saltillo', 'Monclova']
const TIEMPOS = ['menos_1', '1_3', '3_mas']
const ANIOS = ['sin_experiencia', 'menos_1', '1_3', '3_mas']
const MAX_BYTES = 10 * 1024 * 1024
const TOPE_SUBIDAS = 40

const CATALOGO = [
  { clave: 'SOLICITUD_ELABORADA', etiqueta: 'Solicitud de empleo llena', obligatorio: true, partes: 2 },
  { clave: 'INE', etiqueta: 'INE', obligatorio: false, partes: 2 },
  { clave: 'CURP', etiqueta: 'CURP', obligatorio: false, partes: 1 },
  { clave: 'CONSTANCIA_SITUACION_FISCAL', etiqueta: 'Constancia de situación fiscal', obligatorio: false, partes: 1 },
  { clave: 'COMPROBANTE_DOMICILIO', etiqueta: 'Comprobante de domicilio', obligatorio: false, partes: 1 },
  { clave: 'NSS', etiqueta: 'Número de Seguro Social', obligatorio: false, partes: 1 },
  { clave: 'ACTA_NACIMIENTO', etiqueta: 'Acta de nacimiento', obligatorio: false, partes: 1 },
]

const CLAVE_DB = 'gainco_empleos_mock_db'
const escenario = () => new URLSearchParams(location.search).get('mock') || ''
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

function leeDb() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_DB)) || { postulaciones: [] }
  } catch {
    return { postulaciones: [] }
  }
}
function guardaDb(db) {
  try {
    localStorage.setItem(CLAVE_DB, JSON.stringify(db))
  } catch {
    /* sin almacenamiento */
  }
}

const falla = (status, code, message, field) => {
  throw new ErrorApi(status, code, message, field)
}
// 400 como lo arma `errorHandler` del servidor para un ZodError (o un ValidationError con `field`).
const invalido = (message, path = '', issueCode = 'custom') =>
  interpreta(400, {
    ok: false,
    error: {
      code: 'VALIDATION_ERROR',
      message: path ? `${path}: ${message}` : message,
      details: { issues: [{ path, field: path ? path.split('.').pop() : null, message, code: issueCode }], total: 1 },
    },
  })

function hoyMexico() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  return p.split('-').map(Number)
}
function edad(iso) {
  const [a, m, d] = iso.split('-').map(Number)
  const [ha, hm, hd] = hoyMexico()
  let e = ha - a
  if (hm < m || (hm === m && hd < d)) e--
  return e
}
function fechaOk(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false
  const [a, m, d] = iso.split('-').map(Number)
  const f = new Date(Date.UTC(a, m - 1, d))
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d
}

function vista(p) {
  const documentos = CATALOGO.map((c) => {
    const partes = []
    for (let n = 1; n <= c.partes; n++) {
      const a = p.archivos[`${c.clave}:${n}`]
      partes.push({ parte: n, subido: !!a, es_pdf: !!(a && a.pdf) })
    }
    // Sólo un PDF en la parte 1 completa un documento de dos partes (servidor R-H7).
    const completo = partes.every((x) => x.subido) || (c.partes === 2 && partes[0].subido && partes[0].es_pdf)
    const requeridas = c.partes === 2 && partes[0].subido && partes[0].es_pdf ? 1 : c.partes
    return { clave: c.clave, etiqueta: c.etiqueta, obligatorio: c.obligatorio, partes_requeridas: requeridas, completo, partes }
  })
  return {
    nombre_pila: p.nombre.trim().split(/\s+/)[0],
    puesto: p.puesto,
    enviada: !!p.enviada_at,
    solicitud_completa: documentos.find((d) => d.clave === 'SOLICITUD_ELABORADA').completo,
    documentos,
  }
}

const PERMITIDAS = ['vacante_id', 'puesto_interes_otro', 'ciudad_interes', 'nombre', 'telefono', 'fecha_nacimiento',
  'primer_empleo', 'experiencia_laboral', 'experiencia_anios', 'experiencia_detalle', 'acepta_aviso', 'aviso_version', 'website', 'token',
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content']
const CAMPANA = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']

// Mismos mínimos y máximos que `empleos.schema.js` (texto recortado y con espacios colapsados).
const largo = (s) => String(s).trim().replace(/\s+/g, ' ').length
const textoOk = (s, min, max) => typeof s === 'string' && largo(s) >= min && largo(s) <= max

function validaAlta(b) {
  if (!b || typeof b !== 'object') invalido('Cuerpo inválido')
  // `viejo` = anterior al alta con token (y, por tanto, a la campaña); `sincampana` = sólo anterior a la campaña.
  const esc = escenario()
  const permitidas = esc === 'viejo' ? PERMITIDAS.filter((k) => k !== 'token' && !CAMPANA.includes(k))
    : esc === 'sincampana' ? PERMITIDAS.filter((k) => !CAMPANA.includes(k)) : PERMITIDAS
  const sobra = Object.keys(b).filter((k) => !permitidas.includes(k))
  if (sobra.length) invalido(`Unrecognized key: "${sobra[0]}"`, '', 'unrecognized_keys')
  if (b.token !== undefined && typeof b.token !== 'string') invalido('Token inválido', 'token')
  if (b.vacante_id !== undefined) {
    if (!VACANTES.some((v) => v.id === b.vacante_id)) falla(400, 'VALIDATION_ERROR', 'Esa vacante ya no está disponible', 'vacante_id')
  } else {
    if (!textoOk(b.puesto_interes_otro, 2, 120)) invalido('Puesto: escribe al menos 2 caracteres', 'puesto_interes_otro')
    if (!CIUDADES.includes(b.ciudad_interes)) invalido('Elige Monterrey, Saltillo o Monclova', 'ciudad_interes')
  }
  if (!textoOk(b.nombre, 3, 200)) invalido('Nombre: escribe al menos 3 caracteres', 'nombre')
  // libphonenumber: un celular de México no empieza con 0 ni con 1.
  if (typeof b.telefono !== 'string' || !/^[2-9]\d{9}$/.test(b.telefono)) invalido('Número de teléfono móvil mexicano inválido', 'telefono')
  if (!fechaOk(b.fecha_nacimiento)) invalido('La fecha de nacimiento no es válida', 'fecha_nacimiento')
  if (typeof b.primer_empleo !== 'boolean') invalido('primer_empleo requerido', 'primer_empleo')
  if (!Array.isArray(b.experiencia_laboral)) invalido('experiencia_laboral requerido', 'experiencia_laboral')
  if (b.experiencia_laboral.length > 10) invalido('Máximo 10 empresas', 'experiencia_laboral')
  b.experiencia_laboral.forEach((x, i) => {
    if (!x || !textoOk(x.empresa, 2, 120)) invalido('Empresa: escribe al menos 2 caracteres', `experiencia_laboral.${i}.empresa`)
    if (!TIEMPOS.includes(x.tiempo) || Object.keys(x).length !== 2) invalido('experiencia_laboral inválida', `experiencia_laboral.${i}`)
  })
  if (!b.primer_empleo && b.experiencia_laboral.length < 1) invalido('Escribe al menos una empresa', 'experiencia_laboral')
  if (!ANIOS.includes(b.experiencia_anios)) invalido('experiencia_anios inválido', 'experiencia_anios')
  if (!textoOk(b.experiencia_detalle, 3, 2000)) invalido('Qué sabes hacer: entre 3 y 2000 caracteres', 'experiencia_detalle')
  if (b.acepta_aviso !== true) invalido('Debes aceptar el aviso de privacidad', 'acepta_aviso')
  if (typeof b.aviso_version !== 'string' || !b.aviso_version) invalido('Falta la versión del aviso', 'aviso_version')
  if (edad(b.fecha_nacimiento) < 18) falla(422, 'EDAD_MINIMA', 'Debes tener al menos 18 años')
}

async function tipoPorContenido(blob) {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp'
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf'
  return null
}

// ---------- Candidatura de Reclutamiento ----------
const CLAVE_CAND = 'gainco_empleos_mock_candidaturas'
const RUTA_CAND = '/api/public/reclutamiento/documentos'
const docCand = (clave, etiqueta, partes, estados) => ({ clave, etiqueta, partes, estados })
const NEMAK = (e) => [
  docCand('acta_nacimiento', 'Acta de nacimiento', 1, [e[0]]),
  docCand('curp', 'CURP', 1, [e[1]]),
  docCand('comprobante_domicilio', 'Comprobante de domicilio', 1, [e[2]]),
  docCand('ine', 'INE', 2, [e[3], e[4]]),
  docCand('constancia_fiscal', 'Constancia de situación fiscal', 1, [e[5]]),
]
const ESCENARIOS_CAND = {
  a: { nombre: 'María', caduca_el: '2026-12-14', docs: NEMAK(['recibido', 'en_revision', 'falta', 'repetir', 'en_revision', 'falta']) },
  b: { nombre: 'José', caduca_el: '2026-12-14', docs: NEMAK(['recibido', 'recibido', 'recibido', 'recibido', 'recibido', 'recibido']) },
  d: { nombre: 'Luis', caduca_el: '2026-12-14', docs: NEMAK(['recibido', 'en_revision', 'falta', 'falta', 'falta', 'falta']), confirmaAlSubir: 'curp' },
  6: { nombre: 'Gloria', caduca_el: '2026-12-14', docs: NEMAK(['en_revision', 'en_revision', 'falta', 'en_revision', 'en_revision', 'en_revision']), confirmaAlSubir: 'comprobante_domicilio' },
  e: { nombre: 'Ana', caduca_el: '2026-12-14', docs: NEMAK(['en_revision', 'en_revision', 'repetir', 'en_revision', 'en_revision', 'en_revision']) },
  f: { nombre: 'Pedro', caduca_el: '2026-12-10', docs: [docCand('acta_nacimiento', 'Acta de nacimiento', 1, ['falta']), docCand('curp', 'CURP', 1, ['falta']), docCand('fotografia', 'Fotografía', 1, ['falta'])] },
  0: { nombre: 'Rosa', caduca_el: '2026-12-14', docs: NEMAK(['falta', 'falta', 'falta', 'falta', 'falta', 'falta']), tope: true },
  // Contrato v0.3: `ayuda` por documento, `motivo` por parte en «repetir» y 400 VALIDATION_ERROR.
  1: { nombre: 'Elena', caduca_el: '2026-12-14', docs: NEMAK(['falta', 'falta', 'falta', 'falta', 'falta', 'falta']), ayudas: { curp: 'Descárgala en gob.mx/curp.', comprobante_domicilio: 'Que sea de los últimos 3 meses <b>y</b> a tu nombre.', ine: 'Sin micas ni fundas.' } },
  2: { nombre: 'Marta', caduca_el: '2026-12-14', docs: NEMAK(['en_revision', 'en_revision', 'en_revision', 'en_revision', 'en_revision', 'en_revision']), motivos: { acta_nacimiento: ['no_se_lee'] }, repetirDe: ['acta_nacimiento'] },
  3: { nombre: 'Raúl', caduca_el: '2026-12-14', docs: NEMAK(['en_revision', 'en_revision', 'en_revision', 'en_revision', 'en_revision', 'en_revision']), motivos: { curp: ['otra_cosa'] }, repetirDe: ['curp'] },
  4: { nombre: 'Sara', caduca_el: '2026-12-14', docs: NEMAK(['en_revision', 'en_revision', 'en_revision', 'en_revision', 'en_revision', 'en_revision']), motivos: { curp: ['inventado_por_el_servidor'], acta_nacimiento: ['no_se_lee'] }, repetirDe: ['curp'] },
  5: { nombre: 'Iván', caduca_el: '2026-12-14', docs: NEMAK(['falta', 'falta', 'falta', 'falta', 'falta', 'falta']), validacion: true },
}
const PEOR = ['repetir', 'falta', 'en_revision', 'recibido']

function candidaturas() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_CAND)) || {}
  } catch {
    return {}
  }
}

function leeCandidatura(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || !/^(.)\1{63}$/.test(token)) return null
  const todas = candidaturas()
  if (todas[token]) return todas[token]
  const e = ESCENARIOS_CAND[token[0]]
  if (!e) return null
  const c = {
    nombre: e.nombre, caduca_el: e.caduca_el, confirmaAlSubir: e.confirmaAlSubir || null, tope: !!e.tope, validacion: !!e.validacion,
    docs: e.docs.map((d) => ({
      clave: d.clave, etiqueta: d.etiqueta,
      ...(e.ayudas && e.ayudas[d.clave] !== undefined ? { ayuda: e.ayudas[d.clave] } : {}),
      partes: d.estados.map((st, i) => {
        const repite = (e.repetirDe || []).includes(d.clave)
        const mot = e.motivos && e.motivos[d.clave] && e.motivos[d.clave][i]
        return { parte: i + 1, estado: repite && i === 0 ? 'repetir' : st, es_pdf: false, ...(mot ? { motivo: mot } : {}) }
      }),
    })),
  }
  todas[token] = c
  localStorage.setItem(CLAVE_CAND, JSON.stringify(todas))
  return c
}

function guardaCandidatura(token, c) {
  const todas = candidaturas()
  todas[token] = c
  localStorage.setItem(CLAVE_CAND, JSON.stringify(todas))
}

function vistaCandidatura(c) {
  const documentos = c.docs.map((d) => {
    const requeridas = d.partes.length === 2 && d.partes[0].es_pdf && d.partes[0].estado !== 'falta' ? 1 : d.partes.length
    const partes = d.partes.map((p) => ({ parte: p.parte, subido: p.estado === 'en_revision' || p.estado === 'recibido', es_pdf: p.es_pdf, estado: p.estado, ...(p.motivo !== undefined ? { motivo: p.motivo } : {}) }))
    const cuentan = partes.slice(0, requeridas)
    const estado = cuentan.map((p) => p.estado).sort((x, y) => PEOR.indexOf(x) - PEOR.indexOf(y))[0]
    return { clave: d.clave, etiqueta: d.etiqueta, ...(d.ayuda !== undefined ? { ayuda: d.ayuda } : {}), obligatorio: true, partes_requeridas: requeridas, completo: cuentan.every((p) => p.estado === 'recibido'), estado, partes }
  })
  return { nombre: c.nombre, caduca_el: c.caduca_el, completo: documentos.every((d) => d.completo), documentos }
}

// Como el servidor real: cabecera ausente, mal formada (no son 64 hex) o de otro token = el mismo 404.
function tokenDeCabecera(db, cabeceras) {
  const t = cabeceras && cabeceras['X-Token-Postulacion']
  return typeof t === 'string' && /^[0-9a-f]{64}$/i.test(t) ? db.postulaciones.find((x) => x.token === t) : null
}

const enlaceNoValido = () => falla(404, 'ENLACE_NO_VALIDO', 'El enlace no es válido')

const nuevoToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, '0')).join('')

export function crearMock() {
  const fallasHechas = new Set()

  async function pedir(metodo, ruta, json, cabeceras) {
    await espera(450)
    const esc = escenario()
    if (esc === 'caido') falla(0, 'SIN_CONEXION')
    if (esc === 'limite' && metodo === 'POST') falla(429, 'RATE_LIMITED', 'Demasiadas solicitudes')
    if (metodo === 'GET' && ruta === RUTA_CAND) {
      const c = leeCandidatura(cabeceras && cabeceras['X-Enlace-Documentos'])
      if (!c) enlaceNoValido()
      return vistaCandidatura(c)
    }
    const abiertas = esc !== 'cerrado'
    const db = leeDb()
    let m

    if (metodo === 'GET' && ruta === '/api/public/empleos/vacantes') {
      return { postulaciones_abiertas: abiertas, aviso_version: AVISO_VERSION, vacantes: VACANTES }
    }

    if (metodo === 'POST' && ruta === '/api/public/empleos/postulaciones') {
      if (esc === 'error500') falla(503, null, 'Service Unavailable')
      if (!abiertas) falla(503, 'POSTULACIONES_PAUSADAS', 'Postulaciones en pausa')
      if (json && json.website) return { token: nuevoToken(), postulacion: vista({ nombre: json.nombre || 'x', puesto: '', archivos: {} }) }
      validaAlta(json)
      // Sólo para pruebas: deja ver lo que recibió el «servidor» (nunca existe en producción).
      ;(globalThis.__empleosMockAltas ||= []).push(JSON.parse(JSON.stringify(json)))
      const datos = {
        nombre: json.nombre.trim(), fecha_nacimiento: json.fecha_nacimiento,
        puesto: json.vacante_id ? VACANTES.find((v) => v.id === json.vacante_id).titulo : json.puesto_interes_otro.trim(),
        cuerpo: json,
      }
      // S-B1: el token del propio borrador es la credencial para reescribir teléfono y fecha.
      const propia = json.token ? db.postulaciones.find((p) => p.token === json.token && !p.enviada_at) : null
      if (propia) {
        if (db.postulaciones.some((p) => p !== propia && p.telefono === json.telefono))
          falla(409, 'POSTULACION_YA_EXISTE', 'Ya existe una postulación con este teléfono')
        Object.assign(propia, datos, { telefono: json.telefono })
        propia.token = nuevoToken()
        guardaDb(db)
        return { token: propia.token, postulacion: vista(propia) }
      }
      const existente = db.postulaciones.find((p) => p.telefono === json.telefono)
      if (existente) {
        if (existente.fecha_nacimiento !== json.fecha_nacimiento)
          falla(409, 'POSTULACION_YA_EXISTE', 'Ya existe una postulación con este teléfono')
        if (!existente.enviada_at) Object.assign(existente, datos)
        existente.token = nuevoToken() // rota: el anterior deja de servir
        guardaDb(db)
        return { token: existente.token, postulacion: vista(existente) } // 200 en el real
      }
      const p = { token: nuevoToken(), telefono: json.telefono, enviada_at: null, archivos: {}, ...datos }
      db.postulaciones.push(p)
      guardaDb(db)
      return { token: p.token, postulacion: vista(p) }
    }

    if (metodo === 'POST' && ruta === '/api/public/empleos/acceso') {
      const p = json && db.postulaciones.find((x) => x.telefono === json.telefono && x.fecha_nacimiento === json.fecha_nacimiento)
      if (!p) falla(404, 'POSTULACION_NO_ENCONTRADA', 'No encontramos la postulación')
      p.token = nuevoToken() // rota: el anterior deja de servir
      guardaDb(db)
      return { token: p.token }
    }

    // Rutas viejas con el token en la URL: el servidor las conserva, pero el sitio ya no debe usarlas.
    if (/^\/api\/public\/empleos\/postulaciones\/[^/]+/.test(ruta)) throw new Error(`Ruta con token en la URL: ${ruta}`)
    if ((m = ruta.match(/^\/api\/public\/empleos\/mi-postulacion(\/enviar)?$/))) {
      const p = tokenDeCabecera(db, cabeceras)
      if (!p) falla(404, 'POSTULACION_NO_ENCONTRADA', 'No encontramos la postulación')
      if (metodo === 'GET' && !m[1]) return vista(p)
      if (metodo === 'POST' && m[1]) {
        if (!vista(p).solicitud_completa) falla(422, 'SOLICITUD_INCOMPLETA', 'Falta la solicitud de empleo')
        if (!p.enviada_at) p.enviada_at = new Date().toISOString()
        guardaDb(db)
        return vista(p)
      }
    }
    falla(404, 'NOT_FOUND', 'Ruta no encontrada')
  }

  async function subirCandidatura(fd, alAvanzar, cabeceras) {
    const token = cabeceras && cabeceras['X-Enlace-Documentos']
    for (let i = 1; i <= 8; i++) {
      await espera(160)
      if (alAvanzar) alAvanzar(i / 8)
      if (escenario() === 'fallasubida' && i === 4) {
        const k = `C:${fd.get('clave')}:${fd.get('parte')}`
        if (!fallasHechas.has(k)) {
          fallasHechas.add(k)
          falla(0, 'SIN_CONEXION')
        }
      }
    }
    if (escenario() === 'limite') {
      const e = new ErrorApi(429, 'RATE_LIMITED', 'Demasiadas solicitudes')
      e.reintentarEn = 60
      throw e
    }
    const c = leeCandidatura(token)
    if (!c) enlaceNoValido()
    const d = c.docs.find((x) => x.clave === fd.get('clave'))
    const parte = Number(fd.get('parte'))
    const p = d && d.partes.find((x) => x.parte === parte)
    if (!p) invalido('clave o parte inválida', 'clave')
    if (c.tope) falla(422, 'TOPE_DE_ARCHIVOS', 'Tope de archivos')
    if (c.validacion) falla(400, 'VALIDATION_ERROR', 'Datos inválidos')
    if (c.confirmaAlSubir === d.clave) {
      // RH confirmó esta casilla mientras el candidato tenía la página abierta.
      d.partes.forEach((x) => (x.estado = 'recibido'))
      c.confirmaAlSubir = null
      guardaCandidatura(token, c)
    }
    if (p.estado === 'recibido') falla(409, 'DOCUMENTO_YA_RECIBIDO', 'Ya recibido')
    const archivo = fd.get('archivo')
    if (!(archivo instanceof Blob)) invalido('archivo requerido', 'archivo')
    if (archivo.size > MAX_BYTES) falla(413, 'ARCHIVO_MUY_GRANDE', 'El archivo pesa más de 10 MB')
    const tipo = await tipoPorContenido(archivo)
    if (!tipo) falla(415, 'ARCHIVO_NO_ADMITIDO', 'Sólo JPEG, PNG, WebP o PDF')
    p.estado = 'en_revision'
    p.es_pdf = tipo === 'application/pdf'
    guardaCandidatura(token, c)
    return vistaCandidatura(c)
  }

  async function subir(ruta, fd, alAvanzar, cabeceras) {
    if (ruta === RUTA_CAND) return subirCandidatura(fd, alAvanzar, cabeceras)
    if (/^\/api\/public\/empleos\/postulaciones\//.test(ruta)) throw new Error(`Ruta con token en la URL: ${ruta}`)
    const m = ruta === '/api/public/empleos/mi-postulacion/documentos'
    const archivo = fd.get('archivo')
    const total = 8
    for (let i = 1; i <= total; i++) {
      await espera(160)
      if (alAvanzar) alAvanzar(i / total)
      if (escenario() === 'fallasubida' && i === 4) {
        const k = `${fd.get('clave')}:${fd.get('parte')}`
        if (!fallasHechas.has(k)) {
          fallasHechas.add(k)
          falla(0, 'SIN_CONEXION')
        }
      }
    }
    if (escenario() === 'limite') falla(429, 'RATE_LIMITED', 'Demasiadas solicitudes')
    const db = leeDb()
    const p = m && tokenDeCabecera(db, cabeceras)
    if (!p) falla(404, 'POSTULACION_NO_ENCONTRADA', 'No encontramos la postulación')
    const c = CATALOGO.find((x) => x.clave === fd.get('clave'))
    const parte = Number(fd.get('parte'))
    if (!c || !Number.isInteger(parte) || parte < 1 || parte > c.partes) invalido('clave o parte inválida')
    if (!(archivo instanceof Blob)) invalido('archivo requerido')
    if (archivo.size > MAX_BYTES) falla(400, 'FILE_UPLOAD_ERROR', 'El archivo pesa más de 10 MB')
    const tipo = await tipoPorContenido(archivo)
    if (!tipo) invalido('Sólo JPEG, PNG, WebP o PDF')
    if ((p.subidas || 0) >= TOPE_SUBIDAS)
      falla(400, 'BUSINESS_RULE_VIOLATION', 'Ya subiste demasiados archivos en esta postulación. Pide ayuda en la oficina.')
    p.subidas = (p.subidas || 0) + 1
    p.archivos[`${c.clave}:${parte}`] = { pdf: tipo === 'application/pdf', bytes: archivo.size }
    guardaDb(db)
    return vista(p)
  }

  return { pedir, subir }
}
