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

async function pedirReal(metodo, ruta, json) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const reloj = ctrl ? setTimeout(() => ctrl.abort(), 20000) : null
  let r
  try {
    r = await fetch(BASE + ruta, {
      method: metodo,
      headers: json ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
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
  return interpreta(r.status, cuerpo)
}

// XHR y no fetch: fetch no informa el avance de una subida y aquí se necesita una
// barra por archivo (fotos de varios MB por la red de una planta).
function subirReal(ruta, formData, alAvanzar) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', BASE + ruta)
    xhr.setRequestHeader('Accept', 'application/json')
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
        reject(err)
      }
    }
    xhr.onerror = () => reject(new ErrorApi(0, 'SIN_CONEXION'))
    xhr.ontimeout = () => reject(new ErrorApi(0, 'SIN_CONEXION'))
    xhr.send(formData)
  })
}

const pedir = async (metodo, ruta, json) => (await obtenerTransporte()).pedir(metodo, ruta, json)
const tok = (t) => encodeURIComponent(t)

export const api = {
  vacantes: () => pedir('GET', '/api/public/empleos/vacantes'),
  crearPostulacion: (cuerpo) => pedir('POST', '/api/public/empleos/postulaciones', cuerpo),
  acceso: (telefono, fecha_nacimiento) => pedir('POST', '/api/public/empleos/acceso', { telefono, fecha_nacimiento }),
  postulacion: (token) => pedir('GET', `/api/public/empleos/postulaciones/${tok(token)}`),
  enviar: (token) => pedir('POST', `/api/public/empleos/postulaciones/${tok(token)}/enviar`),
  async subirDocumento(token, clave, parte, archivo, nombre, alAvanzar) {
    const fd = new FormData()
    fd.append('clave', clave)
    fd.append('parte', String(parte))
    fd.append('archivo', archivo, nombre)
    return (await obtenerTransporte()).subir(`/api/public/empleos/postulaciones/${tok(token)}/documentos`, fd, alAvanzar)
  },
}

export const enModoSimulado = MOCK
