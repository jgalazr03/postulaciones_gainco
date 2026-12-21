// Piezas de papelería compartidas por la postulación (`app.js`) y la vista de documentos de
// una candidatura de Reclutamiento (`candidatura.js`). Forma de cada documento (estable, la
// usan las dos vistas y el servidor de Reclutamiento):
//   { clave, etiqueta, obligatorio, partes_requeridas, completo, estado?, partes: [{ parte, subido, es_pdf, estado? }] }
//
// Uso:
//   tarjetaDoc(doc, { destacado, subidas, estadoParte, accion })  → HTML de la tarjeta
//     - `subidas`: mapa 'CLAVE:parte' → { estado: 'preparando'|'subiendo'|'error', pct, msg, prep, pdf, lenta, alto }
//        (`alto`, opcional: px que el renglón medía antes de picar; se conserva como mínimo mientras sube)
//     - `estadoParte(doc, parte)` (opcional): { texto, rol: 'positivo'|'informativo'|'advertencia'|'neutro',
//        boton: 'subir'|'otra'|'volver'|null }. Sin él se pinta como la postulación (Subido / Falta / «Cambiar»).
//        Con él (candidatura), un error sin archivo preparado también ofrece «Subir otra».
//     - `accion`: nombre del atributo de acción de los botones (`data-a` en la postulación,
//        `data-c` en la candidatura, para que cada vista atienda sólo sus botones).
//   subeConProgreso({ s, k, raiz, enviar }) → sube con barra, texto y aviso de señal lenta.
//   mensajeSubida(e) → texto de un error de subida (archivo o red).
//   avisa(texto) → lo dice por la región `aria-live` (#anuncio).

import { UI } from './ui-iconos.js'
import { esc } from './formato.js'

export const TEXTO_LENTA = 'La señal está lenta. Seguimos subiendo…'

const AYUDA_DOC = [
  [/domicilio/i, 'Recibo de luz, agua o gas.'],
  [/seguro social|nss/i, 'Hoja del IMSS.'],
  [/situaci[oó]n fiscal|constancia/i, 'La del SAT, con tu RFC.'],
]

// Documento que el catálogo pide por dos lados (aunque ahora baste un PDF).
export const esDeDosLados = (doc) => doc.partes_requeridas === 2 || doc.partes.length === 2

// `doc.ayudaServidor` (sólo la pone la vista de candidatura, ya validada) gana a la del sitio.
export function ayudaDoc(doc) {
  if (typeof doc.ayudaServidor === 'string' && doc.ayudaServidor) return doc.ayudaServidor
  if (doc.obligatorio && esDeDosLados(doc)) return 'Tiene dos lados: toma una foto de cada uno. Si la tienes en PDF, súbela completa en el primero.'
  if (esDeDosLados(doc)) return 'Por los dos lados, o un PDF con los dos.'
  for (const [re, t] of AYUDA_DOC) if (re.test(doc.etiqueta) || re.test(doc.clave)) return t
  return 'Foto o PDF'
}

// El servidor manda: con un PDF en la parte 1, `partes_requeridas` baja a 1 y la parte 2
// ya no se pide. Se pinta sólo hasta `partes_requeridas`.
export function partesVisibles(doc) {
  const req = Math.max(1, Number(doc.partes_requeridas) || 1)
  const partes = doc.partes.filter((p) => p.parte <= req)
  return partes.length ? partes : doc.partes.slice(0, 1)
}

export function nombreParte(doc, parte) {
  if (!esDeDosLados(doc)) return null
  if (parte.subido && parte.es_pdf && doc.partes_requeridas < 2) return 'Documento completo (PDF)'
  return parte.parte === 1 ? 'Lado de enfrente' : 'Lado de atrás'
}

// Nombre completo para el lector de pantalla: «INE, lado de enfrente».
export function nombreAccesible(doc, parte) {
  const nombre = nombreParte(doc, parte)
  return nombre ? `${doc.etiqueta}, ${nombre[0].toLowerCase()}${nombre.slice(1)}` : doc.etiqueta
}

// Rol semántico → clase e ícono (el color nunca va solo: siempre hay etiqueta e ícono).
const ROL = {
  positivo: { clase: 'si', texto: 'ok', icono: UI.ok },
  informativo: { clase: 'info', texto: 'info', icono: UI.reloj },
  advertencia: { clase: 'aviso', texto: 'aviso', icono: UI.alerta },
  neutro: { clase: '', texto: '', icono: UI.doc },
}

