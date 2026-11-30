// Empleos GAINCO · página pública de postulación.
//
// Fuente de verdad de pantallas, orden y textos: el prototipo aprobado por el dueño
// (Suite/.agent-workspace/empleos-publico/PROTOTIPO.html), con los cambios del contrato
// (CONTRATO.md) y de la revisión de UX (REVISION-UX.md §3, ARREGLOS-CONTRATO.md): la casilla
// del aviso va en el paso del nombre, «No veo mi puesto» tiene un paso propio para puesto y
// ciudad, la lista de documentos se pinta desde lo que devuelve el servidor.
//
// Navegación: cada pantalla y cada paso es una entrada del historial (estado en
// `history.state`), así que el gesto atrás de Android retrocede un paso y no saca del
// sitio. La dirección dice dónde está: `/vacante/<slug>` en el detalle de una vacante y en los
// pasos de su postulación, `/` en todo lo demás (`rutaDe()`; slug de `slug.js`, el mismo que usa
// `server.js` para la vista previa al compartir). `pinta()` es la ÚNICA que decide qué se ve, a partir de `S`; si la vista que
// pinta no es la de la entrada (p. ej. se pidió documentos sin postulación), corrige la
// entrada con `replaceState`. Las entradas de una carga anterior de la página no se aceptan.

import { api } from './api.js'
import { slugsDe, resuelveSlug, slugDeRuta, rutaVacante } from './slug.js'
import { token as tokenGuardado, borrador, camara } from './almacen.js'
import { preparaArchivo, esPdf } from './archivos.js'
import { tarjetaDoc as tarjetaDocP, mensajeSubida, subeConProgreso, TEXTO_LENTA } from './papeleria.js'
import { iconoDePuesto } from './iconos/index.js'
import { ISOTIPO, UI, DIBUJOS } from './ui-iconos.js'
import {
  esc, fechaLarga, pesos, PERIODO, EN_PERIODO, limpiaTelefono, telefonoBonito, problemaTelefono,
  fechaValida, fechaIso, edadAproximada, MESES, turnoTexto,
} from './formato.js'

const CONTACTO = import.meta.env.VITE_CONTACT_WHATSAPP || ''
const CIUDADES = ['Monterrey', 'Saltillo', 'Monclova']
const TIEMPOS = [
  ['menos_1', 'Menos de 1 año'],
  ['1_3', 'De 1 a 3 años'],
  ['3_mas', 'Más de 3 años'],
]
const EXPERIENCIA = [['sin_experiencia', 'No tengo experiencia'], ...TIEMPOS]
// Con vacante son 7 pasos; «No veo mi puesto» agrega el de puesto y ciudad al principio
// (un tema por pantalla) y son 8. El contador «Paso N de M» sale de esta lista.
const PASOS_VACANTE = ['nombre', 'telefono', 'nacimiento', 'empresas', 'experiencia', 'documentos', 'enviar']
const PASOS_LIBRE = ['puesto', ...PASOS_VACANTE]
const listaPasos = (vacId) => (vacId ? PASOS_VACANTE : PASOS_LIBRE)
const pasos = () => listaPasos(S.vacId)
const P = (nombre) => pasos().indexOf(nombre)
// Topes del servidor (`empleos.schema.js`): el sitio no deja escribir más.
const MAX = { nombre: 200, puesto: 120, empresa: 120, empresas: 10, expTexto: 2000 }
const OFRECE = [
  ['calendario', 'Pago semanal'],
  ['dinero', 'Sin semana de fondo'],
  ['escudo', 'Prestaciones de ley'],
  ['camion', 'Bono de transporte'],
]
// Id de esta carga de la página: una entrada del historial de otra carga no se acepta.
const CARGA = Date.now().toString(36) + Math.random().toString(36).slice(2, 7)

const T = {
  porSeguridad: 'Por seguridad, vuelve a entrar con tu teléfono y tu fecha de nacimiento.',
  camara: 'Tu teléfono cerró la página al abrir la cámara y la foto no llegó. Prueba con «Galería»: toma la foto con la cámara normal y luego elígela.',
  lenta: TEXTO_LENTA,
  solicitudFalta: 'Sube tu solicitud de empleo: los dos lados o un PDF.',
}

const datosVacios = () => ({
  puestoLibre: '', ciudad: '', nombre: '', acepto: false, tel: '',
  dia: '', mes: '', anio: '', empresas: [], empTmp: '', empTiempo: 'menos_1',
  primerEmpleo: false, exp: '', expTexto: '',
})

const S = {
  v: 'cargando',
  vacId: null,
  paso: 0,
  idx: 0,
  hoja: false, // hoja inferior abierta: false | 'aviso' | 'compartir'
  vacantes: [],
  slugs: new Map(), // id de vacante → slug canónico (slug.js)
  slugPedido: null, // slug de la dirección con la que se abrió la página, hasta que lleguen las vacantes
  vacPedida: null, // id de la vacante de esa dirección, ya resuelta, mientras no se haya abierto
  noDisponible: false, // se abrió /vacante/<slug> de una vacante que ya no está publicada
  vacantesListas: false,
  abiertas: true,
  avisoVersion: '2026-11-30',
  caido: false,
  errCarga: null,
  d: datosVacios(),
  token: tokenGuardado.leer(),
  tokenPropio: false, // el token es de quien está usando la página (lo creó o lo confirmó aquí)
  quienOk: false, // ya contestó «¿Eres …?» (o acaba de entrar con sus datos)
  quien: null, // { nombre, origen: 'borrador' | 'token' }
  post: null, // forma del GET /postulaciones/:token
  cargandoPost: false,
  errPost: null,
  err: null, // { texto, campo?, red?, accion?: { etiqueta, a, paso? } }
  ocupado: false,
  honeypot: '',
  subidas: {}, // 'CLAVE:parte' → { estado: 'preparando'|'subiendo'|'error', pct, msg, prep, pdf, lenta }
  enviada: false,
  dActivo: false, // S.d es el borrador de quien usa la página (no uno vacío por cargar)
  avisoSegundo: false, // el alta cayó en una postulación ya enviada (un puesto por teléfono)
  pausaEnCaptura: false,
  corrige: null, // { paso, volver, cuerpo, roto } — corrigiendo un dato desde «Revisa» o desde un error
  alLlegar: null, // qué hacer al llegar a la entrada del historial pedida con history.go
  focoDoc: null, // parte de documento que tocó por última vez (para devolverle el foco)
}

const app = document.getElementById('app')
const archivoInput = document.getElementById('archivo')
const anuncio = document.getElementById('anuncio')
let pendienteSubida = null
let camInicial = null // marca de «abrí la cámara» leída al arrancar (luego se borra)

const vacante = () => S.vacantes.find((v) => v.id === S.vacId) || null
const nombreVacante = (v) => v.titulo || v.puesto
const puestoTexto = () => {
  const v = vacante()
  const t = v ? nombreVacante(v) : S.d.puestoLibre.trim()
  if (!t) return 'el puesto'
  // A media oración va en minúscula («como soldador pailero»), salvo siglas («CNC»).
  return /^[A-ZÁÉÍÓÚÑ][a-záéíóúñü]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t
}
const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || ''
// El sueldo se publica SIEMPRE como aproximado y atado a la semana completa (decisión del dueño,
// 2026-11-30): ni «desde» ni cifra cerrada, que se leen como promesa de un mínimo. `sueldo_desde`
// del servidor ya no cambia el texto.
const sueldoTexto = (v) => `Alrededor de ${pesos(v.sueldo_semanal_neto)} libres por semana completa`
const sueldoFila = (v) => `Alrededor de ${pesos(v.sueldo_semanal_neto)}<small>libres por semana completa</small>`
const lugar = (v, extra) => [v.planta, v.ciudad, extra].filter(Boolean).join(' · ')

// Lo que se comparte de una vacante: el título es el mismo de la vista previa (server.js).
function datosCompartir(v) {
  const slug = S.slugs.get(v.id)
  const url = location.origin + (slug ? rutaVacante(slug) : '/')
  const puesto = nombreVacante(v)
  const donde = [v.planta, v.ciudad].filter(Boolean).join(', ')
  return {
    title: `${[puesto, v.planta, v.ciudad].filter(Boolean).join(' · ')} | Empleos GAINCO`,
    text: `${puesto}${donde ? ` en ${donde}` : ''}. Postúlate aquí:`,
    url,
  }
}
// ======================= Historial =======================

function estadoActual() {
  return { gx: 1, carga: CARGA, v: S.v, vacId: S.vacId, paso: S.paso, idx: S.idx, hoja: S.hoja }
}

// La dirección de la vista actual. Mientras cargan las vacantes (o si el servidor no contestó)
// se conserva la de la vacante pedida, para que recargar o «Intentar de nuevo» la siga abriendo.
function rutaDe() {
  if ((S.v === 'detalle' || S.v === 'paso') && S.vacId && S.slugs.has(S.vacId)) return rutaVacante(S.slugs.get(S.vacId))
  if ((S.v === 'cargando' || S.v === 'pausa') && S.slugPedido) return rutaVacante(S.slugPedido)
  return '/'
}
// Se conservan la consulta y el fragmento: si llega un `#d=` a una pestaña donde el sitio ya corría,
// el `popstate` de ese salto llega antes que el `hashchange` que recarga (main.js) y no debe borrarlo.
const urlDe = () => rutaDe() + location.search + location.hash

function ir(v, extra = {}) {
  Object.assign(S, { v, err: null, ocupado: false, noDisponible: false }, extra)
  S.idx += 1
  S.hoja = false
  history.pushState(estadoActual(), '', urlDe())
  persiste()
  pinta(true)
}

function reemplaza(v, extra = {}) {
  Object.assign(S, { v, err: null, ocupado: false }, extra)
  history.replaceState(estadoActual(), '', urlDe())
  persiste()
  pinta(true)
}

function regresar() {
  if (S.idx > 0) history.back()
  else reemplaza('inicio')
}

function irInicio() {
  if (S.idx > 0) history.go(-S.idx)
  else reemplaza('inicio')
}

// Va a otra entrada YA existente del historial (hacia atrás o hacia adelante) y, al llegar,
// corre `alLlegar` en lugar de pintar. Si el camino hacia adelante ya no existe (se abrió la
// hoja del aviso, que apila una entrada), se apila la entrada destino.
function vuelveA(paso, alLlegar = null, roto = false) {
  const n = paso - S.paso
  if (!n) {
    if (alLlegar) alLlegar()
    else pinta(true)
    return
  }
  if (n > 0 && roto) {
    if (alLlegar) alLlegar()
    else ir('paso', { paso })
    return
  }
  S.alLlegar = alLlegar
  history.go(n)
}

