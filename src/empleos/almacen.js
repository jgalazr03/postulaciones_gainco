// localStorage con red: en modo incógnito, con datos bloqueados o en una vista previa
// puede lanzar o venir vacío, y el sitio tiene que seguir funcionando igual.

const CLAVE_TOKEN = 'gainco_empleos_token_v1'
const CLAVE_BORRADOR = 'gainco_empleos_borrador_v1'
const CLAVE_CAMARA = 'gainco_empleos_camara_v1'
const CLAVE_DOCS = 'gainco_empleos_docs_v1'
const CLAVE_VISTA_DOCS = 'gainco_empleos_vista_docs_v1'

// El borrador vive en el teléfono, que en planta se presta: a los 30 días se borra solo.
// `Date.now()` aquí es estado local de interfaz, no un timestamp de negocio.
const CADUCIDAD_BORRADOR = 30 * 24 * 60 * 60 * 1000
// Marca de «abrí la cámara»: sólo cuenta si la página se recargó poco después.
const VIGENCIA_CAMARA = 30 * 60 * 1000

function lee(clave, almacen = 'localStorage') {
  try {
    const v = window[almacen].getItem(clave)
    return v ? JSON.parse(v) : null
  } catch {
    return null
  }
}

function escribe(clave, valor, almacen = 'localStorage') {
  try {
    if (valor === null || valor === undefined) window[almacen].removeItem(clave)
    else window[almacen].setItem(clave, JSON.stringify(valor))
  } catch {
    /* sin almacenamiento: se sigue sin guardar */
  }
}

export const token = {
  leer: () => {
    const t = lee(CLAVE_TOKEN)
    return typeof t === 'string' && t ? t : null
  },
  guardar: (t) => escribe(CLAVE_TOKEN, t || null),
  borrar: () => escribe(CLAVE_TOKEN, null),
}

export const borrador = {
  leer: () => {
    const b = lee(CLAVE_BORRADOR)
    if (!b || typeof b !== 'object') return null
    const ahora = Date.now()
    if (typeof b.guardadoEl !== 'number') {
      // Borrador de antes de la caducidad: empieza a contar desde hoy.
      b.guardadoEl = ahora
      escribe(CLAVE_BORRADOR, b)
    } else if (ahora - b.guardadoEl > CADUCIDAD_BORRADOR) {
      escribe(CLAVE_BORRADOR, null)
      return null
    }
    return b
  },
  guardar: (b) => escribe(CLAVE_BORRADOR, { ...b, guardadoEl: Date.now() }),
  borrar: () => escribe(CLAVE_BORRADOR, null),
}

// Vigencia del token de «Tus documentos» guardado mientras el selector de archivos está abierto:
// 10 min (teléfono prestado: la pestaña descartada se restaura con sessionStorage). Decisión
// PROVISIONAL del orquestador, por confirmar con el dueño; la marca `camara` sigue en 30 min.
const VIGENCIA_DOCS = 10 * 60 * 1000

// Qué documento se estaba subiendo cuando se abrió el selector (cámara). Si Android cierra la
// pestaña al abrir la cámara, al recargar se sabe a qué vista volver y qué decir junto al
// documento. sessionStorage: sobrevive a que Chrome descarte la pestaña, no a cerrarla.
export const camara = {
  leer: () => {
    const c = lee(CLAVE_CAMARA, 'sessionStorage')
    if (!c || typeof c !== 'object' || typeof c.t !== 'number') return null
    if (Date.now() - c.t > VIGENCIA_CAMARA) {
      escribe(CLAVE_CAMARA, null, 'sessionStorage')
      return null
    }
    return c
  },
  guardar: (c) => escribe(CLAVE_CAMARA, { ...c, t: Date.now() }, 'sessionStorage'),
  borrar: () => escribe(CLAVE_CAMARA, null, 'sessionStorage'),
}

// Token de la vista «Tus documentos» (candidatura de Reclutamiento) mientras el selector está
// abierto, en una clave PROPIA: la postulación (`app.js`) no la conoce y por eso no la borra con
// sus oyentes de foco. Forma `{ token, t }`. Contrato CONTRATO-VISTA-CANDIDATURA-E3.md §2.
export const enlaceDocs = {
  leer: () => {
    const c = lee(CLAVE_DOCS, 'sessionStorage')
    if (!c || typeof c !== 'object' || typeof c.t !== 'number' || typeof c.token !== 'string') return null
    if (Date.now() - c.t > VIGENCIA_DOCS) {
      escribe(CLAVE_DOCS, null, 'sessionStorage')
      return null
    }
    return c
  },
  guardar: (c) => escribe(CLAVE_DOCS, { ...c, t: Date.now() }, 'sessionStorage'),
  borrar: () => escribe(CLAVE_DOCS, null, 'sessionStorage'),
}

// «Esta pestaña tenía abierta Tus documentos»: una marca SIN token (sólo la hora), para que si la
// persona recarga la página (o tira hacia abajo en Android) y el enlace ya no está, se le diga que
// vuelva a entrar desde el mensaje de WhatsApp en lugar de caer en la portada sin explicación. No
// guarda nada con qué entrar; la recarga sigue perdiendo la sesión a propósito. Se usa una vez.
// sessionStorage: no sobrevive a cerrar la pestaña.
export const vistaDocs = {
  hay: () => {
    const c = lee(CLAVE_VISTA_DOCS, 'sessionStorage')
    if (!c || typeof c !== 'object' || typeof c.t !== 'number') return false
    if (Date.now() - c.t > VIGENCIA_CAMARA) {
      escribe(CLAVE_VISTA_DOCS, null, 'sessionStorage')
      return false
    }
    return true
  },
  marcar: () => escribe(CLAVE_VISTA_DOCS, { t: Date.now() }, 'sessionStorage'),
  borrar: () => escribe(CLAVE_VISTA_DOCS, null, 'sessionStorage'),
}