export function filaParte(doc, parte, { grande = false, subidas = {}, estadoParte = null, accion = 'a' } = {}) {
  const k = `${doc.clave}:${parte.parte}`
  const s = subidas[k]
  const nombre = nombreParte(doc, parte)
  const titulo = nombre || doc.etiqueta
  const quien = nombreAccesible(doc, parte)
  const datos = `data-k="${esc(k)}" data-clave="${esc(doc.clave)}" data-parte="${parte.parte}"`
  const ev = estadoParte ? estadoParte(doc, parte) : null
  let estado = `<span class="estado">${UI.doc}</span>`
  let detalle = parte.subido ? `<small class="ok">Subido</small>` : `<small>${nombre ? 'Falta' : esc(ayudaDoc(doc))}</small>`
  let boton = ''
  let extra = ''
  // Renglón con un texto que hay que leer antes de actuar (rechazo o error, sólo en la candidatura):
  // el botón va debajo, al inicio del texto, y el nombre y el motivo usan el ancho completo (A10).
  let abajo = false
  if (parte.subido) estado = `<span class="estado si">${UI.ok}</span>`
  const btnSubir = (texto, etiqueta) =>
    `<md-filled-tonal-button class="chico" data-${accion}="subir" ${datos} aria-label="${etiqueta} ${esc(quien)}">${texto}</md-filled-tonal-button>`
  // Candidatura (P15): «Subir otra», con «Subir otra: {Documento, lado}» para el lector.
  const btnOtra = () => btnSubir('Subir otra', 'Subir otra:')
  // Candidatura, parte ya en revisión: reemplazarla es opcional, así que va como botón de TEXTO
  // (menos énfasis que «Subir» de lo que falta), con el mismo blanco de 48 px.
  // TEXTO POR APROBAR (provisional, revisión del tramo 3): «Volver a subir».
  const btnVolver = () =>
    `<md-text-button class="chico" data-${accion}="subir" ${datos} aria-label="Volver a subir: ${esc(quien)}">Volver a subir</md-text-button>`

  if (s && s.estado !== 'error') {
    const t = s.estado === 'preparando' ? (s.pdf ? 'Preparando…' : 'Preparando la foto…') : s.lenta ? TEXTO_LENTA : `Subiendo… ${Math.round((s.pct || 0) * 100)}%`
    detalle = `<small data-texto-subida="${esc(k)}">${t}</small>`
    extra = `<md-linear-progress data-progreso="${esc(k)}" aria-label="Subiendo ${esc(quien)}" ${s.estado === 'preparando' ? 'indeterminate' : `value="${s.pct || 0}"`}></md-linear-progress>`
  } else if (s && s.estado === 'error') {
    estado = `<span class="estado mal">${UI.alerta}</span>`
    // En la candidatura el error se anuncia una sola vez, por `avisa` (#anuncio): un `role="alert"`
    // aquí lo repetiría y, como la lista se repinta entera, volvería a sonar con cada repintado.
    detalle = `<small class="mal"${estadoParte ? '' : ' role="alert"'}>${esc(s.msg)}</small>`
    boton = s.prep
      ? `<md-filled-tonal-button class="chico" data-${accion}="reintentar" ${datos} aria-label="Reintentar ${esc(quien)}">Reintentar</md-filled-tonal-button>`
      : s.sinBoton
        ? ''
        : estadoParte
          ? btnOtra()
          : `<md-filled-tonal-button class="chico" data-${accion}="subir" ${datos} aria-label="Elegir otro archivo: ${esc(quien)}">Elegir otro</md-filled-tonal-button>`
    abajo = !!estadoParte && !!boton
  } else if (ev) {
    const r = ROL[ev.rol] || ROL.neutro
    estado = `<span class="estado ${r.clase}">${r.icono}</span>`
    detalle = `<small class="${r.texto}">${esc(ev.texto)}</small>`
    if (ev.boton === 'otra') boton = btnOtra()
    else if (ev.boton === 'volver') boton = btnVolver()
    else if (ev.boton === 'subir') boton = btnSubir('Subir', 'Subir')
    abajo = ev.rol === 'advertencia' && !!boton
  } else if (parte.subido) {
    boton = btnSubir('Cambiar', 'Cambiar')
  } else if (!grande) {
    boton = btnSubir('Subir', 'Subir')
  }
  const principal =
    grande && !parte.subido && !s
      ? `<md-filled-button class="ancho" data-${accion}="subir" ${datos} aria-label="Tomar foto: ${esc(quien)}">${UI.camara.replace('<svg', '<svg slot="icon"')}Tomar foto del ${esc((nombre || 'documento').toLowerCase())}</md-filled-button>`
      : ''
  // `.cuerpo` (texto y botón) se parte en dos renglones si el texto se quedaría con menos de su ancho
  // mínimo (letra grande, D2). Mientras sube, el renglón no se encoge: `min-height` con lo que medía (B2).
  const alto = s && s.estado !== 'error' && s.alto > 0 ? ` style="min-height:${s.alto}px"` : ''
  return `<div class="parte"${alto}><div class="fila${abajo ? ' abajo' : ''}">${estado}<div class="cuerpo"><div class="n">${esc(titulo)}${detalle}</div>${boton}</div></div>${extra}${principal}</div>`
}