window.addEventListener('popstate', (e) => {
  if (window.__empleosCandidatura) return // la vista de candidatura (candidatura.js) no usa el historial
  const st = e.state
  if (!st || !st.gx || st.carga !== CARGA) {
    // Entrada de una carga anterior (o ajena): se trata como el inicio y se sigue hacia atrás,
    // para que «atrás» desde el inicio salga del sitio en vez de revivir pasos viejos.
    cierraHoja(false)
    reemplaza(S.abiertas ? 'inicio' : 'pausa', { idx: 0, vacId: null, corrige: null })
    if (st && st.gx) history.back()
    return
  }
  // Abrir o cerrar la hoja del aviso no repinta la pantalla de abajo (no salta el scroll).
  const misma = st.v === S.v && st.paso === S.paso && st.vacId === S.vacId
  if (misma && S.hoja && !st.hoja) {
    S.hoja = false
    cierraHoja(true)
    return
  }
  if (misma && !S.hoja && st.hoja) {
    S.hoja = st.hoja === 'compartir' ? 'compartir' : 'aviso'
    abreHoja()
    return
  }
  guarda()
  Object.assign(S, { v: st.v, vacId: st.vacId, paso: st.paso, idx: st.idx, hoja: st.hoja ? (st.hoja === 'compartir' ? 'compartir' : 'aviso') : false, err: null, ocupado: false, noDisponible: false })
  if (S.corrige && !(st.v === 'paso' && st.paso === S.corrige.paso)) S.corrige = null
  persiste()
  const cb = S.alLlegar
  S.alLlegar = null
  if (cb) cb()
  else pinta(!st.hoja)
})

// ======================= Borrador =======================

function persiste() {
  if (S.enviada) return
  const enFlujo = S.v === 'paso'
  const b = borrador.leer()
  // Fuera del formulario sólo se reescribe el borrador si S.d ya es el de quien lo llena: en
  // «¿Eres …?» o cargando, S.d todavía está vacío y pisaría lo guardado.
  if (!enFlujo && (!b || !S.dActivo)) return
  if (enFlujo) S.dActivo = true
  const paso = enFlujo ? S.paso : b ? b.paso : 0
  const pasoNombre = enFlujo ? pasos()[S.paso] : b ? b.pasoNombre : undefined
  borrador.guardar({ d: S.d, vacId: S.vacId, paso, pasoNombre, v: enFlujo ? 'paso' : b ? b.v : 'paso' })
}

let reloj = null
function persisteLuego() {
  clearTimeout(reloj)
  reloj = setTimeout(persiste, 300)
}

// Lee lo que haya en pantalla hacia S.d. Se llama en cada tecla y antes de navegar.
function guarda() {
  const g = (id) => document.getElementById(id)
  const d = S.d
  if (g('f-puesto')) d.puestoLibre = g('f-puesto').value
  if (g('f-nombre')) d.nombre = g('f-nombre').value
  if (g('f-acepto')) d.acepto = g('f-acepto').checked
  if (g('f-website')) S.honeypot = g('f-website').value
  if (g('f-tel')) d.tel = g('f-tel').value
  if (g('f-dia')) d.dia = g('f-dia').value
  if (g('f-mes')) d.mes = g('f-mes').value
  if (g('f-anio')) d.anio = g('f-anio').value
  if (g('f-emp')) d.empTmp = g('f-emp').value
  if (g('f-emp-t')) d.empTiempo = g('f-emp-t').value || 'menos_1'
  if (g('f-exp-t')) d.expTexto = g('f-exp-t').value
}

// Paso guardado → índice de la lista de pasos de ese borrador. Los borradores de antes del
// paso propio de «No veo mi puesto» guardaban sólo el número: ahí todo se corre uno.
function pasoDeBorrador(b) {
  const lista = listaPasos(b.vacId)
  let i
  if (b.pasoNombre && lista.includes(b.pasoNombre)) i = lista.indexOf(b.pasoNombre)
  else {
    i = Number(b.paso) || 0
    if (!b.vacId && i > 0) i += 1
  }
  return Math.max(0, Math.min(i, lista.length - 1))
}

// ======================= Piezas =======================

function barra(titulo) {
  if (!titulo) {
    return `<header class="barra"><div class="marca">${ISOTIPO}<span>GAINCO Empleos</span></div></header>`
  }
  return `<header class="barra">
    <md-icon-button data-a="atras" aria-label="Regresar">${UI.atras}</md-icon-button>
    <div class="titulo">${esc(titulo)}</div></header>`
}

// Campos de texto: su error va pegado al campo (`error-text` de M3), no abajo.
const CAMPOS_TEXTO = { puesto: 'f-puesto', nombre: 'f-nombre', tel: 'f-tel', emp: 'f-emp', expTexto: 'f-exp-t' }
const errEnCampo = () => {
  if (!S.err || !S.err.campo) return null
  if (S.v === 'regreso') return S.err.campo === 'tel' ? document.getElementById('r-tel') : null
  return CAMPOS_TEXTO[S.err.campo] ? document.getElementById(CAMPOS_TEXTO[S.err.campo]) : null
}

function errorHtml(campoEnPantalla) {
  if (!S.err) return ''
  if (campoEnPantalla) return ''
  const a = S.err.accion
  const boton = a
    ? `<md-text-button data-a="${esc(a.a)}" ${a.paso ? `data-paso="${esc(a.paso)}"` : ''}>${esc(a.etiqueta)}</md-text-button>`
    : ''
  return `<div class="error" role="alert" id="error"><div class="linea">${UI.alerta}<span>${esc(S.err.texto)}</span></div>${boton}</div>`
}

function proceso(hecho, probeta) {
  const p = [
    ['telefono', 'Te postulas aquí', 'Mandas tus datos y tu solicitud desde tu teléfono.'],
    ['edificio', 'Te citamos en la oficina', 'Revisamos tus datos y te llamamos para que lleves tu papelería.'],
    ['casco', 'Tomas el curso de seguridad', probeta ? 'Te decimos qué día te toca. También haces probeta: te damos la fecha cuando validemos tu postulación.' : 'Te decimos qué día te toca.'],
    ['contrato', 'Te contratamos', 'Al aprobar el curso, formalizamos tu contratación.'],
  ]
  return `<ol class="pasos">${p
    .map((x, i) => {
      const ya = hecho && i === 0
      return `<li><span class="num ${ya ? 'ya' : ''}" aria-hidden="true">${ya ? UI.ok : i + 1}</span>
        <span class="pi">${DIBUJOS[x[0]]}</span>
        <span class="tx"><b>${ya ? '<span class="oculto-visual">Hecho: </span>' : ''}${x[1]}</b><small>${x[2]}</small></span></li>`
    })
    .join('')}</ol>`
}

function icono(v, grande) {
  const url = v ? iconoDePuesto(v.icono, v.puesto) : iconoDePuesto('otro', '')
  return `<span class="icono ${grande ? 'grande' : ''}"><img src="${url}" alt="" width="46" height="46"></span>`
}

// Las opciones de la fecha (31 + 12 + 60) se crean al tocar cada lista, no al pintar el paso:
// en un teléfono de gama baja construirlas todas juntas pasaba de 200 ms. Mientras tanto sólo
// existe la opción elegida, que es lo que el campo muestra.
const OPCIONES_FECHA = {
  dia: () => Array.from({ length: 31 }, (_, i) => [String(i + 1), String(i + 1)]),
  mes: () => MESES.map((m, i) => [String(i + 1), m[0].toUpperCase() + m.slice(1)]),
  anio: () => {
    const hoy = new Date().getFullYear() // sólo para la lista de opciones
    return Array.from({ length: 60 }, (_, i) => String(hoy - 16 - i)).map((a) => [a, a])
  },
}
const opcionHtml = ([valor, texto], sel) =>
  `<md-select-option value="${valor}" ${String(sel) === valor ? 'selected' : ''}><div slot="headline">${texto}</div></md-select-option>`

function opcionesFecha(tipo, sel, todas) {
  const lista = OPCIONES_FECHA[tipo]()
  return (todas ? lista : lista.filter((o) => String(sel) === o[0])).map((o) => opcionHtml(o, sel)).join('')
}

function llenaOpciones(select) {
  const tipo = select.dataset.lazy
  if (!tipo) return
  delete select.dataset.lazy
  select.innerHTML = opcionesFecha(tipo, select.value, true)
}

function campoFecha(pre, d, errCampo) {
  const e = (c) => (errCampo === 'fecha' && !d[c] ? 'error' : '')
  return `<div class="fecha">
    <md-outlined-select id="${pre}-dia" data-lazy="dia" label="Día" ${e('dia')}>${opcionesFecha('dia', d.dia)}</md-outlined-select>
    <md-outlined-select id="${pre}-mes" data-lazy="mes" label="Mes" ${e('mes')}>${opcionesFecha('mes', d.mes)}</md-outlined-select>
    <md-outlined-select id="${pre}-anio" data-lazy="anio" class="anio" label="Año" ${e('anio')}>${opcionesFecha('anio', d.anio)}</md-outlined-select>
  </div>`
}

function opcionesRadio(nombre, opciones, elegida, etiquetadoPor, invalido) {
  return `<div class="opciones ${invalido ? 'error' : ''}" role="radiogroup" aria-labelledby="${etiquetadoPor}" ${invalido ? 'aria-invalid="true"' : ''}>${opciones
    .map(([valor, texto]) => {
      const id = `r-${nombre}-${valor}`
      const si = elegida === valor
      return `<label class="opcion ${si ? 'elegida' : ''}" for="${id}">
        <md-radio id="${id}" name="${nombre}" value="${esc(valor)}" ${si ? 'checked' : ''}></md-radio><span>${esc(texto)}</span></label>`
    })
    .join('')}</div>`
}

// Atributos de error de un campo de texto: rojo y el mensaje pegado debajo (M3 `error-text`).
function errAttr(campo) {
  if (!S.err || S.err.campo !== campo) return ''
  return `error error-text="${esc(S.err.texto)}"`
}

// ======================= Documentos =======================

const solicitud = () => (S.post ? S.post.documentos.find((x) => x.obligatorio) : null)
const faltan = () => (S.post ? S.post.documentos.filter((x) => !x.completo).length : 0)
const subiendoAlgo = () => Object.values(S.subidas).some((s) => s.estado !== 'error')

// Las piezas de la tarjeta viven en `papeleria.js` (las usa también la vista de candidatura).
const tarjetaDoc = (doc, destacado) => tarjetaDocP(doc, { destacado, subidas: S.subidas })

function listaDocs() {
  if (!S.post) return ''
  const sol = solicitud()
  const otros = S.post.documentos.filter((x) => x !== sol)
  // Bajo la solicitud: qué es y, mientras falte, que lo hecho ya quedó guardado
  // (textos aprobados por el dueño, ARREGLOS-CONTRATO.md §3).
  const ayudaSol = sol
    ? `<p class="ayuda">Es la hoja de solicitud de empleo que venden en las papelerías. Llénala a mano y tómale foto.</p>
      ${!sol.completo ? `<p class="nota">¿No la tienes a la mano? Ya guardamos tus datos. Cuando la tengas, entra a esta página y toca «Ya me postulé».</p>` : ''}`
    : ''
  return `${sol ? tarjetaDoc(sol, true) + ayudaSol : ''}
    ${otros.length ? `<h2>Otros documentos</h2><p class="sub">Sube los que tengas a la mano. Los demás, después.</p>` : ''}
    ${otros.map((x) => tarjetaDoc(x, false)).join('')}`
}

