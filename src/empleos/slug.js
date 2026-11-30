// Ruta propia de cada vacante: `/vacante/<puesto>-<planta>-<ciudad>-<6 hex del id>`.
//
// Una sola función para el servidor del sitio (`server.js`) y para el cliente (`app.js`): este
// módulo no toca nada del navegador ni de Node. La vacante se resuelve por el SUFIJO (el id); el
// texto sólo es legible y no decide nada. Si el texto no es el canónico (cambió el título), el
// servidor redirige con 301 y el cliente corrige la barra: los enlaces viejos no se rompen.
// Si dos vacantes publicadas comparten los 6 primeros hex del id, las dos usan 8.

export const PREFIJO_RUTA = '/vacante/'
const LARGO_TEXTO = 80 // tope del texto legible (sin el sufijo), para que el enlace no se desborde

// «Pailero Ñandú · Monclova» → «pailero-nandu-monclova».
export function textoSlug(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

const hexDe = (id) => String(id ?? '').toLowerCase().replace(/[^0-9a-f]/g, '')

function textoVacante(v) {
  const partes = [v.titulo || v.puesto, v.planta, v.ciudad].map(textoSlug).filter(Boolean)
  let t = partes.join('-')
  if (t.length > LARGO_TEXTO) t = t.slice(0, LARGO_TEXTO).replace(/-[^-]*$/, '') || t.slice(0, LARGO_TEXTO)
  return t.replace(/-+$/, '')
}

export function slugVacante(v, largo = 6) {
  const texto = textoVacante(v)
  const sufijo = hexDe(v.id).slice(0, largo)
  return texto ? `${texto}-${sufijo}` : sufijo
}

// id → slug canónico de cada vacante publicada: 6 hex, u 8 si el sufijo de 6 se repite (y, sólo
// si aun así se repitiera, más largo hasta que no: con UUID aleatorios no pasa, pero no se adivina).
const LARGOS = [6, 8, 12, 16, 20, 32]
export function slugsDe(vacantes) {
  const lista = Array.isArray(vacantes) ? vacantes.filter((v) => v && hexDe(v.id).length >= 6) : []
  const mapa = new Map()
  for (const v of lista) {
    const hex = hexDe(v.id)
    const largo = LARGOS.find((n) => !lista.some((o) => o !== v && hexDe(o.id).slice(0, n) === hex.slice(0, n))) || 32
    mapa.set(v.id, slugVacante(v, largo))
  }
  return mapa
}

// Slug pedido → { vacante, canonico } o null si ninguna vacante publicada le corresponde.
// El sufijo (último tramo, de 6 a 32 hex) busca por prefijo del id. Si el prefijo empata con
// más de una (enlace viejo de 6 hex y ahora hay colisión), decide el texto canónico; si tampoco,
// no se adivina: null.
export function resuelveSlug(vacantes, slug) {
  const s = String(slug ?? '').toLowerCase()
  const m = /(?:^|-)([0-9a-f]{6,32})$/.exec(s)
  if (!m) return null
  const sufijo = m[1]
  const mapa = slugsDe(vacantes)
  const candidatas = (Array.isArray(vacantes) ? vacantes : []).filter((v) => v && mapa.has(v.id) && hexDe(v.id).startsWith(sufijo))
  let vacante = null
  if (candidatas.length === 1) vacante = candidatas[0]
  else if (candidatas.length > 1) vacante = candidatas.find((v) => mapa.get(v.id) === s) || null
  if (!vacante) return null
  return { vacante, canonico: mapa.get(vacante.id) }
}

// `/vacante/<slug>` (con o sin `/` final) → slug; cualquier otra ruta → null.
export function slugDeRuta(ruta) {
  const m = /^\/vacante\/([^/]+)\/?$/.exec(String(ruta ?? ''))
  return m ? m[1] : null
}

export const rutaVacante = (slug) => PREFIJO_RUTA + slug