export function tarjetaDoc(doc, { destacado = false, subidas = {}, estadoParte = null, accion = 'a' } = {}) {
  const partes = partesVisibles(doc)
  const doble = esDeDosLados(doc)
  const clase = `doc ${destacado ? 'destacado' : ''} ${doc.completo && !destacado ? 'listo' : ''}`
  const o = { subidas, estadoParte, accion }
  if (!doble && !destacado) return `<div class="${clase}">${filaParte(doc, partes[0], o)}</div>`
  return `<div class="${clase}">
    ${destacado ? `<span class="etiqueta">Obligatorio</span>` : ''}
    <div class="titulo-doc">${esc(doc.etiqueta)}<small>${esc(ayudaDoc(doc))}</small></div>
    ${partes.map((p, i) => (i ? '<div class="separador"></div>' : '') + filaParte(doc, p, { ...o, grande: destacado })).join('')}
  </div>`
}

// Sube con barra de avance, texto «Subiendo… N%» y, si la barra no se mueve en 30 s, el aviso
// de señal lenta (no que se colgó). `enviar(alAvanzar)` hace la petición; devuelve su promesa.
export async function subeConProgreso({ s, k, raiz, enviar }) {
  s.ultimo = Date.now()
  const vigia = setInterval(() => {
    if (s.estado !== 'subiendo' || s.lenta || Date.now() - s.ultimo < 30000) return
    s.lenta = true
    const txt = raiz.querySelector(`[data-texto-subida="${k}"]`)
    if (txt) txt.textContent = TEXTO_LENTA
  }, 5000)
  try {
    return await enviar((p) => {
      if (p > s.pct) s.ultimo = Date.now()
      s.pct = p
      s.lenta = false
      const barraP = raiz.querySelector(`[data-progreso="${k}"]`)
      if (barraP) barraP.value = p
      const txt = raiz.querySelector(`[data-texto-subida="${k}"]`)
      if (txt) txt.textContent = `Subiendo… ${Math.round(p * 100)}%`
    })
  } finally {
    clearInterval(vigia)
  }
}

export function mensajeSubida(e) {
  if (e && e.code === 'MUY_GRANDE') return 'Este archivo pesa más de 10 MB. Toma una foto nueva o elige otro archivo.'
  if (e && (e.code === 'NO_SE_LEE' || e.code === 'TIPO')) return 'No pudimos leer este archivo. Toma una foto nueva o elige un PDF.'
  if (!e || e.status === undefined) return 'No se pudo subir. Intenta de nuevo.'
  if (e.status === 0) return 'Se cortó la conexión. Toca «Reintentar».'
  if (e.status === 413 || e.code === 'FILE_UPLOAD_ERROR') return 'Este archivo pesa más de 10 MB o no se pudo recibir. Toma una foto nueva o elige otro archivo.'
  // El servidor dice cuál de sus dos reglas fue (tope de archivos o documento que no recibe).
  if (e.code === 'BUSINESS_RULE_VIOLATION') return e.message && !/^HTTP /.test(e.message) ? e.message : 'Por ahora no podemos recibir este documento. Intenta más tarde.'
  if (e.status === 415 || e.status === 400) return 'Este archivo no se puede usar. Sube una foto o un PDF.'
  if (e.status === 429) return 'Hay mucha gente subiendo archivos ahora. Espera un minuto y toca «Reintentar».'
  if (e.status === 404) return 'Tu postulación no se encontró. Entra de nuevo en «Ya me postulé».'
  return 'No se pudo subir. Toca «Reintentar».'
}

export function avisa(texto) {
  const anuncio = document.getElementById('anuncio')
  if (!anuncio) return
  anuncio.textContent = ''
  setTimeout(() => {
    anuncio.textContent = texto
  }, 50)
}