// ======================= Vistas =======================

const botonWhatsapp = (clase = 'md-filled-button class="whatsapp ancho"') => {
  if (!CONTACTO) return ''
  const tag = clase.split(' ')[0]
  return `<${clase} href="https://wa.me/${CONTACTO.replace(/\D/g, '')}" target="_blank" rel="noopener">${UI.whatsapp.replace('<svg', '<svg slot="icon"')}Escríbenos por WhatsApp</${tag}>`
}

function tarjetasVacantes() {
  if (!S.vacantesListas) {
    return `<div class="cargando chico"><md-circular-progress indeterminate aria-label="Cargando"></md-circular-progress><p>Cargando vacantes…</p></div>`
  }
  const tarjetas = S.vacantes
    .map(
      (v) => `<button type="button" class="tarjeta" data-a="ver" data-id="${esc(v.id)}"><md-ripple></md-ripple>${icono(v)}
      <span class="cuerpo"><span class="puesto">${esc(nombreVacante(v))}</span><span class="lugar">${esc(lugar(v, turnoTexto(v.turno)))}</span></span>
      <span class="flecha">${UI.siguiente}</span>
      ${v.sueldo_semanal_neto != null ? `<span class="pago">${sueldoTexto(v)}</span>` : ''}</button>`,
    )
    .join('')
  return `${S.vacantes.length ? tarjetas : `<p class="nota">Hoy no hay vacantes publicadas. Déjanos tus datos y te llamamos cuando haya una.</p>`}
    <button type="button" class="tarjeta" data-a="libre"><md-ripple></md-ripple>${icono(null)}<span class="cuerpo"><span class="puesto">No veo mi puesto</span><span class="lugar">Déjanos tus datos y te llamamos cuando haya uno.</span></span><span class="flecha">${UI.siguiente}</span></button>`
}

