// localStorage con red: en modo incógnito, con datos bloqueados o en una vista previa
// puede lanzar o venir vacío, y el sitio tiene que seguir funcionando igual.

const CLAVE_TOKEN = 'gainco_empleos_token_v1'
const CLAVE_BORRADOR = 'gainco_empleos_borrador_v1'

function lee(clave) {
  try {
    const v = window.localStorage.getItem(clave)
    return v ? JSON.parse(v) : null
  } catch {
    return null
  }
}

function escribe(clave, valor) {
  try {
    if (valor === null || valor === undefined) window.localStorage.removeItem(clave)
    else window.localStorage.setItem(clave, JSON.stringify(valor))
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
    return b && typeof b === 'object' ? b : null
  },
  guardar: (b) => escribe(CLAVE_BORRADOR, b),
  borrar: () => escribe(CLAVE_BORRADOR, null),
}
