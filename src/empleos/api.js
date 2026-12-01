// Cliente de `/api/public/empleos/*` (contrato: Suite/.agent-workspace/empleos-publico/CONTRATO.md).
// Toda respuesta viene en `{ ok: true, data }` o `{ ok: false, error: { message, code } }`.
// Los errores salen como ErrorApi: `status` (0 = sin conexión), `code` del servidor.

const BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '')
const MOCK = import.meta.env.VITE_EMPLEOS_MOCK === '1'

export class ErrorApi extends Error {
  constructor(status, code, message, field, issue) {
    super(message || code || `HTTP ${status}`)
    this.status = status
    this.code = code || null
    this.field = field || null
    this.issue = issue || null // código de Zod del primer problema (p. ej. `unrecognized_keys`)
  }
  get sinConexion() {
    return this.status === 0
  }
}

let transporte = null
async function obtenerTransporte() {
  if (transporte) return transporte
  if (MOCK) {
    // Sólo existe en desarrollo: con la variable apagada, Vite elimina esta rama del build.
    const { crearMock } = await import('./mock.js')
    transporte = crearMock()
  } else {
    transporte = { pedir: pedirReal, subir: subirReal }
  }
  return transporte
}

// El 400 de Zod trae `details.issues[]` con `path` ('telefono', 'experiencia_laboral.0.empresa');
// un `ValidationError` del handler trae `details.field`. Las dos formas dan `field`.
export function interpreta(status, cuerpo) {
  if (status >= 200 && status < 300 && cuerpo && cuerpo.ok !== false) return cuerpo.data
  const e = (cuerpo && cuerpo.error) || {}
  const det = e.details || {}
  const primero = Array.isArray(det.issues) ? det.issues[0] : Array.isArray(det) ? det[0] : null
  let campo = e.field || det.field || (primero && (primero.path || primero.field)) || null
  if (Array.isArray(campo)) campo = campo.join('.')
  throw new ErrorApi(status, e.code, e.message, campo, primero && primero.code)
}

async function pedirReal(metodo, ruta, json, cabeceras) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const reloj = ctrl ? setTimeout(() => ctrl.abort(), 20000) : null
  let r
  try {
    r = await fetch(BASE + ruta, {
      method: metodo,
      headers: { ...(json ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' }), ...(cabeceras || {}) },
      body: json ? JSON.stringify(json) : undefined,
      signal: ctrl ? ctrl.signal : undefined,
    })
  } catch {
    throw new ErrorApi(0, 'SIN_CONEXION')
  } finally {
    if (reloj) clearTimeout(reloj)
  }
  let cuerpo = null
  try {
    cuerpo = await r.json()
  } catch {
    cuerpo = null
  }
  try {
    return interpreta(r.status, cuerpo)
  } catch (e) {
    if (r.status === 429) e.reintentarEn = Number(r.headers.get('Retry-After')) || null
    throw e
  }
}

// XHR y no fetch: fetch no informa el avance de una subida y aquí se necesita una
// barra por archivo (fotos de varios MB por la red de una planta).
function subirReal(ruta, formData, alAvanzar, cabeceras) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', BASE + ruta)
    xhr.setRequestHeader('Accept', 'application/json')
    for (const [c, v] of Object.entries(cabeceras || {})) xhr.setRequestHeader(c, v)
    xhr.timeout = 180000
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && alAvanzar) alAvanzar(e.loaded / e.total)
    }
    xhr.onload = () => {
      let cuerpo = null
      try {
        cuerpo = JSON.parse(xhr.responseText)
      } catch {
        cuerpo = null
      }
      try {
        resolve(interpreta(xhr.status, cuerpo))
      } catch (err) {
        if (xhr.status === 429) err.reintentarEn = Number(xhr.getResponseHeader('Retry-After')) || null
        reject(err)
      }
    }
    xhr.onerror = () => reject(new ErrorApi(0, 'SIN_CONEXION'))
    xhr.ontimeout = () => reject(new ErrorApi(0, 'SIN_CONEXION'))
    xhr.send(formData)
  })
}

const pedir = async (metodo, ruta, json, cabeceras) => (await obtenerTransporte()).pedir(metodo, ruta, json, cabeceras)
// El token de la postulación viaja SÓLO en la cabecera `X-Token-Postulacion`, nunca en la ruta
// ni en la consulta (las URL quedan en registros de proxy y de la plataforma). Es una cabecera
// no simple: el navegador hace preflight CORS y el servidor la lista en `Allow-Headers`.
const RUTA_MI = '/api/public/empleos/mi-postulacion'
const cab = (token) => ({ 'X-Token-Postulacion': token })

export const api = {
  vacantes: () => pedir('GET', '/api/public/empleos/vacantes'),
  crearPostulacion: (cuerpo) => pedir('POST', '/api/public/empleos/postulaciones', cuerpo),
  acceso: (telefono, fecha_nacimiento) => pedir('POST', '/api/public/empleos/acceso', { telefono, fecha_nacimiento }),
  postulacion: (token) => pedir('GET', RUTA_MI, undefined, cab(token)),
  enviar: (token) => pedir('POST', `${RUTA_MI}/enviar`, undefined, cab(token)),
  async subirDocumento(token, clave, parte, archivo, nombre, alAvanzar) {
    const fd = new FormData()
    fd.append('clave', clave)
    fd.append('parte', String(parte))
    fd.append('archivo', archivo, nombre)
    return (await obtenerTransporte()).subir(`${RUTA_MI}/documentos`, fd, alAvanzar, cab(token))
  },
}

// Documentos de una candidatura de Reclutamiento (CONTRATO-VISTA-CANDIDATURA-E3.md §3). El
// token del enlace viaja SÓLO en la cabecera `X-Enlace-Documentos`, nunca en la ruta ni en la
// consulta. Es una cabecera no simple: el navegador hace preflight CORS y el servidor debe
// incluirla en `Access-Control-Allow-Headers`.
const RUTA_DOCS_CANDIDATURA = '/api/public/reclutamiento/documentos'
const enlace = (token) => ({ 'X-Enlace-Documentos': token })
export const apiCandidatura = {
  documentos: (token) => pedir('GET', RUTA_DOCS_CANDIDATURA, undefined, enlace(token)),
  async subir(token, clave, parte, archivo, nombre, alAvanzar) {
    const fd = new FormData()
    fd.append('clave', clave)
    fd.append('parte', String(parte))
    fd.append('archivo', archivo, nombre)
    return (await obtenerTransporte()).subir(RUTA_DOCS_CANDIDATURA, fd, alAvanzar, enlace(token))
  },
}

export const enModoSimulado = MOCK
