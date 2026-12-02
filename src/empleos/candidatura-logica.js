// Lógica pura de la vista «Tus documentos» (sin DOM ni `import.meta`), para probarla con
// `node --test`. Contrato: Suite/.agent-workspace/empleos-publico/CONTRATO-VISTA-CANDIDATURA-E3.md v0.3.

export const TOKEN_RE = /^[a-f0-9]{64}$/i

// Textos por `motivo` de una parte en «repetir» (lista cerrada, aprobados por el dueño el 1 dic).
// Un motivo ausente, `null` o desconocido no tiene texto: queda «Vuelve a tomarla».
export const TEXTOS_MOTIVO = {
  no_se_lee: 'No se alcanza a leer. Tómala otra vez con buena luz.',
  otra_cosa: 'Esa foto es de otro documento. Sube el que corresponde.',
}

export const tokenValido = (t) => typeof t === 'string' && TOKEN_RE.test(t)

// Texto del motivo, sólo con estado «repetir». Nunca devuelve el valor crudo del servidor.
export function textoMotivo(estado, motivo) {
  if (estado !== 'repetir' || typeof motivo !== 'string') return null
  return Object.prototype.hasOwnProperty.call(TEXTOS_MOTIVO, motivo) ? TEXTOS_MOTIVO[motivo] : null
}

// `ayuda` del servidor: sólo un texto no vacío cuenta; cualquier otra cosa es «no hay».
export function ayudaServidor(ayuda) {
  return typeof ayuda === 'string' && ayuda.trim() ? ayuda.trim() : null
}

// 400 `VALIDATION_ERROR` en la subida (§3.3): error genérico y volver a pedir el GET.
export const esErrorDeValidacion = (e) => !!e && e.status === 400 && e.code === 'VALIDATION_ERROR'

// Marca de «abrí el selector» (sessionStorage, vigencia en `camara`). Lleva el token para que
// la recarga de Android no pierda la sesión; se borra en cuanto la página sigue viva.
export function guardaMarca(camara, { clave, parte, token }) {
  camara.guardar({ v: 'candidatura', clave, parte, ...(tokenValido(token) ? { token } : {}) })
}

// Token de la marca vigente, o null (sin marca, de otra vista o sin token válido).
export function tokenDeMarca(marca) {
  return marca && marca.v === 'candidatura' && tokenValido(marca.token) ? marca.token.toLowerCase() : null
}

// Recuperación al arrancar sin `#d=`: devuelve el token y borra la marca ANTES de que nadie
// pida nada. Sin token válido no toca la marca (la pantalla «perdida» la usa y la borra).
export function recuperaToken(camara) {
  const t = tokenDeMarca(camara.leer())
  if (t) camara.borrar()
  return t
}
