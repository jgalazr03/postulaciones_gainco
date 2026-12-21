// Lógica pura de la vista «Tus documentos» (sin DOM ni `import.meta`), para probarla con
// `node --test`. Contrato: Suite/.agent-workspace/empleos-publico/CONTRATO-VISTA-CANDIDATURA-E3.md v0.3.

export const TOKEN_RE = /^[a-f0-9]{64}$/i

// Textos por `motivo` de una parte en «repetir» (lista cerrada, aprobados por el dueño el 1 dic).
// Un motivo ausente, `null` o desconocido no tiene texto: queda el respaldo `TEXTO_REPETIR`.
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

// ======================= Estado de cada documento =======================

// Orden de urgencia: primero lo que hay que repetir, luego lo que falta.
export const RANGO = { repetir: 0, falta: 1, en_revision: 2, recibido: 3 }
// Un estado que el sitio no conozca se pinta como «en revisión» (contrato §4).
export const estadoConocido = (e) => (Object.prototype.hasOwnProperty.call(RANGO, e) ? e : 'en_revision')

// Estado de un documento: el suyo si el servidor lo manda; si no, el peor de las partes que cuentan.
export function estadoDoc(doc) {
  if (doc.estado) return estadoConocido(doc.estado)
  const partes = (doc.partes || []).slice(0, Math.max(1, Number(doc.partes_requeridas) || 1))
  return partes.map((p) => estadoConocido(p.estado)).sort((a, b) => RANGO[a] - RANGO[b])[0] || 'falta'
}

// ======================= Cuántos faltan (P14) =======================

// M = documentos de la lista (la INE cuenta como uno aunque tenga dos lados); N = los que están en
// «falta» o «repetir». Lo que está en revisión ya no falta.
export function cuentaFaltan(documentos, estado = estadoDoc) {
  const lista = Array.isArray(documentos) ? documentos : []
  const n = lista.filter((d) => ['falta', 'repetir'].includes(estado(d))).length
  return { n, m: lista.length }
}

// TEXTO POR APROBAR (provisional, tramo 3 del pulido; «documentos» agregado en la revisión: «3 de 5»
// a secas obliga a inferir de qué). El verbo concuerda con N y el sustantivo con M: «Te falta 1 de 1
// documento», «Te falta 1 de 5 documentos», «Te faltan 2 de 5 documentos».
export const textoFaltan = ({ n, m }) =>
  `${n === 1 ? 'Te falta' : 'Te faltan'} ${n} de ${m} ${m === 1 ? 'documento' : 'documentos'}`

// Titular de la lista (decisión D-d, opción a, del 7 dic): el nombre es la señal de que el enlace es
// suyo y cuánto falta es lo único que la persona necesita saber al llegar, en una sola frase. Con nada
// por hacer no hay contador: el cierre ya lo dice.
export function titularDocs(nombre, cuenta) {
  const n = typeof nombre === 'string' ? nombre.trim() : ''
  if (!cuenta || cuenta.n === 0) return n ? `${n}, estos son tus documentos` : 'Estos son tus documentos'
  const t = textoFaltan(cuenta)
  return n ? `${n}, ${t[0].toLowerCase()}${t.slice(1)}` : t
}

// Tres grupos que nombran lo que la persona tiene que hacer (D-d, opción a; composición del 7 dic,
// `comp-supervisor-sitio.md` §(d)2): lo rechazado, lo que falta y lo que ya está en revisión o recibido.
export const GRUPOS = [
  { id: 'repetir', titulo: 'Vuelve a subir' },
  { id: 'falta', titulo: 'Te faltan' },
  { id: 'tenemos', titulo: 'Ya los tenemos' },
]
const GRUPO_DE = { repetir: 'repetir', falta: 'falta', en_revision: 'tenemos', recibido: 'tenemos' }

// Agrupa los documentos (ya ordenados) sin cambiar su orden dentro de cada grupo. `fijos` (clave →
// id de grupo, el de la carga) hace que un documento no baje de grupo mientras la persona sube (lo
// que acaba de subir se queda en «Te faltan», igual que el orden no cambia); pero si el servidor lo
// pone más urgente que su grupo de la carga (RH lo rechazó con la página abierta), sube a ese grupo:
// manda el más urgente de los dos. Uno que no estuviera en la carga va al grupo de su estado. Sin
// grupos vacíos. Con nada por hacer (el cierre de la visita) los grupos de la carga ya no cuentan:
// todo va a «Ya los tenemos», o «Listo» quedaría encima de un «Te faltan».
const URGENCIA = { repetir: 0, falta: 1, tenemos: 2 }
export function agrupaDocs(documentos, fijos = null, estado = estadoDoc) {
  if (fijos && cuentaFaltan(documentos, estado).n === 0) fijos = null
  const de = (d) => {
    const ahora = GRUPO_DE[estado(d)]
    const fijo = fijos && fijos.get(d.clave)
    return fijo && URGENCIA[fijo] < URGENCIA[ahora] ? fijo : ahora
  }
  return GRUPOS.map((g) => ({ ...g, docs: (documentos || []).filter((d) => de(d) === g.id) })).filter((g) => g.docs.length)
}

// Todo enviado: nada en «falta» ni en «repetir» (lo que hay está en revisión o recibido).
export const todosEnviados = (documentos, estado = estadoDoc) => cuentaFaltan(documentos, estado).n === 0

// ======================= Rechazo con qué hacer (P15) =======================

