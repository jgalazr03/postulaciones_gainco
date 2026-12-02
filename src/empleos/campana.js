// Datos de campaña (UTM) de quien llega desde un anuncio. Un dato de campaña JAMÁS rompe ni
// retrasa una postulación: lo escribe un tercero (o quien edite la URL), se trata como texto no
// confiable y se limpia, nunca se rechaza. Todo va en try/catch: sin sessionStorage (modo
// privado) o con el JSON dañado, simplemente no hay campaña. No es parte del borrador (el
// borrador dura 30 días y esto es de la visita) ni se muestra en ninguna pantalla.

export const CLAVE_CAMPANA = 'gainco_empleos_campana'
export const CLAVES_CAMPANA = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']
const MAX = 150

// Orden: 1) sin sustitutos UTF-16 sueltos (sin lookbehind: Safari < 16.4 no parsea el literal y
// rompería todo el módulo; Array.from recorre por puntos de código y deja el suelto solo);
// 2) sin control (Cc), formato/ancho cero/bidi (Cf) ni U+2028/2029; 3) trim; 4) recorte a 150
// PUNTOS DE CÓDIGO (jamás parte un emoji); vacía = no hay dato. No pasa a minúsculas.
const INVISIBLES = /[\p{Cc}\p{Cf}\u2028\u2029]/gu
export function saneaValor(v) {
  if (typeof v !== 'string') return null
  const sinSueltos = Array.from(v).filter((c) => { const n = c.codePointAt(0); return n < 0xd800 || n > 0xdfff }).join('')
  const s = Array.from(sinSueltos.replace(INVISIBLES, '').trim()).slice(0, MAX).join('').trim()
  return s || null
}

function saneaObjeto(o) {
  const salida = {}
  if (!o || typeof o !== 'object') return salida
  for (const k of CLAVES_CAMPANA) {
    const v = saneaValor(o[k])
    if (v) salida[k] = v
  }
  return salida
}

// Lo guardado en esta pestaña, otra vez saneado (el almacén lo puede haber tocado cualquiera).
export function leeCampana() {
  try {
    return saneaObjeto(JSON.parse(window.sessionStorage.getItem(CLAVE_CAMPANA)))
  } catch {
    return {}
  }
}

// Al cargar la app: si la dirección trae alguna `utm_*` con valor, reemplaza lo guardado; si no
// trae ninguna, no toca nada (la persona navega dentro del sitio y recarga sin consulta).
export function capturaCampana(search = (typeof location !== 'undefined' && location.search) || '') {
  try {
    const p = new URLSearchParams(search)
    const nuevas = saneaObjeto(Object.fromEntries(CLAVES_CAMPANA.map((k) => [k, p.get(k)])))
    if (Object.keys(nuevas).length) window.sessionStorage.setItem(CLAVE_CAMPANA, JSON.stringify(nuevas))
  } catch {
    /* sin almacenamiento o dirección rara: se sigue sin campaña */
  }
}

// Manda el alta y, si el servidor es anterior a `token` o a la campaña, repite con menos. Orden:
//   con token y campaña:  1. token + campaña  2. token  3. ni token ni campaña (último recurso)
//   con token, sin campaña: 1. token  2. nada          (como antes de la campaña)
//   sin token, con campaña: 1. campaña  2. nada
//   sin ninguno: 1. nada
// Cada variante se intenta UNA vez (máximo 3 peticiones, sin bucles). Un 400 sin campo (clave
// desconocida) o sobre `token`/`utm_*` pasa a la siguiente; cualquier otro error se lanza tal
// cual. `e.conToken` marca el fallo de una variante que llevaba el token propio.
export async function altaConReintentos(crear, cuerpo, token, campana) {
  const conCampana = !!campana && Object.keys(campana).length > 0
  const variantes = []
  if (token && conCampana) variantes.push({ ...cuerpo, ...campana, token })
  if (token) variantes.push({ ...cuerpo, token })
  if (!token && conCampana) variantes.push({ ...cuerpo, ...campana })
  variantes.push(cuerpo)
  for (let i = 0; i < variantes.length; i++) {
    try {
      return await crear(variantes[i])
    } catch (e) {
      const servidorViejo = e && e.status === 400 && (!e.field || e.field === 'token' || String(e.field).startsWith('utm_'))
      if (i === variantes.length - 1 || !servidorViejo) {
        if (e && variantes[i].token) e.conToken = true
        throw e
      }
    }
  }
}