const V = {
  cargando: () => ({
    html: `${barra()}<main class="contenido"><div class="cargando"><md-circular-progress indeterminate aria-label="Cargando"></md-circular-progress><p>Cargando vacantes…</p></div></main>`,
  }),

  pausa: () => {
    const wa = botonWhatsapp()
    if (S.caido) {
      const reintento = S.ocupado
        ? `<md-filled-button disabled><md-circular-progress slot="icon" indeterminate aria-label="Cargando"></md-circular-progress>Intentar de nuevo</md-filled-button>`
        : `<md-filled-button data-a="recargar">${UI.reintentar.replace('<svg', '<svg slot="icon"')}Intentar de nuevo</md-filled-button>`
      return {
        html: `${barra()}<main class="contenido centro">
          <img class="logo-pausa" src="/logo-gainco-color.svg" alt="GAINCO" width="180" height="39">
          <span class="circulo">${UI.alerta}</span>
          <h1 tabindex="-1">No pudimos cargar las vacantes</h1>
          <p class="sub">Puede ser la señal de tu teléfono o una falla de nuestro lado. Lo que ya hayas escrito no se pierde.</p>
          ${CONTACTO ? `<p class="sub">Si sigue sin abrir, escríbenos y te ayudamos.</p>` : ''}
          ${errorHtml()}
        </main>
        <div class="pie">${reintento}${botonWhatsapp('md-filled-tonal-button class="ancho"')}</div>`,
      }
    }
    // «Ya me postulé» sólo si hay algo a qué entrar: quien apenas iba llenando no tiene postulación.
    const yaMePostule = !S.pausaEnCaptura || S.token ? `<md-filled-tonal-button data-a="regreso">Ya me postulé: subir documentos</md-filled-tonal-button>` : ''
    return {
      html: `${barra()}<main class="contenido centro">
        <img class="logo-pausa" src="/logo-gainco-color.svg" alt="GAINCO" width="180" height="39">
        <span class="circulo">${UI.reloj}</span>
        <h1 tabindex="-1">Por el momento no estamos recibiendo postulaciones</h1>
        <p class="sub">Gracias por tu interés en GAINCO. Estamos haciendo una pausa en la recepción de nuevas postulaciones. Vuelve pronto${CONTACTO ? ' o escríbenos por WhatsApp si tienes dudas' : ''}.</p>
        ${S.pausaEnCaptura ? `<p class="nota">Guardamos lo que escribiste en este teléfono. Cuando volvamos a abrir, sigues donde te quedaste.</p>` : ''}
      </main>
      <div class="pie">${wa}${yaMePostule}</div>`,
    }
  },

  // El encabezado se pinta en cuanto corre el JS; la lista llega después sin repintar el título.
  inicio: () => ({
    html: `${barra()}<main class="contenido">
        <div><h1 tabindex="-1">Trabajo en planta, con pago cada semana</h1><p class="sub" style="margin-top:8px">Elige un puesto y mándanos tus datos desde tu teléfono.</p></div>
        ${S.noDisponible ? `<p class="nota aviso" role="status">Esa vacante ya no está disponible.</p>` : ''}
        <md-filled-tonal-button class="ancho" data-a="regreso">Ya me postulé: subir documentos</md-filled-tonal-button>
        <h2>Vacantes de hoy</h2>
        <div class="vacantes" id="vacantes" ${S.vacantesListas ? '' : 'aria-busy="true"'}>${tarjetasVacantes()}</div>
      </main>`,
  }),

  detalle: () => {
    const v = vacante()
    const per = v.bonos_periodo || 'semana'
    const filas = []
    if (v.sueldo_semanal_neto != null) filas.push(['Sueldo', sueldoFila(v), 'dinero'])
    if (v.bono_transporte != null) {
      filas.push(['Bono de transporte', `${pesos(v.bono_transporte)} ${PERIODO[per]}<small>${esc(v.bono_transporte_condicion || `Si no faltas ${EN_PERIODO[per]}`)}</small>`])
    }
    if (v.bono_asistencia != null) {
      filas.push(['Bono de asistencia', `${pesos(v.bono_asistencia)} ${PERIODO[per]}${v.bono_asistencia_condicion ? `<small>${esc(v.bono_asistencia_condicion)}</small>` : ''}`])
    }
    if (v.turno) filas.push(['Turno', esc(turnoTexto(v.turno))])
    if (v.horario) filas.push(['Horario', esc(v.horario), v.horario.length > 28 ? 'largo' : ''])
    const vigente = fechaLarga(v.vigente_al)
    const linea =
      v.sueldo_semanal_neto != null
        ? `Es un aproximado, ya con IMSS e impuestos. Lo que recibes depende de los días que trabajes y de tus descuentos personales, como Infonavit o pensión.${vigente ? ` Vigente al ${vigente}.` : ''}`
        : vigente
          ? `Vigente al ${vigente}.`
          : ''
    return {
      html: `${barra('Vacante')}<main class="contenido">
        <div class="cabeza-vacante">${icono(v, true)}<div><h1 tabindex="-1">${esc(nombreVacante(v))}</h1><p class="sub">${esc(lugar(v))}</p></div></div>
        <md-text-button class="compartir" data-a="compartir">${UI.compartir.replace('<svg', '<svg slot="icon"')}Compartir</md-text-button>
        ${filas.length ? `<dl class="datos">${filas.map((f) => `<div class="${f[2] === 'largo' ? 'apilado' : ''}"><dt>${f[0]}</dt><dd class="${f[2] || ''}">${f[1]}</dd></div>`).join('')}</dl>` : ''}
        ${linea ? `<p class="ayuda" style="margin-top:-6px">${linea}</p>` : ''}
        ${v.requisitos && v.requisitos.length ? `<h2>Lo que necesitas</h2><ul class="lista">${v.requisitos.map((r) => `<li>${UI.ok}<span>${esc(r)}</span></li>`).join('')}</ul>` : ''}
        <h2>Lo que ofrecemos</h2><div class="ofrece">${OFRECE.map((o) => `<div>${DIBUJOS[o[0]]}<span>${o[1]}</span></div>`).join('')}</div>
        <h2>Cómo es el proceso para entrar</h2>${proceso(false, v.requiere_probeta)}
      </main><div class="pie"><md-filled-button data-a="empezar">Postularme</md-filled-button></div>`,
    }
  },

  paso: () => {
    const lista = pasos()
    const p = lista[S.paso]
    const d = S.d
    const ec = S.err && S.err.campo
    let c = ''
    if (p === 'puesto') {
      c = `<h1 tabindex="-1">¿Qué puesto buscas?</h1>
        <md-outlined-text-field id="f-puesto" label="Puesto" data-max="${MAX.puesto}" value="${esc(d.puestoLibre)}" ${errAttr('puesto')}></md-outlined-text-field>
        <div class="bloque"><p class="pregunta" id="q-ciudad">¿En qué ciudad quieres trabajar?</p>${opcionesRadio('ciudad', CIUDADES.map((x) => [x, x]), d.ciudad, 'q-ciudad', ec === 'ciudad')}</div>`
    }
    if (p === 'nombre') {
      c = `<h1 tabindex="-1">¿Cómo te llamas?</h1>
        <md-outlined-text-field id="f-nombre" label="Nombre completo" autocomplete="name" autocapitalize="words" data-cap="words" data-max="${MAX.nombre}" supporting-text="Como viene en tu INE." value="${esc(d.nombre)}" ${errAttr('nombre')}></md-outlined-text-field>
        <div class="trampa" aria-hidden="true"><label>No llenes este campo<input id="f-website" name="gx_no_llenar" tabindex="-1" autocomplete="off"></label></div>
        <div class="aviso-caja ${ec === 'acepto' ? 'error' : ''}">
          <label class="casilla"><md-checkbox id="f-acepto" touch-target="wrapper" ${d.acepto ? 'checked' : ''} aria-label="Acepto que GAINCO use mis datos para ofrecerme trabajo."></md-checkbox><span aria-hidden="true">Acepto que GAINCO use mis datos para ofrecerme trabajo.</span></label>
          <md-text-button data-a="aviso">Leer el aviso de privacidad</md-text-button>
        </div>`
    }
    if (p === 'telefono') {
      c = `<h1 tabindex="-1">¿A qué número te llamamos?</h1>
        <md-outlined-text-field id="f-tel" label="Teléfono celular" type="tel" inputmode="numeric" autocomplete="tel-national" supporting-text="Con este número podrás volver a entrar después." value="${esc(d.tel)}" ${errAttr('tel')}></md-outlined-text-field>`
    }
    if (p === 'nacimiento') {
      c = `<h1 tabindex="-1" id="q-fecha">¿Cuándo naciste?</h1>${campoFecha('f', d, ec)}`
    }
    if (p === 'empresas') {
      const lleno = d.empresas.length >= MAX.empresas
      c = `<h1 tabindex="-1">¿En qué empresas has trabajado?</h1><p class="sub">Empieza por la más reciente.</p>
        ${d.empresas
          .map(
            (x, i) => `<div class="empresa"><div class="e"><b>${esc(x.empresa)}</b><small>${esc((TIEMPOS.find((t) => t[0] === x.tiempo) || [])[1] || '')}</small></div>
            <md-text-button data-a="quitar" data-i="${i}" aria-label="Quitar ${esc(x.empresa)}">Quitar</md-text-button></div>`,
          )
          .join('')}
        ${d.primerEmpleo || lleno ? '' : `<md-outlined-text-field id="f-emp" label="Nombre de la empresa" data-max="${MAX.empresa}" value="${esc(d.empTmp)}" ${errAttr('emp')}></md-outlined-text-field>
          <md-outlined-select id="f-emp-t" label="¿Cuánto tiempo?">${TIEMPOS.map((t) => `<md-select-option value="${t[0]}" ${d.empTiempo === t[0] ? 'selected' : ''}><div slot="headline">${t[1]}</div></md-select-option>`).join('')}</md-outlined-select>
          <md-filled-tonal-button class="ancho" data-a="agregar">${UI.mas.replace('<svg', '<svg slot="icon"')}Agregar ${d.empresas.length ? 'otra ' : ''}empresa</md-filled-tonal-button>`}
        ${d.empresas.length ? '' : `<label class="casilla ${ec === 'emp' ? 'error' : ''}"><md-checkbox id="f-primer" touch-target="wrapper" ${d.primerEmpleo ? 'checked' : ''} aria-label="Este sería mi primer trabajo"></md-checkbox><span aria-hidden="true">Este sería mi primer trabajo</span></label>`}`
    }
    if (p === 'experiencia') {
      c = `<h1 tabindex="-1" id="q-exp">¿Cuánta experiencia tienes como ${esc(puestoTexto())}?</h1>
        ${opcionesRadio('exp', EXPERIENCIA, d.exp, 'q-exp', ec === 'exp')}
        <md-outlined-text-field id="f-exp-t" type="textarea" rows="4" data-max="${MAX.expTexto}" label="Cuéntanos qué sabes hacer" value="${esc(d.expTexto)}" ${errAttr('expTexto')}></md-outlined-text-field>`
    }
    if (p === 'documentos') {
      c = `<h1 tabindex="-1">Tus documentos</h1><p class="sub">Tómales foto con tu teléfono. Que se lean bien.</p><div class="docs" id="docs">${listaDocs()}</div>`
    }
    if (p === 'enviar') {
      const v = vacante()
      const exp = (EXPERIENCIA.find((x) => x[0] === d.exp) || [])[1] || ''
      const total = S.post ? S.post.documentos.length : 0
      // Un «Cambiar» por renglón: salta al paso y, al guardar, regresa aquí.
      const fila = (et, valor, paso, nombreAccion) =>
        `<div><div class="rv"><span class="dt">${et}</span><span class="dd">${valor}</span></div>${
          paso ? `<md-text-button data-a="cambiar" data-paso="${paso}" aria-label="Cambiar ${nombreAccion}">Cambiar</md-text-button>` : ''
        }</div>`
      c = `<h1 tabindex="-1">Revisa y envía</h1><div class="datos revisa">
        ${fila('Puesto', `${esc(v ? nombreVacante(v) : d.puestoLibre)}${v ? `<small>${esc(lugar(v))}</small>` : d.ciudad ? `<small>${esc(d.ciudad)}</small>` : ''}`, v ? null : 'puesto', 'puesto')}
        ${fila('Nombre', esc(d.nombre.trim()), 'nombre', 'nombre')}
        ${fila('Teléfono', esc(telefonoBonito(d.tel)), 'telefono', 'teléfono')}
        ${fila('Nacimiento', esc(fechaLarga(fechaIso(d.dia, d.mes, d.anio))), 'nacimiento', 'fecha de nacimiento')}
        ${fila('Empresas', d.primerEmpleo ? 'Primer trabajo' : esc(d.empresas.map((x) => x.empresa).join(', ')), 'empresas', 'empresas')}
        ${fila('Experiencia', esc(exp), 'experiencia', 'experiencia')}
        ${fila('Documentos', `${total - faltan()} de ${total}`, 'documentos', 'documentos')}</div>
        <p class="ayuda">Si algo está mal, toca «Cambiar» junto a ese dato.</p>`
    }
    const v = vacante()
    const titulo = v ? `${nombreVacante(v)} · ${[v.planta, v.ciudad].filter(Boolean).join(' ')}` : 'Tu postulación'
    const ultimo = p === 'enviar'
    const corrigiendo = S.corrige && S.corrige.paso === S.paso && S.corrige.volver === P('enviar')
    // Sin la solicitud no se puede seguir: el botón no promete «subo el resto después».
    let etiqueta = ultimo
      ? 'Enviar mi postulación'
      : corrigiendo
        ? 'Guardar y volver a revisar'
        : p === 'documentos' && faltan() && S.post && S.post.solicitud_completa
          ? 'Seguir, subo el resto después'
          : 'Siguiente'
    if (S.ocupado) etiqueta = ultimo ? 'Enviando…' : 'Guardando…'
    else if (S.err && S.err.red) etiqueta = 'Intentar de nuevo'
    const pct = (S.paso + 1) / lista.length
    const campoVisible = !!(ec && CAMPOS_TEXTO[ec] && c.includes(`id="${CAMPOS_TEXTO[ec]}"`))
    return {
      html: `${barra(titulo)}<div class="progreso"><md-linear-progress value="${pct}" aria-label="Paso ${S.paso + 1} de ${lista.length}"></md-linear-progress></div>
        <main class="contenido"><p class="paso-n">Paso ${S.paso + 1} de ${lista.length}</p>${c}${errorHtml(campoVisible)}</main>
        <div class="pie" id="pie"><md-filled-button data-a="siguiente" ${S.ocupado ? 'disabled' : ''}>${esc(etiqueta)}</md-filled-button></div>`,
    }
  },

  listo: () => {
    const n = faltan()
    const nombre = (S.post && S.post.nombre_pila) || primerNombre(S.d.nombre)
    const tel = limpiaTelefono(S.d.tel)
    const v = vacante()
    return {
      html: `${barra()}<main class="contenido centro">
        <span class="palomota">${UI.ok}</span>
        <h1 tabindex="-1">Listo${nombre ? `, ${esc(nombre)}` : ''}. Recibimos tus datos.</h1>
        <p class="sub">${tel.length === 10 ? `Recursos Humanos te va a llamar al <b class="nowrap">${esc(telefonoBonito(tel))}</b>.` : 'Recursos Humanos te va a llamar.'}</p>
        ${n ? `<p class="nota">Te faltan <b>${n} ${n === 1 ? 'documento' : 'documentos'}</b>. Puedes subirlos cuando los tengas: entra a esta misma página y toca «Ya me postulé».</p>` : `<p class="nota">Ya tenemos todos tus documentos.</p>`}
        <div class="izq"><h2>Lo que sigue</h2>${proceso(true, v && v.requiere_probeta)}</div>
      </main><div class="pie">${n ? `<md-filled-button data-a="mios">Subir documentos ahora</md-filled-button>` : `<md-filled-button data-a="terminar">Terminar</md-filled-button>`}</div>`,
    }
  },

  regreso: () => {
    const campoVisible = !!(S.err && S.err.campo === 'tel')
    return {
      html: `${barra('Ya me postulé')}<main class="contenido">
      <h1 tabindex="-1">Entra con tus datos</h1><p class="sub">Los mismos que pusiste al postularte.</p>
      <md-outlined-text-field id="r-tel" label="Teléfono celular" type="tel" inputmode="numeric" autocomplete="tel-national" value="${esc(S.d.tel)}" ${errAttr('tel')}></md-outlined-text-field>
      <div class="bloque"><p class="pregunta" id="q-rfecha">Fecha en que naciste</p>${campoFecha('r', S.d, S.err && S.err.campo)}</div>
      ${errorHtml(campoVisible)}</main>
      <div class="pie"><md-filled-button data-a="entrar" ${S.ocupado ? 'disabled' : ''}>${S.ocupado ? 'Entrando…' : S.err && S.err.red ? 'Intentar de nuevo' : 'Entrar'}</md-filled-button></div>`,
    }
  },

  // Teléfono compartido: antes de mostrar los datos de alguien, se pregunta si es esa persona.
  quien: () => ({
    html: `${barra()}<main class="contenido centro">
      <span class="circulo">${UI.doc}</span>
      <h1 tabindex="-1">¿Eres ${esc(S.quien ? S.quien.nombre : '')}?</h1>
      </main>
      <div class="pie"><md-filled-button data-a="soy-yo">Sí, seguir</md-filled-button><md-filled-tonal-button data-a="otra-persona">Soy otra persona</md-filled-tonal-button></div>`,
  }),

  mios: () => {
    if (!S.post) {
      const cuerpo = S.errPost
        ? `<div class="error" role="alert"><div class="linea">${UI.alerta}<span>${esc(S.errPost)}</span></div></div>`
        : `<div class="cargando"><md-circular-progress indeterminate aria-label="Cargando"></md-circular-progress><p>Buscando tu postulación…</p></div>`
      return {
        html: `${barra('Mis documentos')}<main class="contenido">${cuerpo}</main>
          ${S.errPost ? `<div class="pie"><md-filled-button data-a="cargar-post">Intentar de nuevo</md-filled-button></div>` : ''}`,
      }
    }
    const n = faltan()
    const enviada = S.post.enviada
    const solOk = S.post.solicitud_completa
    let pie
    if (!enviada) {
      pie = `<md-filled-button data-a="enviar-mios" ${S.ocupado ? 'disabled' : ''}>${S.ocupado ? 'Enviando…' : 'Enviar mi postulación'}</md-filled-button>`
    } else {
      pie = `<md-${n ? 'filled-tonal' : 'filled'}-button data-a="terminar">Terminar</md-${n ? 'filled-tonal' : 'filled'}-button>`
    }
    // Sin enviar, el título es el paso que falta; «te va a llamar» sólo cuando ya se envió.
    let titulo = n ? `Te ${n === 1 ? 'falta 1 documento' : `faltan ${n} documentos`}` : 'Ya tenemos todo'
    if (!enviada && solOk) titulo = 'Falta un paso: enviar tu postulación'
    const sub = n ? 'Sube los que tengas. Se guardan solos.' : enviada ? 'Gracias. Recursos Humanos te va a llamar.' : ''
    const de = S.post.nombre_pila ? `Postulación de ${S.post.nombre_pila}${S.post.puesto ? ` · ${S.post.puesto}` : ''}` : ''
    const segundo = S.avisoSegundo
      ? `<p class="nota aviso">${S.post.puesto ? `Ya te habías postulado para ${esc(S.post.puesto)}.` : 'Ya te habías postulado.'} Con este teléfono sólo se puede una postulación.</p>`
      : ''
    return {
      html: `${barra('Mis documentos')}<main class="contenido">
        ${segundo}
        ${de ? `<p class="paso-n">${esc(de)}</p>` : ''}
        <h1 tabindex="-1">${titulo}</h1>
        ${sub ? `<p class="sub">${sub}</p>` : ''}
        ${!enviada && !solOk ? `<p class="nota aviso">Tu postulación todavía no está enviada. Cuando subas tu solicitud de empleo, toca «Enviar mi postulación».</p>` : ''}
        <div class="docs" id="docs">${listaDocs()}</div>${errorHtml()}</main>
        <div class="pie" id="pie">${pie}</div>`,
    }
  },
}