// TEXTO POR APROBAR (provisional, tramo 3): rechazo sin motivo o con uno que el sitio no conoce.
export const TEXTO_REPETIR = 'Súbela otra vez: que se vea completa y se lea bien.'

// Texto de una parte en «repetir»: el de su motivo o, si no hay uno conocido, el de respaldo.
export const textoRechazo = (motivo) => textoMotivo('repetir', motivo) || TEXTO_REPETIR

// ======================= Al terminar la última (P13) =======================

// Decide, tras cada repintado de la lista, si la vista va al cierre. `mostrado` = el cierre ya se
// llevó a la vista (o la página arrancó terminada). Sólo se mueve si la página pasó a «todo
// enviado» por una subida de esta visita y no queda ninguna en vuelo. Devuelve el nuevo `mostrado`.
export function decideCierre({ todos, mostrado, huboSubida, enVuelo }) {
  if (!todos) return { mover: false, mostrado: false }
  if (mostrado) return { mover: false, mostrado: true }
  if (enVuelo > 0) return { mover: false, mostrado: false }
  return { mover: !!huboSubida, mostrado: true }
}

// Lo que se anuncia tras una subida que no cierra: el documento y cuánto falta. Con nada por
// hacer («Subir otra» de algo ya enviado, o una subida que termina después del cierre) no hay
// contador que decir: sólo el documento.
export const anuncioSubida = (etiqueta, cuenta) =>
  cuenta && cuenta.n > 0 ? `${etiqueta}: en revisión. ${textoFaltan(cuenta)}.` : `${etiqueta}: en revisión.`

// Estado del cierre de una visita (lo usa `candidatura.js`; aquí para poder probar el cableado).
//   arranca(documentos): al cargar la lista; si ya estaba terminada, cuenta como mostrado.
//   subidaHecha(): una subida terminó bien, o un 409 dijo que RH ya la tenía.
//   revisa({ documentos, enVuelo }): tras cada repintado; true = llevar la vista al cierre ahora.
export function creaCierre() {
  let mostrado = false
  let huboSubida = false
  return {
    arranca(documentos) {
      mostrado = todosEnviados(documentos)
      huboSubida = false
    },
    subidaHecha() {
      huboSubida = true
    },
    revisa({ documentos, enVuelo = 0 }) {
      const r = decideCierre({ todos: todosEnviados(documentos), mostrado, huboSubida, enVuelo })
      mostrado = r.mostrado
      return r.mover
    },
  }
}

// Lleva la vista al cierre: desplaza (sin animación si se pidió menos movimiento) y pasa el foco a
// la nota. Se anuncia UNA vez: con foco, el lector lee la nota y `#anuncio` se vacía (vaciarla no
// anuncia); si el foco no se mueve, se dice por `avisa`. Devuelve false si no hay nota.
export function llevaAlCierre({ nota, anuncio, tomarFoco, reducir, avisa }) {
  if (!nota) return false
  nota.scrollIntoView({ block: 'start', behavior: reducir ? 'auto' : 'smooth' })
  if (tomarFoco) {
    if (anuncio) anuncio.textContent = ''
    nota.focus({ preventScroll: true })
  } else avisa(String(nota.textContent || '').trim())
  return true
}

// ¿Toca la pantalla «perdida» al arrancar sin `#d=`? Sí con la marca `camara` de la candidatura
// (Android recargó al abrir la cámara), o con la marca `vistaDocs` si la página se recargó o se
// llegó con atrás/adelante a `/`. Con `vistaDocs` y otra navegación, la marca se borra (ya no aplica).
export function esPerdida(camara, vistaDocs, tipoNavegacion, pathname) {
  const c = camara.leer()
  if (c && c.v === 'candidatura') return true
  if (!vistaDocs.hay()) return false
  if (esRecargaDeDocs(tipoNavegacion, pathname)) return true
  vistaDocs.borrar()
  return false
}

// Orden de la lista. Al cargar: primero lo que hay que repetir, luego lo que falta, en revisión y
// recibido (y, a igual estado, el orden del servidor). Durante la visita el orden NO cambia aunque
// una fila pase a «En revisión» (que no salte mientras la persona sube): con `orden` (las claves
// del orden de la carga) se respeta ese orden y lo que no estuviera va al final por estado.
export function ordenaDocs(documentos, orden = null, estado = estadoDoc) {
  const pos = new Map((orden || []).map((k, i) => [k, i]))
  const fuera = pos.size
  return (documentos || [])
    .map((d, i) => ({ d, i, p: pos.has(d.clave) ? pos.get(d.clave) : fuera, r: RANGO[estado(d)] }))
    .sort((a, b) => a.p - b.p || a.r - b.r || a.i - b.i)
    .map((x) => x.d)
}

// Foco de reemplazo cuando la parte `k` ya no tiene botón: el primer botón después de ella en el
// orden de la lista (`todas`, claves «clave:parte»); si no hay, el último antes. `conBoton`: las
// partes que sí tienen botón. Null si `k` no está o no queda ninguno.
export function focoCercano(k, todas, conBoton) {
  const i = (todas || []).indexOf(k)
  if (i < 0) return null
  const hay = new Set(conBoton || [])
  for (let j = i + 1; j < todas.length; j++) if (hay.has(todas[j])) return todas[j]
  for (let j = i - 1; j >= 0; j--) if (hay.has(todas[j])) return todas[j]
  return null
}
