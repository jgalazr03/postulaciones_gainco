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

// Al tocar «Subir»: la marca `camara` (sin token, sirve a la pantalla «perdida») y, en su
// clave propia, el token (sessionStorage; se borra en cuanto la página sigue viva).
export function guardaMarca(camara, enlaceDocs, { clave, parte, token }) {
  camara.guardar({ v: 'candidatura', clave, parte })
  if (tokenValido(token)) enlaceDocs.guardar({ token })
  else enlaceDocs.borrar()
}

// Token del almacén propio vigente, o null.
export function tokenDeEnlace(c) {
  return c && tokenValido(c.token) ? c.token.toLowerCase() : null
}

// La página sigue viva (o la vista termina): ni la marca ni el token sobran.
export function soltarTodo(camara, enlaceDocs) {
  camara.borrar()
  enlaceDocs.borrar()
}

// Recuperación al arrancar sin `#d=`: con token válido y vigente se borran las dos claves ANTES
// de que nadie pida nada y se devuelve el token (uso único). Sin él, la marca `camara` se deja
// (la pantalla «perdida» la usa y la borra); un almacén propio inválido se borra.
export function recuperaToken(camara, enlaceDocs) {
  const t = tokenDeEnlace(enlaceDocs.leer())
  if (t) soltarTodo(camara, enlaceDocs)
  else enlaceDocs.borrar()
  return t
}

// ¿La marca `vistaDocs` cuenta? Sólo si la página se RECARGÓ (también el gesto de tirar hacia
// abajo en Android) o se llegó con atrás/adelante, y la dirección es la de entrada de «Tus
// documentos» sin token (`/`). Cualquier otra navegación normal (otra vacante, otra dirección
// escrita) no: se limpia la marca y se muestra lo que tocaba.
export const esRecargaDeDocs = (tipoNavegacion, pathname) =>
  (tipoNavegacion === 'reload' || tipoNavegacion === 'back_forward') && pathname === '/'