function hojaAviso() {
  return `<div class="hoja" data-a="cerrar-fondo" data-hoja="aviso"><div class="panel" role="dialog" aria-modal="true" aria-labelledby="t-aviso" tabindex="-1">
    <span class="agarradera" aria-hidden="true"></span>
    <h2 id="t-aviso">Aviso de privacidad</h2>
    <p><b>GALAZ INGENIERIA Y CONSTRUCCION S.A. DE C.V.</b> (GAINCO), con domicilio en Zaragoza 210, Zona Centro, 25700, Monclova, Coahuila, es responsable de tus datos personales.</p>
    <p>Usamos tu nombre, teléfono, fecha de nacimiento, experiencia laboral y los documentos que subas sólo para evaluar tu postulación y, si te contratamos, para integrar tu expediente.</p>
    <p>No los vendemos ni los compartimos con terceros, salvo con la planta donde trabajarías cuando sea necesario para tu ingreso.</p>
    <p>Puedes pedir ver, corregir o borrar tus datos escribiendo a <a href="mailto:info@gainco.mx">info@gainco.mx</a>.</p>
    <p class="ayuda">Versión del ${esc(fechaLarga(S.avisoVersion) || S.avisoVersion)}.</p>
    <md-filled-button class="ancho" data-a="cerrar">Entendido</md-filled-button></div></div>`
}

// «Compartir» sin Web Share (navegadores de escritorio, algunos WebView): WhatsApp y copiar el
// enlace. El enlace va escrito también, para copiarlo a mano si el portapapeles no deja.
function hojaCompartir() {
  const v = vacante()
  if (!v) return ''
  const c = datosCompartir(v)
  const wa = `https://wa.me/?text=${encodeURIComponent(`${c.text} ${c.url}`)}`
  return `<div class="hoja" data-a="cerrar-fondo" data-hoja="compartir"><div class="panel" role="dialog" aria-modal="true" aria-labelledby="t-compartir" tabindex="-1">
    <span class="agarradera" aria-hidden="true"></span>
    <h2 id="t-compartir">Compartir</h2>
    <p class="enlace-compartir" id="enlace-compartir">${esc(c.url)}</p>
    <md-filled-button class="ancho whatsapp" href="${esc(wa)}" target="_blank" rel="noopener">${UI.whatsapp.replace('<svg', '<svg slot="icon"')}WhatsApp</md-filled-button>
    <md-filled-tonal-button class="ancho" data-a="copiar">${UI.copiar.replace('<svg', '<svg slot="icon"')}Copiar enlace</md-filled-tonal-button>
    <md-text-button class="ancho" data-a="cerrar">Cerrar</md-text-button></div></div>`
}

async function copiaTexto(t) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(t)
      return true
    }
  } catch {
    /* sin permiso: se intenta a la antigua */
  }
  try {
    const area = document.createElement('textarea')
    area.value = t
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

// La hoja se agrega encima de la pantalla sin repintarla: lo de atrás queda `inert` (el foco
// no se escapa) y al cerrarla el foco vuelve al botón que la abrió, sin mover el scroll.
function abreHoja() {
  if (app.querySelector('.hoja')) return
  for (const el of Array.from(app.children)) el.setAttribute('inert', '')
  app.insertAdjacentHTML('beforeend', S.hoja === 'compartir' ? hojaCompartir() : hojaAviso())
  const panel = app.querySelector('.hoja .panel')
  if (panel) panel.focus({ preventScroll: true })
}

function cierraHoja(devuelveFoco) {
  const h = app.querySelector('.hoja')
  const cual = (h && h.dataset.hoja) || 'aviso'
  if (h) h.remove()
  app.querySelectorAll('[inert]').forEach((el) => el.removeAttribute('inert'))
  if (devuelveFoco) {
    const b = app.querySelector(`[data-a="${cual}"]`)
    if (b) b.focus({ preventScroll: true })
  }
}

// ======================= Pintar =======================

function normaliza() {
  if (S.v === 'quien' && !S.quien) S.v = 'inicio'
  if (S.v === 'detalle' && !vacante()) S.v = 'inicio'
  if (S.v === 'paso') {
    if (S.enviada) S.v = 'inicio'
    else if (S.vacId && !vacante()) S.v = 'inicio'
    else if (S.paso >= P('documentos') && (!S.token || !S.post)) S.paso = Math.min(S.paso, P('experiencia'))
  }
  if ((S.v === 'inicio' || S.v === 'detalle' || S.v === 'paso') && S.caido) S.v = 'pausa'
  // La pausa sólo apaga el ALTA (el servidor sigue aceptando documentos y envío): quien ya
  // tiene su borrador en documentos o en revisar puede terminar.
  const yaEmpezo = S.v === 'paso' && S.paso >= P('documentos') && S.token && S.post
  if ((S.v === 'inicio' || S.v === 'detalle' || S.v === 'paso') && !S.abiertas && !yaEmpezo) S.v = 'pausa'
}

function pinta(cambioDeVista) {
  normaliza()
  // La entrada del historial dice lo que se ve (si normaliza cambió algo, se corrige aquí).
  const st = history.state
  if (!st || st.carga !== CARGA || st.v !== S.v || st.paso !== S.paso || st.vacId !== S.vacId || location.pathname !== rutaDe()) {
    history.replaceState(estadoActual(), '', urlDe())
  }
  const vista = V[S.v] || V.inicio
  const { html } = vista()
  app.innerHTML = html
  ajustaCampos()
  if (S.hoja) {
    abreHoja()
    return
  }
  if (cambioDeVista) {
    window.scrollTo(0, 0)
    const h1 = app.querySelector('h1')
    if (h1 && S.v !== 'cargando') h1.focus({ preventScroll: true })
  }
  if (S.err) {
    // Después de que los campos M3 terminen de medirse, o el aviso queda bajo el pie fijo.
    // Tras una acción (el botón que se tocó se repintó) o si el error lo pide, el foco va al error.
    const enfocar = !cambioDeVista || !!S.err.enfocar
    delete S.err.enfocar
    setTimeout(() => {
      muestraError()
      if (enfocar) enfocaError()
    }, 80)
  }
  if (S.v === 'mios' && !S.post && !S.cargandoPost && !S.errPost) cargaPostulacion()
}

// Lo que @material/web no reenvía al <input> de adentro: la tecla de acción del teclado
// (`enterkeyhint`) y la mayúscula al inicio de cada nombre (`autocapitalize`). El tope de
// caracteres también va directo al <input>: en el host, M3 pinta un contador «0 / 200».
function ajustaCampos() {
  app.querySelectorAll('md-outlined-text-field').forEach((f) => {
    Promise.resolve(f.updateComplete).then(() => {
      const i = f.shadowRoot && f.shadowRoot.querySelector('input, textarea')
      if (!i) return
      if (f.dataset.max) i.setAttribute('maxlength', f.dataset.max)
      if (f.type === 'textarea') return
      i.setAttribute('enterkeyhint', S.v === 'regreso' ? 'go' : 'next')
      if (f.dataset.cap) i.setAttribute('autocapitalize', f.dataset.cap)
    })
  })
}

// Los componentes recién pintados todavía no tienen su <button>/<input> adentro: el foco espera.
function enfoca(el, opciones) {
  if (!el) return
  Promise.resolve(el.updateComplete).then(() => el.focus(opciones))
}

// Lleva el aviso de error a la vista, completo y por encima del pie fijo.
function muestraError() {
  const e = document.getElementById('error')
  if (!e) return
  const r = e.getBoundingClientRect()
  const pie = app.querySelector('.pie')
  const arriba = 96
  const abajo = window.innerHeight - (pie ? pie.getBoundingClientRect().height : 0) - 16
  if (r.bottom > abajo) window.scrollTo(0, window.scrollY + Math.min(r.bottom - abajo, r.top - arriba))
  else if (r.top < arriba) window.scrollTo(0, window.scrollY + r.top - arriba)
}

// Foco al primer campo con error (el lector de pantalla lee su etiqueta y su error); si el
// error no es de un campo, a la acción del aviso o al botón principal (el que se tocó).
function enfocaError() {
  if (!S.err) return
  const campo = S.err.campo
  let el = null
  const t = errEnCampo()
  if (t) el = t
  else if (campo === 'acepto') el = document.getElementById('f-acepto')
  else if (campo === 'ciudad' || campo === 'exp') el = app.querySelector(`md-radio[name="${campo}"]`)
  else if (campo === 'fecha') {
    const pre = S.v === 'regreso' ? 'r' : 'f'
    el = ['dia', 'mes', 'anio'].map((x) => document.getElementById(`${pre}-${x}`)).find((s) => s && !s.value) || document.getElementById(`${pre}-dia`)
  } else if (campo === 'emp') el = document.getElementById('f-emp') || document.getElementById('f-primer')
  if (!el) el = app.querySelector('#error md-text-button') || app.querySelector('.pie md-filled-button:not([disabled])')
  enfoca(el)
}

// Un aviso de la pantalla de documentos ya no aplica en cuanto se toca un documento.
function quitaError() {
  if (!S.err) return
  S.err = null
  const e = document.getElementById('error')
  if (e) e.remove()
}

// Repinta sólo la lista de documentos y el pie (subidas): no mueve el scroll. El foco vuelve
// al botón de la parte que se estaba usando (Cambiar, Reintentar…), no se pierde en la página.
function repintaDocs() {
  const docs = document.getElementById('docs')
  if (!docs) return
  const activo = document.activeElement
  const enDocs = activo && activo !== document.body && docs.contains(activo) ? activo.dataset && activo.dataset.k : null
  const perdido = !activo || activo === document.body || docs.contains(activo)
  docs.innerHTML = listaDocs()
  const pie = document.getElementById('pie')
  if (pie) {
    const tmp = document.createElement('div')
    tmp.innerHTML = V[S.v]().html
    const nuevo = tmp.querySelector('#pie')
    if (nuevo) pie.innerHTML = nuevo.innerHTML
  }
  const k = enDocs || (perdido ? S.focoDoc : null)
  if (k) {
    enfoca(docs.querySelector(`[data-k="${k}"]`), { preventScroll: true })
  }
}

function avisa(texto) {
  if (!anuncio) return
  anuncio.textContent = ''
  setTimeout(() => {
    anuncio.textContent = texto
  }, 50)
}

// ======================= Errores =======================

// Campo que rechazó el servidor (`details.issues[0].path`) → paso donde se corrige.
const CAMPO_SERVIDOR = [
  [/^telefono/, { paso: 'telefono', campo: 'tel', texto: 'Revisa tu número de teléfono: no parece un celular de México.', etiqueta: 'Corregir teléfono' }],
  [/^fecha_nacimiento/, { paso: 'nacimiento', campo: 'fecha', texto: 'Revisa tu fecha de nacimiento.', etiqueta: 'Corregir fecha de nacimiento' }],
  [/^nombre/, { paso: 'nombre', campo: 'nombre', texto: 'Revisa tu nombre: escribe tu nombre y tus apellidos.', etiqueta: 'Corregir nombre' }],
  [/^experiencia_laboral/, { paso: 'empresas', campo: 'emp', texto: 'Revisa los nombres de las empresas donde has trabajado.', etiqueta: 'Corregir empresas' }],
  [/^puesto_interes_otro/, { paso: 'puesto', campo: 'puesto', texto: 'Revisa el puesto que buscas.', etiqueta: 'Corregir puesto' }],
  [/^ciudad_interes/, { paso: 'puesto', campo: 'ciudad', texto: 'Elige en qué ciudad quieres trabajar.', etiqueta: 'Corregir ciudad' }],
  [/^experiencia_(detalle|anios)/, { paso: 'experiencia', campo: 'expTexto', texto: 'Revisa lo que escribiste de tu experiencia.' }],
]

function mensajeError(e, contexto) {
  if (!e || e.status === undefined) return { texto: 'Algo salió mal. Intenta de nuevo.' }
  if (e.status === 0) return { texto: 'No hay conexión. Revisa la señal de tu teléfono y vuelve a intentar. Lo que escribiste no se pierde.', red: true }
  if (e.code === 'DEMASIADOS_INTENTOS') return { texto: 'Demasiados intentos. Espera 15 minutos y vuelve a intentar.' }
  // El límite es por red (una oficina, un mismo Wi-Fi): no es culpa de quien llena.
  if (e.status === 429) return { texto: 'Hay mucha gente entrando ahora. Espera un minuto y vuelve a intentar.' }
  // Sólo el código de pausa es pausa; cualquier otro 503 es una falla pasajera.
  if (e.code === 'POSTULACIONES_PAUSADAS') return { texto: 'Por el momento no estamos recibiendo postulaciones.', pausa: true }
  if (e.code === 'EDAD_MINIMA')
    return { texto: 'Necesitas tener 18 años o más para postularte. Revisa tu fecha de nacimiento.', campoLlegada: 'fecha', accion: { etiqueta: 'Corregir fecha de nacimiento', a: 'ir-paso', paso: 'nacimiento' } }
  if (e.code === 'POSTULACION_YA_EXISTE') {
    if (e.conToken) {
      // Con su propio token sólo choca si el teléfono nuevo ya es de OTRA postulación.
      return {
        texto: `El teléfono ${telefonoBonito(S.d.tel)} ya tiene otra postulación. Revisa que esté bien escrito.`,
        campoLlegada: 'tel',
        accion: { etiqueta: 'Corregir teléfono', a: 'ir-paso', paso: 'telefono' },
      }
    }
    return {
      texto: `Ya hay una postulación con el teléfono ${telefonoBonito(S.d.tel)}, pero con otra fecha de nacimiento. Si ya te postulaste, entra con tus datos para subir tus documentos.`,
      accion: { etiqueta: 'Ir a «Ya me postulé»', a: 'ir-regreso' },
    }
  }
  if (e.code === 'SOLICITUD_INCOMPLETA') return { texto: 'Falta tu solicitud de empleo llena. Sube los dos lados o un PDF para poder enviar.' }
  if (e.code === 'POSTULACION_NO_ENCONTRADA' || (e.status === 404 && contexto === 'acceso'))
    return { texto: 'No encontramos una postulación con esos datos. Revisa tu teléfono y tu fecha de nacimiento.' }
  if (contexto === 'alta' && (e.status === 404 || (e.status === 400 && e.field === 'vacante_id')))
    return { texto: 'Esa vacante ya no está disponible. Regresa al inicio para ver las vacantes de hoy.', accion: { etiqueta: 'Ver vacantes', a: 'ver-vacantes' } }
  if ((e.status === 400 || e.status === 422) && contexto === 'alta' && e.field) {
    const hit = CAMPO_SERVIDOR.find(([re]) => re.test(e.field))
    if (hit) {
      const m = hit[1]
      const destino = P(m.paso)
      if (destino === S.paso || destino < 0) return { texto: m.texto, campo: m.campo }
      return { texto: m.texto, campoLlegada: m.campo, accion: { etiqueta: m.etiqueta, a: 'ir-paso', paso: m.paso } }
    }
  }
  if (e.status === 400 || e.status === 422) return { texto: 'Revisa tus datos: algo no quedó bien escrito. Si sigue fallando, intenta más tarde.' }
  return { texto: 'Algo falló de nuestro lado. Intenta de nuevo en un momento.' }
}

// ======================= Validación por paso =======================

function valida() {
  const p = pasos()[S.paso]
  const d = S.d
  if (p === 'puesto') {
    if (d.puestoLibre.trim().replace(/\s+/g, ' ').length < 2) return { texto: 'Escribe qué puesto buscas.', campo: 'puesto' }
    if (!d.ciudad) return { texto: 'Elige en qué ciudad quieres trabajar.', campo: 'ciudad' }
  }
  if (p === 'nombre') {
    const limpio = d.nombre.trim().replace(/\s+/g, ' ')
    if (limpio.split(' ').filter(Boolean).length < 2 || limpio.length < 3) return { texto: 'Escribe tu nombre y tus apellidos.', campo: 'nombre' }
    if (!d.acepto) return { texto: 'Marca la casilla para aceptar el aviso de privacidad.', campo: 'acepto' }
  }
  if (p === 'telefono') {
    const t = problemaTelefono(d.tel)
    if (t) return { texto: t, campo: 'tel' }
  }
  if (p === 'nacimiento') {
    if (!d.dia || !d.mes || !d.anio) return { texto: 'Elige el día, el mes y el año en que naciste.', campo: 'fecha' }
    if (!fechaValida(d.dia, d.mes, d.anio)) return { texto: 'Esa fecha no existe. Revisa el día y el mes.', campo: 'fecha' }
    if (edadAproximada(d.dia, d.mes, d.anio) < 18) return { texto: 'Necesitas tener 18 años o más para postularte.', campo: 'fecha' }
  }
  if (p === 'empresas') {
    if (agregaEmpresa() === 'corta') return { texto: 'Escribe el nombre de la empresa.', campo: 'emp' }
    if (!d.empresas.length && !d.primerEmpleo) return { texto: 'Escribe al menos una empresa, o marca que es tu primer trabajo.', campo: 'emp' }
  }
  if (p === 'experiencia') {
    if (!d.exp) return { texto: 'Elige cuánta experiencia tienes.', campo: 'exp' }
    if (d.expTexto.trim().length < 3) return { texto: 'Escribe qué sabes hacer.', campo: 'expTexto' }
  }
  if (p === 'documentos') {
    if (subiendoAlgo()) return { texto: 'Espera a que terminen de subir tus documentos.' }
    if (!S.post || !S.post.solicitud_completa) return { texto: T.solicitudFalta }
  }
  return null
}

// true si agregó; 'corta' si lo escrito no llega a un nombre (el servidor pide 2 letras).
function agregaEmpresa() {
  const nombre = S.d.empTmp.trim().replace(/\s+/g, ' ')
  if (!nombre || S.d.primerEmpleo || S.d.empresas.length >= MAX.empresas) return false
  if (nombre.length < 2) return 'corta'
  S.d.empresas.push({ empresa: nombre.slice(0, MAX.empresa), tiempo: S.d.empTiempo || 'menos_1' })
  S.d.empTmp = ''
  S.d.empTiempo = 'menos_1'
  return true
}

function cuerpoAlta() {
  const d = S.d
  const v = vacante()
  const cuerpo = {
    nombre: d.nombre.trim().replace(/\s+/g, ' '),
    telefono: limpiaTelefono(d.tel),
    fecha_nacimiento: fechaIso(d.dia, d.mes, d.anio),
    primer_empleo: !!d.primerEmpleo,
    experiencia_laboral: d.primerEmpleo ? [] : d.empresas.map((x) => ({ empresa: x.empresa, tiempo: x.tiempo })),
    experiencia_anios: d.exp,
    experiencia_detalle: d.expTexto.trim(),
    acepta_aviso: true,
    aviso_version: S.avisoVersion,
    website: S.honeypot || '',
  }
  if (v) cuerpo.vacante_id = v.id
  else {
    cuerpo.puesto_interes_otro = d.puestoLibre.trim()
    cuerpo.ciudad_interes = d.ciudad
  }
  return cuerpo
}

// ======================= Acciones con servidor =======================

function guardaToken(t) {
  S.token = t
  S.tokenPropio = true
  S.quienOk = true
  tokenGuardado.guardar(t)
}

// Alta con el token del propio borrador (S-B1): así el servidor reescribe ESA postulación,
// teléfono y fecha incluidos, en vez de compararlos. Sólo se manda el token que es de quien
// está usando la página. Un servidor anterior al arreglo no conoce el campo y contesta 400
// sin campo (clave desconocida): se repite una vez sin él, como antes.
async function altaApi() {
  const cuerpo = cuerpoAlta()
  if (S.token && S.tokenPropio) {
    try {
      return await api.crearPostulacion({ ...cuerpo, token: S.token })
    } catch (e) {
      const servidorViejo = e.status === 400 && (!e.field || e.field === 'token')
      if (!servidorViejo) {
        e.conToken = true
        throw e
      }
    }
  }
  return api.crearPostulacion(cuerpo)
}

async function crearBorrador() {
  S.ocupado = true
  S.err = null
  pinta(false)
  try {
    const data = await altaApi()
    guardaToken(data.token)
    S.post = data.postulacion
    if (S.post && S.post.enviada) {
      // Ya la había enviado con este teléfono: no se pisa nada (un puesto por teléfono) y se
      // le dice para qué puesto quedó, arriba de sus documentos.
      S.enviada = true
      S.avisoSegundo = true
      S.corrige = null
      borrador.borrar()
      S.ocupado = false
      reemplaza('mios')
      return
    }
    S.ocupado = false
    const c = S.corrige
    if (c) {
      S.corrige = null
      if (c.volver === P('enviar')) return vuelveA(c.volver, null, c.roto)
      return vuelveA(c.volver, () => ir('paso', { paso: P('documentos') }), c.roto)
    }
    ir('paso', { paso: P('documentos') })
  } catch (e) {
    S.ocupado = false
    const m = mensajeError(e, 'alta')
    if (m.pausa) {
      S.abiertas = false
      S.pausaEnCaptura = true
      reemplaza('pausa')
      return
    }
    // Si el «Corregir …» llevaría al paso donde ya está, el error va pegado al campo.
    if (m.accion && m.accion.a === 'ir-paso' && P(m.accion.paso) === S.paso) {
      m.campo = m.campoLlegada
      delete m.accion
    }
    S.err = { ...m, enfocar: true }
    pinta(false)
  }
}

// Token que dejó de valer con la página abierta (otra pestaña, otro teléfono): se repite el
// alta en silencio (el servidor retoma por teléfono y fecha y da token nuevo).
let renovando = null
function renuevaToken() {
  if (!renovando) {
    renovando = altaApi()
      .then((data) => {
        guardaToken(data.token)
        if (data.postulacion) S.post = data.postulacion
        return true
      })
      .catch(() => false)
      .finally(() => setTimeout(() => (renovando = null), 0))
  }
  return renovando
}

// En «Mis documentos» no hay datos para repetir el alta: se borra el token y se pide entrar.
function tokenVencido() {
  tokenGuardado.borrar()
  S.token = null
  S.tokenPropio = false
  S.post = null
  S.subidas = {}
  reemplaza('regreso', { err: { texto: T.porSeguridad } })
}

async function enviar(desdeMios) {
  S.ocupado = true
  S.err = null
  pinta(false)
  let renovado = false
  for (;;) {
    try {
      const data = await api.enviar(S.token)
      if (data && data.documentos) S.post = data
      else S.post = await api.postulacion(S.token)
      S.enviada = true
      borrador.borrar()
      S.ocupado = false
      if (desdeMios) reemplaza('listo')
      else ir('listo')
      return
    } catch (e) {
      if (e.status === 404 && !desdeMios && !renovado) {
        renovado = true
        if (await renuevaToken()) continue
      }
      S.ocupado = false
      if (e.status === 404 && desdeMios) return tokenVencido()
      S.err = mensajeError(e, 'enviar')
      if (e.code === 'SOLICITUD_INCOMPLETA' && !desdeMios) S.err.accion = { etiqueta: 'Subir mi solicitud', a: 'ir-docs' }
      pinta(false)
      return
    }
  }
}

async function cargaPostulacion() {
  if (!S.token) {
    reemplaza('regreso')
    return
  }
  S.cargandoPost = true
  S.errPost = null
  try {
    S.post = await api.postulacion(S.token)
    S.cargandoPost = false
  } catch (e) {
    S.cargandoPost = false
    if (e.status === 404 || e.status === 400) {
      if (S.v === 'mios') tokenVencido()
      return
    }
    S.errPost = mensajeError(e).texto
  }
  if (S.v !== 'mios') return
  if (S.post && !S.quienOk) {
    // Token guardado en este teléfono que nadie ha confirmado en esta visita.
    S.quien = { nombre: S.post.nombre_pila || '', origen: 'token' }
    if (S.quien.nombre) {
      reemplaza('quien')
      return
    }
    S.quienOk = true
  }
  pinta(false)
}

async function entrar() {
  const crudo = document.getElementById('r-tel').value
  const tel = limpiaTelefono(crudo)
  S.d.tel = crudo
  S.d.dia = document.getElementById('r-dia').value
  S.d.mes = document.getElementById('r-mes').value
  S.d.anio = document.getElementById('r-anio').value
  const pt = problemaTelefono(crudo)
  if (pt) {
    S.err = { texto: pt, campo: 'tel', enfocar: true }
    return pinta(false)
  }
  if (!fechaValida(S.d.dia, S.d.mes, S.d.anio)) {
    S.err = { texto: 'Elige el día, el mes y el año en que naciste.', campo: 'fecha', enfocar: true }
    return pinta(false)
  }
  S.ocupado = true
  S.err = null
  pinta(false)
  try {
    const data = await api.acceso(tel, fechaIso(S.d.dia, S.d.mes, S.d.anio))
    guardaToken(data.token)
    S.post = null
    S.errPost = null
    S.ocupado = false
    reemplaza('mios')
  } catch (e) {
    S.ocupado = false
    S.err = { ...mensajeError(e, 'acceso'), enfocar: true }
    pinta(false)
  }
}

async function subir(clave, parte, file) {
  const k = `${clave}:${parte}`
  quitaError()
  S.subidas[k] = { estado: 'preparando', pct: 0, pdf: esPdf(file) }
  repintaDocs()
  try {
    S.subidas[k].prep = await preparaArchivo(file)
  } catch (e) {
    S.subidas[k] = { estado: 'error', msg: mensajeSubida(e) }
    repintaDocs()
    avisa(S.subidas[k].msg)
    return
  }
  await intentaSubida(k)
}

let enVuelo = 0
let hubConcurrencia = false
async function intentaSubida(k, renovado = false) {
  const s = S.subidas[k]
  if (!s || !s.prep) return
  const [clave, parte] = k.split(':')
  s.estado = 'subiendo'
  s.pct = 0
  s.msg = null
  s.lenta = false
  s.ultimo = Date.now()
  repintaDocs()
  enVuelo += 1
  if (enVuelo > 1) hubConcurrencia = true
  let reintenta = false
  try {
    // Barra, «Subiendo… N%» y aviso de señal lenta: `subeConProgreso` (papeleria.js).
    const data = await subeConProgreso({
      s, k, raiz: app,
      enviar: (alAvanzar) => api.subirDocumento(S.token, clave, Number(parte), s.prep.blob, s.prep.nombre, alAvanzar),
    })
    delete S.subidas[k]
    if (data && data.documentos) S.post = data
    const doc = S.post.documentos.find((x) => x.clave === clave)
    avisa(`${doc ? doc.etiqueta : 'Documento'}: subido.`)
  } catch (e) {
    if (e.status === 404 && S.v === 'paso' && !renovado && (await renuevaToken())) {
      reintenta = true
    } else if (e.status === 404 && S.v === 'mios') {
      enVuelo -= 1
      tokenVencido()
      return
    } else {
      // Sin «Reintentar» cuando repetir no puede funcionar (archivo rechazado o postulación perdida).
      const sinCaso = e.status === 413 || e.status === 415 || e.status === 400 || e.status === 404
      S.subidas[k] = { ...s, estado: 'error', msg: mensajeSubida(e), prep: sinCaso ? null : s.prep }
      avisa(S.subidas[k].msg)
    }
  }
  enVuelo -= 1
  if (reintenta) return intentaSubida(k, true)
  if (enVuelo === 0 && hubConcurrencia) {
    hubConcurrencia = false
    try {
      S.post = await api.postulacion(S.token)
    } catch {
      /* se queda con lo último que respondió el servidor */
    }
  }
  repintaDocs()
}

async function cargaVacantes() {
  try {
    const data = await api.vacantes()
    S.abiertas = data.postulaciones_abiertas === true
    S.vacantes = Array.isArray(data.vacantes) ? data.vacantes : []
    S.slugs = slugsDe(S.vacantes)
    if (data.aviso_version) S.avisoVersion = data.aviso_version
    S.vacantesListas = true
    S.caido = false
    S.errCarga = null
    return true
  } catch (e) {
    S.errCarga = e
    return false
  }
}

// ======================= Eventos =======================

// Un puesto por teléfono: quien ya envió en esta visita no empieza otra postulación; se le
// lleva a sus documentos con el aviso de para qué puesto quedó.
function empiezaPostulacion(extra) {
  if (S.enviada && S.token) {
    S.avisoSegundo = true
    S.errPost = null
    return ir('mios')
  }
  ir('paso', extra)
}

const ACCIONES = {
  atras: () => regresar(),
  ver: (el) => ir('detalle', { vacId: el.dataset.id }),
  libre: () => empiezaPostulacion({ vacId: null, paso: 0 }),
  empezar: () => empiezaPostulacion({ paso: 0 }),
  inicio: () => irInicio(),
  terminar: () => irInicio(),
  regreso: () => {
    if (S.token) {
      S.post = null
      S.errPost = null
      ir('mios')
    } else ir('regreso')
  },
  mios: () => {
    S.errPost = null
    ir('mios')
  },
  'ir-regreso': () => ir('regreso'),
  'cargar-post': () => {
    S.errPost = null
    pinta(false)
  },
  // Reintenta dentro de la página: recargar sin señal llevaba a la pantalla de error de Chrome.
  recargar: async () => {
    if (S.ocupado) return
    S.ocupado = true
    S.err = null
    pinta(false)
    const ok = await cargaVacantes()
    S.ocupado = false
    if (!ok) {
      S.err = mensajeError(S.errCarga)
      pinta(false)
      return
    }
    sigueArranque()
  },
  'ver-vacantes': () => {
    // La vacante ya no está: se quita de la lista y se vuelve a pedir, para no volver a elegirla.
    S.vacantes = S.vacantes.filter((v) => v.id !== S.vacId)
    irInicio()
    cargaVacantes().then((ok) => {
      if (ok && S.v === 'inicio') pintaVacantes()
    })
  },
  siguiente: () => {
    if (S.ocupado) return
    const m = valida()
    if (m) {
      S.err = { ...m, enfocar: true }
      return pinta(false)
    }
    S.err = null
    const p = pasos()[S.paso]
    const c = S.corrige
    if (c && c.paso === S.paso && S.paso < P('documentos')) {
      // Corrigiendo desde «Revisa» sin cambiar nada: no hace falta ir al servidor.
      if (c.volver === P('enviar') && c.cuerpo === JSON.stringify(cuerpoAlta())) {
        S.corrige = null
        return vuelveA(c.volver, null, c.roto)
      }
      return crearBorrador()
    }
    if (S.paso === P('experiencia')) return crearBorrador()
    if (p === 'enviar') return enviar(false)
    ir('paso', { paso: S.paso + 1 })
  },
  'enviar-mios': () => {
    if (S.ocupado) return
    if (subiendoAlgo()) {
      S.err = { texto: 'Espera a que terminen de subir tus documentos.' }
      return pinta(false)
    }
    if (!S.post.solicitud_completa) {
      S.err = { texto: T.solicitudFalta }
      return pinta(false)
    }
    enviar(true)
  },
  agregar: () => {
    const r = agregaEmpresa()
    if (r !== true) {
      S.err = { texto: 'Escribe el nombre de la empresa.', campo: 'emp', enfocar: true }
      return pinta(false)
    }
    S.err = null
    persiste()
    pinta(false)
    enfoca(document.getElementById('f-emp'))
  },
  quitar: (el) => {
    S.d.empresas.splice(Number(el.dataset.i), 1)
    persiste()
    pinta(false)
  },
  subir: (el) => {
    pendienteSubida = { clave: el.dataset.clave, parte: Number(el.dataset.parte) }
    S.focoDoc = el.dataset.k
    camara.guardar({ clave: pendienteSubida.clave, parte: pendienteSubida.parte, v: S.v })
    archivoInput.value = ''
    archivoInput.click()
  },
  reintentar: (el) => {
    S.focoDoc = el.dataset.k
    intentaSubida(el.dataset.k)
  },
  aviso: () => {
    S.hoja = 'aviso'
    if (S.corrige) S.corrige.roto = true // apilar la hoja corta el camino de regreso a «Revisa»
    history.pushState(estadoActual(), '')
    abreHoja()
  },
  cerrar: () => history.back(),
  // Web Share donde exista (Android: la hoja del sistema, con WhatsApp); si no, la hoja propia.
  compartir: async () => {
    const v = vacante()
    if (!v || S.hoja) return
    const datos = datosCompartir(v)
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share(datos)
        return
      } catch (e) {
        if (e && e.name === 'AbortError') return // la cerró sin elegir
      }
    }
    S.hoja = 'compartir'
    history.pushState(estadoActual(), '')
    abreHoja()
  },
  copiar: async (el) => {
    const v = vacante()
    if (!v) return
    if (await copiaTexto(datosCompartir(v).url)) {
      el.innerHTML = `${UI.ok.replace('<svg', '<svg slot="icon"')}Enlace copiado`
      avisa('Enlace copiado')
      return
    }
    // Sin portapapeles: el enlace queda seleccionado para copiarlo a mano.
    const p = document.getElementById('enlace-compartir')
    const sel = window.getSelection && window.getSelection()
    if (p && sel) {
      const r = document.createRange()
      r.selectNodeContents(p)
      sel.removeAllRanges()
      sel.addRange(r)
    }
  },
  'cerrar-fondo': (el, e) => {
    if (e.target === el) history.back()
  },
  entrar: () => {
    if (!S.ocupado) entrar()
  },
  // «Corregir …» desde un error: va al paso, marca el campo y, al guardar, sigue desde donde estaba.
  'ir-paso': (el) => {
    const destino = P(el.dataset.paso)
    if (destino < 0 || destino >= S.paso) return
    const err = S.err && S.err.campoLlegada ? { texto: S.err.texto, campo: S.err.campoLlegada, enfocar: true } : null
    S.corrige = { paso: destino, volver: S.paso, cuerpo: null }
    vuelveA(destino, () => {
      S.err = err
      pinta(true)
    })
  },
  // «Cambiar» en «Revisa y envía».
  cambiar: (el) => {
    const destino = P(el.dataset.paso)
    if (destino < 0 || destino >= S.paso) return
    if (el.dataset.paso === 'documentos') return vuelveA(destino)
    S.corrige = { paso: destino, volver: S.paso, cuerpo: JSON.stringify(cuerpoAlta()) }
    vuelveA(destino)
  },
  'ir-docs': () => {
    const pasosAtras = S.paso - P('documentos')
    if (pasosAtras > 0) history.go(-pasosAtras)
  },
  'soy-yo': () => {
    S.quienOk = true
    S.tokenPropio = !!S.token
    const q = S.quien
    S.quien = null
    if (q && q.origen === 'token') return reemplaza('mios')
    const b = borrador.leer()
    if (b) continuaBorrador(b, null)
    else reemplaza('inicio')
  },
  'otra-persona': () => {
    const q = S.quien
    borrador.borrar()
    tokenGuardado.borrar()
    Object.assign(S, { token: null, tokenPropio: false, post: null, quien: null, quienOk: true, d: datosVacios(), vacId: null, subidas: {} })
    if (q && q.origen === 'token') reemplaza('regreso')
    else {
      reemplaza(S.abiertas ? 'inicio' : 'pausa', { idx: 0 })
      abreVacantePedida()
    }
  },
}

app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]')
  if (!el || el.hasAttribute('disabled')) return
  const a = el.dataset.a
  if (el.tagName === 'A') e.preventDefault()
  if (a !== 'cerrar-fondo') guarda()
  const f = ACCIONES[a]
  if (f) f(el, e)
})

app.addEventListener('input', (e) => {
  if (e.target.closest && e.target.closest('.hoja')) return
  guarda()
  persisteLuego()
})

app.addEventListener('change', (e) => {
  const t = e.target
  if (t.tagName === 'MD-RADIO') {
    if (t.name === 'exp') S.d.exp = t.value
    if (t.name === 'ciudad') S.d.ciudad = t.value
    const grupo = t.closest('.opciones')
    if (grupo) grupo.querySelectorAll('.opcion').forEach((o) => o.classList.toggle('elegida', o.contains(t)))
    persiste()
    return
  }
  if (t.id === 'f-primer') {
    guarda()
    S.d.primerEmpleo = t.checked
    S.err = null
    persiste()
    pinta(false)
    enfoca(document.getElementById('f-primer'))
    return
  }
  guarda()
  persisteLuego()
})

// Las listas de la fecha se llenan al tocarlas o al llegarles con el teclado.
const alTocarLista = (e) => {
  const s = e.target && e.target.closest && e.target.closest('md-outlined-select[data-lazy]')
  if (s) llenaOpciones(s)
}
app.addEventListener('pointerdown', alTocarLista, true)
app.addEventListener('focusin', alTocarLista)

// La tecla de acción del teclado («Ir», «Siguiente», Enter) avanza, como el botón del pie.
// En el cuadro de texto de varias líneas Enter sigue siendo un salto de renglón.
app.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing || e.defaultPrevented) return
  const campo = e.target && e.target.closest && e.target.closest('md-outlined-text-field')
  if (!campo || campo.type === 'textarea') return
  e.preventDefault()
  guarda()
  if (S.v === 'regreso') ACCIONES.entrar()
  else if (S.v === 'paso') ACCIONES.siguiente()
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.hoja) history.back()
})

archivoInput.addEventListener('change', () => {
  camara.borrar()
  const f = archivoInput.files && archivoInput.files[0]
  if (f && pendienteSubida) subir(pendienteSubida.clave, pendienteSubida.parte, f)
  pendienteSubida = null
})
// Si el selector se cierra sin elegir (y la página sigue viva), la marca de «cámara» sobra.
archivoInput.addEventListener('cancel', () => camara.borrar())
window.addEventListener('focus', () => setTimeout(() => camara.borrar(), 1500))

// ======================= Arranque =======================

// Rellena sólo la lista de la portada: el título ya pintado no se toca (es el LCP).
function pintaVacantes() {
  const cont = document.getElementById('vacantes')
  if (!cont) return
  cont.innerHTML = tarjetasVacantes()
  cont.removeAttribute('aria-busy')
}

// Marca junto al documento que la foto no llegó (Android recargó la página al abrir la cámara).
function marcaCamara(cam) {
  camara.borrar()
  if (!cam || !cam.clave) return
  S.subidas[`${cam.clave}:${cam.parte}`] = { estado: 'error', msg: T.camara, prep: null }
}

// Reconstruye la pila del borrador (para que «Regresar» recorra los pasos) y lo retoma.
async function continuaBorrador(b, cam) {
  S.d = { ...datosVacios(), ...b.d }
  S.dActivo = true
  S.vacId = b.vacId || null
  if (S.vacId && !vacante()) {
    S.vacId = null // la vacante ya no está: se queda con los datos y empieza en el inicio
    reemplaza(S.abiertas ? 'inicio' : 'pausa', { idx: 0 })
    return
  }
  let paso = pasoDeBorrador(b)
  if (paso >= P('documentos') && !S.token) paso = P('experiencia')
  S.v = S.abiertas ? 'inicio' : 'pausa'
  S.idx = 0
  history.replaceState(estadoActual(), '', urlDe())
  if (S.vacId) {
    S.idx += 1
    S.v = 'detalle'
    history.pushState(estadoActual(), '', urlDe())
  }
  for (let i = 0; i <= paso; i++) {
    S.idx += 1
    S.v = 'paso'
    S.paso = i
    history.pushState(estadoActual(), '', urlDe())
  }
  if (paso >= P('documentos')) {
    app.innerHTML = V.cargando().html
    try {
      S.post = await api.postulacion(S.token)
      if (S.post.enviada) {
        S.enviada = true
        borrador.borrar()
      }
    } catch {
      S.post = null
    }
  }
  if (cam) marcaCamara(cam)
  pinta(true)
}

// Qué sigue una vez que llegaron las vacantes (al arrancar o tras «Intentar de nuevo»).
function sigueArranque() {
  if (S.errCarga) {
    S.caido = true
    if (['inicio', 'cargando', 'pausa'].includes(S.v)) {
      S.v = 'pausa'
      pinta(true)
    }
    return
  }
  resuelvePedida()
  // El candidato ya se movió (tocó «Ya me postulé» mientras cargaba): no se le interrumpe.
  if (!['inicio', 'cargando', 'pausa'].includes(S.v)) return
  const b = borrador.leer()
  const cam = camInicial
  camInicial = null
  if (b && b.v === 'paso' && b.d) {
    const pasoB = pasoDeBorrador(b)
    const docsB = listaPasos(b.vacId).indexOf('documentos')
    const puede = S.abiertas || (pasoB >= docsB && S.token)
    if (puede) {
      if (cam && cam.v === 'paso') {
        // Recarga segundos después de abrir la cámara: es la misma persona.
        S.quienOk = true
        S.tokenPropio = !!S.token
        continuaBorrador(b, cam)
        return
      }
      const nombre = primerNombre(b.d.nombre)
      if (nombre) {
        S.quien = { nombre, origen: 'borrador' }
        S.idx = 0
        reemplaza('quien')
        return
      }
      continuaBorrador(b, null)
      return
    }
  }
  if (cam && cam.v === 'mios' && S.token) {
    S.quienOk = true
    S.tokenPropio = true
    marcaCamara(cam)
    S.v = S.abiertas ? 'inicio' : 'pausa'
    S.idx = 0
    history.replaceState(estadoActual(), '', urlDe())
    S.post = null
    ir('mios')
    return
  }
  if (S.vacPedida && S.abiertas) {
    S.v = 'inicio'
    S.idx = 0
    history.replaceState(estadoActual(), '', urlDe())
    abreVacantePedida()
    return
  }
  if (S.v === 'inicio' && S.abiertas && !S.noDisponible) {
    pintaVacantes()
    return
  }
  S.v = S.abiertas ? 'inicio' : 'pausa'
  pinta(true)
}

// `/vacante/<slug>` con la que se abrió la página → id de la vacante (o «ya no está»). Se resuelve
// una vez, cuando llegan las vacantes. La dirección vieja (texto que ya no es el canónico) se
// corrige sola al pintar.
function resuelvePedida() {
  if (!S.slugPedido) return
  const r = resuelveSlug(S.vacantes, S.slugPedido)
  S.slugPedido = null
  S.vacPedida = r ? r.vacante.id : null
  S.noDisponible = !r
}

// Abre el detalle de la vacante pedida ENCIMA del inicio: el gesto atrás lleva a la lista.
function abreVacantePedida() {
  const id = S.vacPedida
  S.vacPedida = null
  if (!id || !S.abiertas || S.v !== 'inicio' || !S.vacantes.some((v) => v.id === id)) return
  ir('detalle', { vacId: id })
}

export async function arranca() {
  // Avisa al guion de arranque de index.html que el JS sí corrió (si no, a los 15 s muestra un aviso).
  window.__empleosVivo = true
  if (window.__empleosSinSoporte) return
  const b = borrador.leer()
  const cam = camara.leer()
  camInicial = cam
  // Sin nada que retomar, la portada se pinta ya y la lista llega después: el título no espera
  // a la red (es el elemento LCP).
  // Con `/vacante/<slug>`, «Cargando» hasta saber qué vacante es (la dirección se conserva).
  S.slugPedido = slugDeRuta(location.pathname)
  const directo = !(b && b.v === 'paso') && !(cam && cam.v === 'mios' && S.token) && !S.slugPedido
  S.v = directo ? 'inicio' : 'cargando'
  history.replaceState(estadoActual(), '', urlDe())
  pinta(directo)
  await cargaVacantes()
  sigueArranque()
}
