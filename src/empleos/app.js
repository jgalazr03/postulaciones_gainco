// Empleos GAINCO · página pública de postulación.
//
// Fuente de verdad de pantallas, orden y textos: el prototipo aprobado por el dueño
// (Suite/.agent-workspace/empleos-publico/PROTOTIPO.html), con los cambios del contrato:
// la casilla del aviso va en el PRIMER paso, «No veo mi puesto» pide ciudad, la lista de
// documentos se pinta desde lo que devuelve el servidor.
//
// Navegación: cada pantalla y cada paso es una entrada del historial (misma URL, estado
// en `history.state`), así que el gesto atrás de Android retrocede un paso y no saca del
// sitio. `pinta()` es la ÚNICA que decide qué se ve, a partir de `S`.

import { api } from './api.js'
import { token as tokenGuardado, borrador } from './almacen.js'
import { preparaArchivo } from './archivos.js'
import { iconoDePuesto } from './iconos/index.js'
import { ISOTIPO, UI, DIBUJOS } from './ui-iconos.js'
import {
  esc, fechaLarga, pesos, PERIODO, EN_PERIODO, limpiaTelefono, telefonoBonito,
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
const PASOS = ['nombre', 'telefono', 'nacimiento', 'empresas', 'experiencia', 'documentos', 'enviar']
const P_EXPERIENCIA = PASOS.indexOf('experiencia')
const P_DOCUMENTOS = PASOS.indexOf('documentos')
const OFRECE = [
  ['calendario', 'Pago semanal'],
  ['dinero', 'Sin semana de fondo'],
  ['escudo', 'Prestaciones de ley'],
  ['camion', 'Bono de transporte'],
]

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
  hoja: false,
  vacantes: [],
  abiertas: true,
  avisoVersion: '2026-11-30',
  caido: false,
  d: datosVacios(),
  token: tokenGuardado.leer(),
  post: null, // forma del GET /postulaciones/:token
  cargandoPost: false,
  errPost: null,
  err: null, // { texto, campo?, accion?: { etiqueta, a } }
  ocupado: false,
  honeypot: '',
  subidas: {}, // 'CLAVE:parte' → { estado: 'preparando'|'subiendo'|'error', pct, msg, prep }
  enviada: false,
}

const app = document.getElementById('app')
const archivoInput = document.getElementById('archivo')
const anuncio = document.getElementById('anuncio')
let pendienteSubida = null

const vacante = () => S.vacantes.find((v) => v.id === S.vacId) || null
const nombreVacante = (v) => v.titulo || v.puesto
const puestoTexto = () => {
  const v = vacante()
  return v ? nombreVacante(v) : S.d.puestoLibre || 'el puesto'
}
// El sueldo se publica SIEMPRE como aproximado y atado a la semana completa (decisión del dueño,
// 2026-11-30): ni «desde» ni cifra cerrada, que se leen como promesa de un mínimo. `sueldo_desde`
// del servidor ya no cambia el texto.
const sueldoTexto = (v) => `Alrededor de ${pesos(v.sueldo_semanal_neto)} libres por semana completa`
const sueldoFila = (v) => `Alrededor de ${pesos(v.sueldo_semanal_neto)}<small>libres por semana completa</small>`
const lugar = (v, extra) => [v.planta, v.ciudad, extra].filter(Boolean).join(' · ')

// ======================= Historial =======================

function estadoActual() {
  return { gx: 1, v: S.v, vacId: S.vacId, paso: S.paso, idx: S.idx, hoja: S.hoja }
}

function ir(v, extra = {}) {
  Object.assign(S, { v, err: null, ocupado: false }, extra)
  S.idx += 1
  S.hoja = false
  history.pushState(estadoActual(), '')
  persiste()
  pinta(true)
}

function reemplaza(v, extra = {}) {
  Object.assign(S, { v, err: null, ocupado: false }, extra)
  history.replaceState(estadoActual(), '')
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

window.addEventListener('popstate', (e) => {
  const st = e.state
  if (!st || !st.gx) {
    reemplaza('inicio', { idx: 0 })
    return
  }
  guarda()
  Object.assign(S, { v: st.v, vacId: st.vacId, paso: st.paso, idx: st.idx, hoja: !!st.hoja, err: null, ocupado: false })
  persiste()
  pinta(!st.hoja)
})

// ======================= Borrador =======================

function persiste() {
  if (S.enviada) return
  const enFlujo = S.v === 'paso'
  const b = borrador.leer()
  if (!enFlujo && !b) return
  borrador.guardar({ d: S.d, vacId: S.vacId, paso: enFlujo ? S.paso : b ? b.paso : 0, v: enFlujo ? 'paso' : b ? b.v : 'paso' })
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

// ======================= Piezas =======================

function barra(titulo) {
  if (!titulo) {
    return `<header class="barra"><div class="marca">${ISOTIPO}<span>GAINCO Empleos</span></div></header>`
  }
  return `<header class="barra">
    <md-icon-button data-a="atras" aria-label="Regresar">${UI.atras}</md-icon-button>
    <div class="titulo">${esc(titulo)}</div></header>`
}

function errorHtml() {
  if (!S.err) return ''
  const boton = S.err.accion
    ? `<md-text-button data-a="${esc(S.err.accion.a)}">${esc(S.err.accion.etiqueta)}</md-text-button>`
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

const opcionesDia = (sel) =>
  Array.from({ length: 31 }, (_, i) => `<md-select-option value="${i + 1}" ${String(sel) === String(i + 1) ? 'selected' : ''}><div slot="headline">${i + 1}</div></md-select-option>`).join('')
const opcionesMes = (sel) =>
  MESES.map((m, i) => `<md-select-option value="${i + 1}" ${String(sel) === String(i + 1) ? 'selected' : ''}><div slot="headline">${m[0].toUpperCase() + m.slice(1)}</div></md-select-option>`).join('')
function opcionesAnio(sel) {
  const hoy = new Date().getFullYear() // sólo para la lista de opciones
  return Array.from({ length: 60 }, (_, i) => hoy - 16 - i)
    .map((a) => `<md-select-option value="${a}" ${String(sel) === String(a) ? 'selected' : ''}><div slot="headline">${a}</div></md-select-option>`)
    .join('')
}
function campoFecha(pre, d, errCampo) {
  const e = (c) => (errCampo === 'fecha' && !d[c] ? 'error' : '')
  return `<div class="fecha">
    <md-outlined-select id="${pre}-dia" label="Día" ${e('dia')}>${opcionesDia(d.dia)}</md-outlined-select>
    <md-outlined-select id="${pre}-mes" label="Mes" ${e('mes')}>${opcionesMes(d.mes)}</md-outlined-select>
    <md-outlined-select id="${pre}-anio" class="anio" label="Año" ${e('anio')}>${opcionesAnio(d.anio)}</md-outlined-select>
  </div>`
}

function opcionesRadio(nombre, opciones, elegida) {
  return `<div class="opciones" role="radiogroup">${opciones
    .map(([valor, texto]) => {
      const id = `r-${nombre}-${valor}`
      const si = elegida === valor
      return `<label class="opcion ${si ? 'elegida' : ''}" for="${id}">
        <md-radio id="${id}" name="${nombre}" value="${esc(valor)}" ${si ? 'checked' : ''}></md-radio><span>${esc(texto)}</span></label>`
    })
    .join('')}</div>`
}

// ======================= Documentos =======================

const AYUDA_DOC = [
  [/domicilio/i, 'Recibo de luz, agua o gas.'],
  [/seguro social|nss/i, 'Hoja del IMSS.'],
  [/situaci[oó]n fiscal|constancia/i, 'La del SAT, con tu RFC.'],
]

function ayudaDoc(doc) {
  if (doc.obligatorio && esDeDosLados(doc)) return 'Tiene dos lados: toma una foto de cada uno. Si la tienes en PDF, súbela completa en el primero.'
  if (esDeDosLados(doc)) return 'Por los dos lados, o un PDF con los dos.'
  for (const [re, t] of AYUDA_DOC) if (re.test(doc.etiqueta) || re.test(doc.clave)) return t
  return 'Foto o PDF'
}

const solicitud = () => (S.post ? S.post.documentos.find((x) => x.obligatorio) : null)
const faltan = () => (S.post ? S.post.documentos.filter((x) => !x.completo).length : 0)
const subiendoAlgo = () => Object.values(S.subidas).some((s) => s.estado !== 'error')

// El servidor manda: con un PDF en la parte 1, `partes_requeridas` baja a 1 y la parte 2
// ya no se pide. Se pinta sólo hasta `partes_requeridas`.
function partesVisibles(doc) {
  const req = Math.max(1, Number(doc.partes_requeridas) || 1)
  const partes = doc.partes.filter((p) => p.parte <= req)
  return partes.length ? partes : doc.partes.slice(0, 1)
}

// Documento que el catálogo pide por dos lados (aunque ahora baste un PDF).
const esDeDosLados = (doc) => doc.partes_requeridas === 2 || doc.partes.length === 2

function nombreParte(doc, parte) {
  if (!esDeDosLados(doc)) return null
  if (parte.subido && parte.es_pdf && doc.partes_requeridas < 2) return 'Documento completo (PDF)'
  return parte.parte === 1 ? 'Lado de enfrente' : 'Lado de atrás'
}

function filaParte(doc, parte, grande) {
  const k = `${doc.clave}:${parte.parte}`
  const s = S.subidas[k]
  const nombre = nombreParte(doc, parte)
  const titulo = nombre || doc.etiqueta
  let estado = `<span class="estado">${UI.doc}</span>`
  let detalle = parte.subido ? `<small class="ok">Subido</small>` : `<small>${nombre ? 'Falta' : esc(ayudaDoc(doc))}</small>`
  let boton = ''
  let extra = ''
  if (parte.subido) estado = `<span class="estado si">${UI.ok}</span>`

  if (s && s.estado !== 'error') {
    const t = s.estado === 'preparando' ? 'Preparando la foto…' : `Subiendo… ${Math.round((s.pct || 0) * 100)}%`
    detalle = `<small data-texto-subida="${esc(k)}">${t}</small>`
    extra = `<md-linear-progress data-progreso="${esc(k)}" aria-label="Subiendo ${esc(titulo)}" ${s.estado === 'preparando' ? 'indeterminate' : `value="${s.pct || 0}"`}></md-linear-progress>`
  } else if (s && s.estado === 'error') {
    estado = `<span class="estado mal">${UI.alerta}</span>`
    detalle = `<small class="mal" role="alert">${esc(s.msg)}</small>`
    boton = s.prep
      ? `<md-filled-tonal-button class="chico" data-a="reintentar" data-k="${esc(k)}">Reintentar</md-filled-tonal-button>`
      : `<md-filled-tonal-button class="chico" data-a="subir" data-clave="${esc(doc.clave)}" data-parte="${parte.parte}">Elegir otro</md-filled-tonal-button>`
  } else if (parte.subido) {
    boton = `<md-filled-tonal-button class="chico" data-a="subir" data-clave="${esc(doc.clave)}" data-parte="${parte.parte}" aria-label="Cambiar ${esc(titulo)}">Cambiar</md-filled-tonal-button>`
  } else if (!grande) {
    boton = `<md-filled-tonal-button class="chico" data-a="subir" data-clave="${esc(doc.clave)}" data-parte="${parte.parte}" aria-label="Subir ${esc(titulo)}">Subir</md-filled-tonal-button>`
  }
  const principal =
    grande && !parte.subido && !s
      ? `<md-filled-button class="ancho" data-a="subir" data-clave="${esc(doc.clave)}" data-parte="${parte.parte}">${UI.camara.replace('<svg', '<svg slot="icon"')}Tomar foto del ${esc((nombre || 'documento').toLowerCase())}</md-filled-button>`
      : ''
  return `<div class="parte"><div class="fila">${estado}<div class="n">${esc(titulo)}${detalle}</div>${boton}</div>${extra}${principal}</div>`
}

function tarjetaDoc(doc, destacado) {
  const partes = partesVisibles(doc)
  const doble = esDeDosLados(doc)
  const clase = `doc ${destacado ? 'destacado' : ''} ${doc.completo && !destacado ? 'listo' : ''}`
  if (!doble && !destacado) return `<div class="${clase}">${filaParte(doc, partes[0], false)}</div>`
  return `<div class="${clase}">
    ${destacado ? `<span class="etiqueta">Obligatorio</span>` : ''}
    <div class="titulo-doc">${esc(doc.etiqueta)}<small>${esc(ayudaDoc(doc))}</small></div>
    ${partes.map((p, i) => (i ? '<div class="separador"></div>' : '') + filaParte(doc, p, destacado)).join('')}
  </div>`
}

function listaDocs() {
  if (!S.post) return ''
  const sol = solicitud()
  const otros = S.post.documentos.filter((x) => x !== sol)
  return `${sol ? tarjetaDoc(sol, true) : ''}
    ${otros.length ? `<h2>Otros documentos</h2><p class="sub">Sube los que tengas a la mano. Los demás, después.</p>` : ''}
    ${otros.map((x) => tarjetaDoc(x, false)).join('')}`
}

// ======================= Vistas =======================

const V = {
  cargando: () => ({
    html: `${barra()}<main class="contenido"><div class="cargando"><md-circular-progress indeterminate aria-label="Cargando"></md-circular-progress><p>Cargando vacantes…</p></div></main>`,
  }),

  pausa: () => {
    const wa = CONTACTO
      ? `<md-filled-button class="whatsapp ancho" href="https://wa.me/${CONTACTO.replace(/\D/g, '')}" target="_blank" rel="noopener">${UI.whatsapp.replace('<svg', '<svg slot="icon"')}Escríbenos por WhatsApp</md-filled-button>`
      : ''
    if (S.caido) {
      return {
        html: `${barra()}<main class="contenido centro">
          <img class="logo-pausa" src="/logo-gainco-color.svg" alt="GAINCO">
          <span class="circulo">${UI.alerta}</span>
          <h1 tabindex="-1">No pudimos cargar las vacantes</h1>
          <p class="sub">Puede ser la señal de tu teléfono o una falla de nuestro lado. Lo que ya hayas escrito no se pierde.</p>
          ${CONTACTO ? `<p class="sub">Si sigue sin abrir, escríbenos y te ayudamos.</p>` : ''}
        </main>
        <div class="pie"><md-filled-button data-a="recargar">${UI.reintentar.replace('<svg', '<svg slot="icon"')}Intentar de nuevo</md-filled-button>${wa ? wa.replace('md-filled-button class="whatsapp ancho"', 'md-filled-tonal-button class="ancho"').replace('</md-filled-button>', '</md-filled-tonal-button>') : ''}</div>`,
      }
    }
    return {
      html: `${barra()}<main class="contenido centro">
        <img class="logo-pausa" src="/logo-gainco-color.svg" alt="GAINCO">
        <span class="circulo">${UI.reloj}</span>
        <h1 tabindex="-1">Por el momento no estamos recibiendo postulaciones</h1>
        <p class="sub">Gracias por tu interés en GAINCO. Estamos haciendo una pausa en la recepción de nuevas postulaciones. Vuelve pronto${CONTACTO ? ' o escríbenos por WhatsApp si tienes dudas' : ''}.</p>
      </main>
      <div class="pie">${wa}<md-filled-tonal-button data-a="regreso">Ya me postulé: subir documentos</md-filled-tonal-button></div>`,
    }
  },

  inicio: () => {
    const tarjetas = S.vacantes
      .map(
        (v) => `<button type="button" class="tarjeta" data-a="ver" data-id="${esc(v.id)}"><md-ripple></md-ripple>${icono(v)}
        <span class="cuerpo"><span class="puesto">${esc(nombreVacante(v))}</span><span class="lugar">${esc(lugar(v, turnoTexto(v.turno)))}</span>
        ${v.sueldo_semanal_neto != null ? `<span class="pago">${sueldoTexto(v)}</span>` : ''}</span>
        <span class="flecha">${UI.siguiente}</span></button>`,
      )
      .join('')
    return {
      html: `${barra()}<main class="contenido">
        <div><h1 tabindex="-1">Trabajo en planta, con pago cada semana</h1><p class="sub" style="margin-top:8px">Elige un puesto y mándanos tus datos desde tu teléfono.</p></div>
        <md-filled-tonal-button class="ancho" data-a="regreso">Ya me postulé: subir documentos</md-filled-tonal-button>
        <h2>Vacantes de hoy</h2>
        ${S.vacantes.length ? tarjetas : `<p class="nota">Hoy no hay vacantes publicadas. Déjanos tus datos y te llamamos cuando haya una.</p>`}
        <button type="button" class="tarjeta" data-a="libre"><md-ripple></md-ripple>${icono(null)}<span class="cuerpo"><span class="puesto">No veo mi puesto</span><span class="lugar">Déjanos tus datos y te llamamos cuando haya uno.</span></span><span class="flecha">${UI.siguiente}</span></button>
      </main>`,
    }
  },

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
        ${filas.length ? `<dl class="datos">${filas.map((f) => `<div class="${f[2] === 'largo' ? 'apilado' : ''}"><dt>${f[0]}</dt><dd class="${f[2] || ''}">${f[1]}</dd></div>`).join('')}</dl>` : ''}
        ${linea ? `<p class="ayuda" style="margin-top:-6px">${linea}</p>` : ''}
        ${v.requisitos && v.requisitos.length ? `<h2>Lo que necesitas</h2><ul class="lista">${v.requisitos.map((r) => `<li>${UI.ok}<span>${esc(r)}</span></li>`).join('')}</ul>` : ''}
        <h2>Lo que ofrecemos</h2><div class="ofrece">${OFRECE.map((o) => `<div>${DIBUJOS[o[0]]}<span>${o[1]}</span></div>`).join('')}</div>
        <h2>Cómo es el proceso para entrar</h2>${proceso(false, v.requiere_probeta)}
      </main><div class="pie"><md-filled-button data-a="empezar">Postularme</md-filled-button></div>`,
    }
  },

  paso: () => {
    const p = PASOS[S.paso]
    const d = S.d
    const ec = S.err && S.err.campo
    const er = (c) => (ec === c ? 'error' : '')
    let c = ''
    if (p === 'nombre') {
      c = `${!vacante() ? `<md-outlined-text-field id="f-puesto" label="¿Qué puesto buscas?" value="${esc(d.puestoLibre)}" ${er('puesto')}></md-outlined-text-field>
          <div class="bloque"><p class="pregunta" id="q-ciudad">¿En qué ciudad quieres trabajar?</p>${opcionesRadio('ciudad', CIUDADES.map((x) => [x, x]), d.ciudad)}</div>` : ''}
        <h1 tabindex="-1">¿Cómo te llamas?</h1>
        <md-outlined-text-field id="f-nombre" label="Nombre completo" autocomplete="name" autocapitalize="words" supporting-text="Como viene en tu INE." value="${esc(d.nombre)}" ${er('nombre')}></md-outlined-text-field>
        <div class="trampa" aria-hidden="true"><label>No llenes este campo<input id="f-website" name="website" tabindex="-1" autocomplete="off"></label></div>
        <div class="aviso-caja">
          <label class="casilla"><md-checkbox id="f-acepto" touch-target="wrapper" ${d.acepto ? 'checked' : ''} aria-describedby="t-acepto"></md-checkbox><span id="t-acepto">Acepto que GAINCO use mis datos para ofrecerme trabajo.</span></label>
          <md-text-button data-a="aviso">Leer el aviso de privacidad</md-text-button>
        </div>`
    }
    if (p === 'telefono') {
      c = `<h1 tabindex="-1">¿A qué número te llamamos?</h1>
        <md-outlined-text-field id="f-tel" label="Teléfono celular" type="tel" inputmode="numeric" autocomplete="tel-national" supporting-text="Con este número podrás volver a entrar después." value="${esc(d.tel)}" ${er('tel')}></md-outlined-text-field>`
    }
    if (p === 'nacimiento') {
      c = `<h1 tabindex="-1">¿Cuándo naciste?</h1>${campoFecha('f', d, ec)}`
    }
    if (p === 'empresas') {
      c = `<h1 tabindex="-1">¿En qué empresas has trabajado?</h1><p class="sub">Empieza por la más reciente.</p>
        ${d.empresas
          .map(
            (x, i) => `<div class="empresa"><div class="e"><b>${esc(x.empresa)}</b><small>${esc((TIEMPOS.find((t) => t[0] === x.tiempo) || [])[1] || '')}</small></div>
            <md-text-button data-a="quitar" data-i="${i}" aria-label="Quitar ${esc(x.empresa)}">Quitar</md-text-button></div>`,
          )
          .join('')}
        ${d.primerEmpleo ? '' : `<md-outlined-text-field id="f-emp" label="Nombre de la empresa" value="${esc(d.empTmp)}" ${er('emp')}></md-outlined-text-field>
          <md-outlined-select id="f-emp-t" label="¿Cuánto tiempo?">${TIEMPOS.map((t) => `<md-select-option value="${t[0]}" ${d.empTiempo === t[0] ? 'selected' : ''}><div slot="headline">${t[1]}</div></md-select-option>`).join('')}</md-outlined-select>
          <md-filled-tonal-button class="ancho" data-a="agregar">+ Agregar ${d.empresas.length ? 'otra ' : ''}empresa</md-filled-tonal-button>`}
        ${d.empresas.length ? '' : `<label class="casilla"><md-checkbox id="f-primer" touch-target="wrapper" ${d.primerEmpleo ? 'checked' : ''}></md-checkbox><span>Este sería mi primer trabajo</span></label>`}`
    }
    if (p === 'experiencia') {
      c = `<h1 tabindex="-1">¿Cuánta experiencia tienes como ${esc(puestoTexto())}?</h1>
        ${opcionesRadio('exp', EXPERIENCIA, d.exp)}
        <md-outlined-text-field id="f-exp-t" type="textarea" rows="4" label="Cuéntanos qué sabes hacer" value="${esc(d.expTexto)}" ${er('expTexto')}></md-outlined-text-field>`
    }
    if (p === 'documentos') {
      c = `<h1 tabindex="-1">Tus documentos</h1><p class="sub">Tómales foto con tu teléfono. Que se lean bien.</p><div class="docs" id="docs">${listaDocs()}</div>`
    }
    if (p === 'enviar') {
      const v = vacante()
      const exp = (EXPERIENCIA.find((x) => x[0] === d.exp) || [])[1] || ''
      const total = S.post ? S.post.documentos.length : 0
      c = `<h1 tabindex="-1">Revisa y envía</h1><dl class="datos">
        <div><dt>Puesto</dt><dd>${esc(v ? nombreVacante(v) : d.puestoLibre)}${v ? `<small>${esc(lugar(v))}</small>` : d.ciudad ? `<small>${esc(d.ciudad)}</small>` : ''}</dd></div>
        <div><dt>Nombre</dt><dd>${esc(d.nombre.trim())}</dd></div>
        <div><dt>Teléfono</dt><dd>${esc(telefonoBonito(d.tel))}</dd></div>
        <div><dt>Nacimiento</dt><dd>${esc(fechaLarga(fechaIso(d.dia, d.mes, d.anio)))}</dd></div>
        <div><dt>Empresas</dt><dd>${d.primerEmpleo ? 'Primer trabajo' : esc(d.empresas.map((x) => x.empresa).join(', '))}</dd></div>
        <div><dt>Experiencia</dt><dd>${esc(exp)}</dd></div>
        <div><dt>Documentos</dt><dd>${total - faltan()} de ${total}</dd></div></dl>
        <p class="ayuda">Si algo está mal, toca «Regresar» arriba para corregirlo.</p>`
    }
    const v = vacante()
    const titulo = v ? `${nombreVacante(v)} · ${[v.planta, v.ciudad].filter(Boolean).join(' ')}` : 'Tu postulación'
    const ultimo = p === 'enviar'
    let etiqueta = ultimo ? 'Enviar mi postulación' : p === 'documentos' && faltan() ? 'Seguir, subo el resto después' : 'Siguiente'
    if (S.ocupado) etiqueta = ultimo ? 'Enviando…' : 'Guardando…'
    else if (S.err && S.err.red) etiqueta = 'Intentar de nuevo'
    const pct = (S.paso + 1) / PASOS.length
    return {
      html: `${barra(titulo)}<div class="progreso"><md-linear-progress value="${pct}" aria-label="Paso ${S.paso + 1} de ${PASOS.length}"></md-linear-progress></div>
        <main class="contenido"><p class="paso-n">Paso ${S.paso + 1} de ${PASOS.length}</p>${c}${errorHtml()}</main>
        <div class="pie" id="pie"><md-filled-button data-a="siguiente" ${S.ocupado ? 'disabled' : ''}>${esc(etiqueta)}</md-filled-button></div>`,
    }
  },

  listo: () => {
    const n = faltan()
    const nombre = (S.post && S.post.nombre_pila) || S.d.nombre.trim().split(/\s+/)[0] || ''
    const tel = limpiaTelefono(S.d.tel)
    const v = vacante()
    return {
      html: `${barra()}<main class="contenido centro">
        <span class="palomota">${UI.ok}</span>
        <h1 tabindex="-1">Listo${nombre ? `, ${esc(nombre)}` : ''}. Recibimos tus datos.</h1>
        <p class="sub">${tel.length === 10 ? `Recursos Humanos te va a llamar al <b class="nowrap">${esc(telefonoBonito(tel))}</b>.` : 'Recursos Humanos te va a llamar.'}</p>
        ${n ? `<p class="nota">Te faltan <b>${n} ${n === 1 ? 'documento' : 'documentos'}</b>. Puedes subirlos cuando los tengas: entra a esta misma página y toca «Ya me postulé».</p>` : `<p class="nota">Ya tenemos todos tus documentos.</p>`}
        <div class="izq"><h2>Lo que sigue</h2>${proceso(true, v && v.requiere_probeta)}</div>
      </main><div class="pie">${n ? `<md-filled-button data-a="mios">Subir documentos ahora</md-filled-button>` : ''}<md-text-button data-a="inicio">Ver más vacantes</md-text-button></div>`,
    }
  },

  regreso: () => ({
    html: `${barra('Ya me postulé')}<main class="contenido">
      <h1 tabindex="-1">Entra con tus datos</h1><p class="sub">Los mismos que pusiste al postularte.</p>
      <md-outlined-text-field id="r-tel" label="Teléfono celular" type="tel" inputmode="numeric" autocomplete="tel-national" value="${esc(S.d.tel)}" ${S.err && S.err.campo === 'tel' ? 'error' : ''}></md-outlined-text-field>
      <div class="bloque"><p class="pregunta">Fecha en que naciste</p>${campoFecha('r', S.d, S.err && S.err.campo)}</div>
      ${errorHtml()}</main>
      <div class="pie"><md-filled-button data-a="entrar" ${S.ocupado ? 'disabled' : ''}>${S.ocupado ? 'Entrando…' : S.err && S.err.red ? 'Intentar de nuevo' : 'Entrar'}</md-filled-button></div>`,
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
    let pie
    if (!enviada) {
      pie = `<md-filled-button data-a="enviar-mios" ${S.ocupado ? 'disabled' : ''}>${S.ocupado ? 'Enviando…' : 'Enviar mi postulación'}</md-filled-button>`
    } else {
      pie = `<md-${n ? 'filled-tonal' : 'filled'}-button data-a="terminar">Terminar</md-${n ? 'filled-tonal' : 'filled'}-button>`
    }
    return {
      html: `${barra('Mis documentos')}<main class="contenido">
        <h1 tabindex="-1">${n ? `Te ${n === 1 ? 'falta 1 documento' : `faltan ${n} documentos`}` : 'Ya tenemos todo'}</h1>
        <p class="sub">${n ? 'Sube los que tengas. Se guardan solos.' : 'Gracias. Recursos Humanos te va a llamar.'}</p>
        ${!enviada ? `<p class="nota aviso">Tu postulación todavía no está enviada. Cuando subas tu solicitud de empleo, toca «Enviar mi postulación».</p>` : ''}
        <div class="docs" id="docs">${listaDocs()}</div>${errorHtml()}</main>
        <div class="pie" id="pie">${pie}</div>`,
    }
  },
}

function hojaAviso() {
  return `<div class="hoja" data-a="cerrar-fondo"><div class="panel" role="dialog" aria-modal="true" aria-labelledby="t-aviso" tabindex="-1">
    <span class="agarradera" aria-hidden="true"></span>
    <h2 id="t-aviso">Aviso de privacidad</h2>
    <p><b>GALAZ INGENIERIA Y CONSTRUCCION S.A. DE C.V.</b> (GAINCO), con domicilio en Zaragoza 210, Zona Centro, 25700, Monclova, Coahuila, es responsable de tus datos personales.</p>
    <p>Usamos tu nombre, teléfono, fecha de nacimiento, experiencia laboral y los documentos que subas sólo para evaluar tu postulación y, si te contratamos, para integrar tu expediente.</p>
    <p>No los vendemos ni los compartimos con terceros, salvo con la planta donde trabajarías cuando sea necesario para tu ingreso.</p>
    <p>Puedes pedir ver, corregir o borrar tus datos escribiendo a <a href="mailto:info@gainco.mx">info@gainco.mx</a>.</p>
    <p class="ayuda">Versión del ${esc(fechaLarga(S.avisoVersion) || S.avisoVersion)}.</p>
    <md-filled-button class="ancho" data-a="cerrar">Entendido</md-filled-button></div></div>`
}

// ======================= Pintar =======================

function normaliza() {
  if (S.v === 'detalle' && !vacante()) S.v = 'inicio'
  if (S.v === 'paso') {
    if (S.enviada) S.v = 'inicio'
    else if (S.vacId && !vacante()) S.v = 'inicio'
    else if (S.paso >= P_DOCUMENTOS && (!S.token || !S.post)) S.paso = Math.min(S.paso, P_EXPERIENCIA)
  }
  // La pausa sólo apaga el ALTA (el servidor sigue aceptando documentos y envío): quien ya
  // tiene su borrador en documentos o en revisar puede terminar.
  const yaEmpezo = S.v === 'paso' && S.paso >= P_DOCUMENTOS && S.token && S.post
  if ((S.v === 'inicio' || S.v === 'detalle' || S.v === 'paso') && !S.abiertas && !yaEmpezo) S.v = 'pausa'
}

function pinta(cambioDeVista) {
  normaliza()
  const vista = V[S.v] || V.inicio
  const { html } = vista()
  app.innerHTML = html + (S.hoja ? hojaAviso() : '')
  if (S.hoja) {
    const panel = app.querySelector('.hoja .panel')
    if (panel) panel.focus({ preventScroll: true })
    return
  }
  if (cambioDeVista) {
    window.scrollTo(0, 0)
    const h1 = app.querySelector('h1')
    if (h1 && S.v !== 'cargando') h1.focus({ preventScroll: true })
  }
  if (S.err) {
    // Después de que los campos M3 terminen de medirse, o el aviso queda bajo el pie fijo.
    setTimeout(muestraError, 80)
  }
  if (S.v === 'mios' && !S.post && !S.cargandoPost && !S.errPost) cargaPostulacion()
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

// Un aviso de la pantalla de documentos ya no aplica en cuanto se toca un documento.
function quitaError() {
  if (!S.err) return
  S.err = null
  const e = document.getElementById('error')
  if (e) e.remove()
}

// Repinta sólo la lista de documentos y el pie (subidas): no mueve el scroll ni el foco.
function repintaDocs() {
  const docs = document.getElementById('docs')
  if (!docs) return
  docs.innerHTML = listaDocs()
  const pie = document.getElementById('pie')
  if (pie) {
    const tmp = document.createElement('div')
    tmp.innerHTML = V[S.v]().html
    const nuevo = tmp.querySelector('#pie')
    if (nuevo) pie.innerHTML = nuevo.innerHTML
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

function mensajeError(e, contexto) {
  if (!e || e.status === undefined) return { texto: 'Algo salió mal. Intenta de nuevo.' }
  if (e.status === 0) return { texto: 'No hay conexión. Revisa la señal de tu teléfono y vuelve a intentar. Lo que escribiste no se pierde.', red: true }
  if (e.code === 'DEMASIADOS_INTENTOS') return { texto: 'Demasiados intentos. Espera 15 minutos y vuelve a intentar.' }
  if (e.status === 429) return { texto: 'Hiciste muchos intentos seguidos. Espera unos minutos y vuelve a intentar.' }
  if (e.code === 'POSTULACIONES_PAUSADAS' || e.status === 503) return { texto: 'Por el momento no estamos recibiendo postulaciones.', pausa: true }
  if (e.code === 'EDAD_MINIMA') return { texto: 'Necesitas tener 18 años o más para postularte. Revisa tu fecha de nacimiento.', accion: { etiqueta: 'Corregir fecha de nacimiento', a: 'ir-fecha' } }
  if (e.code === 'POSTULACION_YA_EXISTE') {
    return {
      texto: `Ya hay una postulación con el teléfono ${telefonoBonito(S.d.tel)}, pero con otra fecha de nacimiento. Si ya te postulaste, entra con tus datos para subir tus documentos.`,
      accion: { etiqueta: 'Ir a «Ya me postulé»', a: 'ir-regreso' },
    }
  }
  if (e.code === 'SOLICITUD_INCOMPLETA') return { texto: 'Falta tu solicitud de empleo llena. Sube los dos lados o un PDF para poder enviar.' }
  if (e.code === 'POSTULACION_NO_ENCONTRADA' || (e.status === 404 && contexto === 'acceso'))
    return { texto: 'No encontramos una postulación con esos datos. Revisa tu teléfono y tu fecha de nacimiento.' }
  if (contexto === 'alta' && (e.status === 404 || (e.status === 400 && e.field === 'vacante_id'))) return { texto: 'Esa vacante ya no está disponible. Regresa al inicio para ver las vacantes de hoy.', accion: { etiqueta: 'Ver vacantes', a: 'inicio' } }
  if (e.status === 400 || e.status === 422) return { texto: 'Revisa tus datos: algo no quedó bien escrito. Si sigue fallando, intenta más tarde.' }
  return { texto: 'Algo falló de nuestro lado. Intenta de nuevo en un momento.' }
}

function mensajeSubida(e) {
  if (e && e.code === 'MUY_GRANDE') return 'Este archivo pesa más de 10 MB. Toma una foto nueva o elige otro archivo.'
  if (e && (e.code === 'NO_SE_LEE' || e.code === 'TIPO')) return 'No pudimos leer este archivo. Toma una foto nueva o elige un PDF.'
  if (!e || e.status === undefined) return 'No se pudo subir. Intenta de nuevo.'
  if (e.status === 0) return 'Se cortó la conexión. Toca «Reintentar».'
  if (e.status === 413 || e.code === 'FILE_UPLOAD_ERROR') return 'Este archivo pesa más de 10 MB o no se pudo recibir. Toma una foto nueva o elige otro archivo.'
  if (e.code === 'BUSINESS_RULE_VIOLATION') return 'Llegaste al máximo de 40 archivos para tu postulación. Si necesitas cambiar algo, llámanos o escríbenos.'
  if (e.status === 415 || e.status === 400) return 'Este archivo no se puede usar. Sube una foto o un PDF.'
  if (e.status === 429) return 'Muchos intentos seguidos. Espera unos minutos y toca «Reintentar».'
  if (e.status === 404) return 'Tu postulación no se encontró. Entra de nuevo en «Ya me postulé».'
  return 'No se pudo subir. Toca «Reintentar».'
}

// ======================= Validación por paso =======================

function valida() {
  const p = PASOS[S.paso]
  const d = S.d
  if (p === 'nombre') {
    if (!vacante() && !d.puestoLibre.trim()) return { texto: 'Escribe qué puesto buscas.', campo: 'puesto' }
    if (!vacante() && !d.ciudad) return { texto: 'Elige en qué ciudad quieres trabajar.', campo: 'ciudad' }
    if (d.nombre.trim().split(/\s+/).filter(Boolean).length < 2) return { texto: 'Escribe tu nombre y tus apellidos.', campo: 'nombre' }
    if (!d.acepto) return { texto: 'Marca la casilla para aceptar el aviso de privacidad.', campo: 'acepto' }
  }
  if (p === 'telefono' && limpiaTelefono(d.tel).length !== 10) return { texto: 'El teléfono debe tener 10 dígitos.', campo: 'tel' }
  if (p === 'nacimiento') {
    if (!d.dia || !d.mes || !d.anio) return { texto: 'Elige día, mes y año.', campo: 'fecha' }
    if (!fechaValida(d.dia, d.mes, d.anio)) return { texto: 'Esa fecha no existe. Revisa el día y el mes.', campo: 'fecha' }
    if (edadAproximada(d.dia, d.mes, d.anio) < 18) return { texto: 'Necesitas tener 18 años o más para postularte.', campo: 'fecha' }
  }
  if (p === 'empresas') {
    agregaEmpresa()
    if (!d.empresas.length && !d.primerEmpleo) return { texto: 'Escribe al menos una empresa, o marca que es tu primer trabajo.', campo: 'emp' }
  }
  if (p === 'experiencia') {
    if (!d.exp) return { texto: 'Elige cuánta experiencia tienes.', campo: 'exp' }
    if (d.expTexto.trim().length < 3) return { texto: 'Escribe qué sabes hacer.', campo: 'expTexto' }
  }
  if (p === 'documentos') {
    if (subiendoAlgo()) return { texto: 'Espera a que terminen de subir tus documentos.' }
    if (!S.post || !S.post.solicitud_completa) return { texto: 'Sube los dos lados de tu solicitud de empleo para continuar.' }
  }
  return null
}

function agregaEmpresa() {
  const nombre = S.d.empTmp.trim()
  if (!nombre || S.d.primerEmpleo) return false
  S.d.empresas.push({ empresa: nombre, tiempo: S.d.empTiempo || 'menos_1' })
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

async function crearBorrador() {
  S.ocupado = true
  S.err = null
  pinta(false)
  try {
    const data = await api.crearPostulacion(cuerpoAlta())
    S.token = data.token
    tokenGuardado.guardar(data.token)
    S.post = data.postulacion
    if (S.post && S.post.enviada) {
      // Ya la había enviado desde este teléfono: no se pisa nada, se lleva a sus documentos.
      S.enviada = true
      borrador.borrar()
      S.ocupado = false
      reemplaza('mios')
      return
    }
    ir('paso', { paso: P_DOCUMENTOS })
  } catch (e) {
    S.ocupado = false
    const m = mensajeError(e, 'alta')
    if (m.pausa) {
      S.abiertas = false
      reemplaza('pausa')
      return
    }
    S.err = m
    pinta(false)
  }
}

async function enviar(desdeMios) {
  S.ocupado = true
  S.err = null
  pinta(false)
  try {
    const data = await api.enviar(S.token)
    if (data && data.documentos) S.post = data
    else S.post = await api.postulacion(S.token)
    S.enviada = true
    borrador.borrar()
    S.ocupado = false
    if (desdeMios) reemplaza('listo')
    else ir('listo')
  } catch (e) {
    S.ocupado = false
    S.err = mensajeError(e, 'enviar')
    if (e.code === 'SOLICITUD_INCOMPLETA' && !desdeMios) S.err.accion = { etiqueta: 'Subir mi solicitud', a: 'ir-docs' }
    pinta(false)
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
      tokenGuardado.borrar()
      S.token = null
      reemplaza('regreso')
      return
    }
    S.errPost = mensajeError(e).texto
  }
  if (S.v === 'mios') pinta(false)
}

async function entrar() {
  const tel = limpiaTelefono(document.getElementById('r-tel').value)
  S.d.tel = document.getElementById('r-tel').value
  S.d.dia = document.getElementById('r-dia').value
  S.d.mes = document.getElementById('r-mes').value
  S.d.anio = document.getElementById('r-anio').value
  if (tel.length !== 10) {
    S.err = { texto: 'Escribe tu teléfono de 10 dígitos.', campo: 'tel' }
    return pinta(false)
  }
  if (!fechaValida(S.d.dia, S.d.mes, S.d.anio)) {
    S.err = { texto: 'Elige el día, el mes y el año en que naciste.', campo: 'fecha' }
    return pinta(false)
  }
  S.ocupado = true
  S.err = null
  pinta(false)
  try {
    const data = await api.acceso(tel, fechaIso(S.d.dia, S.d.mes, S.d.anio))
    S.token = data.token
    tokenGuardado.guardar(data.token)
    S.post = null
    S.errPost = null
    S.ocupado = false
    reemplaza('mios')
  } catch (e) {
    S.ocupado = false
    S.err = mensajeError(e, 'acceso')
    pinta(false)
  }
}

async function subir(clave, parte, file) {
  const k = `${clave}:${parte}`
  quitaError()
  S.subidas[k] = { estado: 'preparando', pct: 0 }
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
async function intentaSubida(k) {
  const s = S.subidas[k]
  if (!s || !s.prep) return
  const [clave, parte] = k.split(':')
  s.estado = 'subiendo'
  s.pct = 0
  s.msg = null
  repintaDocs()
  enVuelo += 1
  if (enVuelo > 1) hubConcurrencia = true
  try {
    const data = await api.subirDocumento(S.token, clave, Number(parte), s.prep.blob, s.prep.nombre, (p) => {
      s.pct = p
      const barraP = app.querySelector(`[data-progreso="${k}"]`)
      if (barraP) barraP.value = p
      const txt = app.querySelector(`[data-texto-subida="${k}"]`)
      if (txt) txt.textContent = `Subiendo… ${Math.round(p * 100)}%`
    })
    delete S.subidas[k]
    if (data && data.documentos) S.post = data
    const doc = S.post.documentos.find((x) => x.clave === clave)
    avisa(`${doc ? doc.etiqueta : 'Documento'}: subido.`)
  } catch (e) {
    S.subidas[k] = { ...s, estado: 'error', msg: mensajeSubida(e), prep: e.status === 413 || e.status === 415 || e.status === 400 ? null : s.prep }
    avisa(S.subidas[k].msg)
  }
  enVuelo -= 1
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

// ======================= Eventos =======================

const ACCIONES = {
  atras: () => regresar(),
  ver: (el) => ir('detalle', { vacId: el.dataset.id }),
  libre: () => ir('paso', { vacId: null, paso: 0 }),
  empezar: () => ir('paso', { paso: 0 }),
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
  recargar: () => location.reload(),
  siguiente: () => {
    if (S.ocupado) return
    const m = valida()
    if (m) {
      S.err = m
      return pinta(false)
    }
    S.err = null
    if (S.paso === P_EXPERIENCIA) return crearBorrador()
    if (PASOS[S.paso] === 'enviar') return enviar(false)
    ir('paso', { paso: S.paso + 1 })
  },
  'enviar-mios': () => {
    if (S.ocupado) return
    if (subiendoAlgo()) {
      S.err = { texto: 'Espera a que terminen de subir tus documentos.' }
      return pinta(false)
    }
    if (!S.post.solicitud_completa) {
      S.err = { texto: 'Sube los dos lados de tu solicitud de empleo para poder enviar.' }
      return pinta(false)
    }
    enviar(true)
  },
  agregar: () => {
    if (!agregaEmpresa()) {
      S.err = { texto: 'Escribe el nombre de la empresa.', campo: 'emp' }
      return pinta(false)
    }
    S.err = null
    persiste()
    pinta(false)
    const f = document.getElementById('f-emp')
    if (f) f.focus()
  },
  quitar: (el) => {
    S.d.empresas.splice(Number(el.dataset.i), 1)
    persiste()
    pinta(false)
  },
  subir: (el) => {
    pendienteSubida = { clave: el.dataset.clave, parte: Number(el.dataset.parte) }
    archivoInput.value = ''
    archivoInput.click()
  },
  reintentar: (el) => intentaSubida(el.dataset.k),
  aviso: () => {
    S.hoja = true
    history.pushState(estadoActual(), '')
    pinta(false)
  },
  cerrar: () => history.back(),
  'cerrar-fondo': (el, e) => {
    if (e.target === el) history.back()
  },
  entrar: () => {
    if (!S.ocupado) entrar()
  },
  'ir-fecha': () => {
    const pasos = S.paso - PASOS.indexOf('nacimiento')
    if (pasos > 0) history.go(-pasos)
  },
  'ir-docs': () => {
    const pasos = S.paso - P_DOCUMENTOS
    if (pasos > 0) history.go(-pasos)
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
    return
  }
  guarda()
  persisteLuego()
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.hoja) history.back()
})

archivoInput.addEventListener('change', () => {
  const f = archivoInput.files && archivoInput.files[0]
  if (f && pendienteSubida) subir(pendienteSubida.clave, pendienteSubida.parte, f)
  pendienteSubida = null
})

// ======================= Arranque =======================

function reanuda() {
  const b = borrador.leer()
  if (!b || !b.d || b.v !== 'paso') return false
  S.d = { ...datosVacios(), ...b.d }
  S.vacId = b.vacId || null
  if (S.vacId && !vacante()) {
    S.vacId = null
    return false // la vacante ya no está: se queda con los datos y empieza en el inicio
  }
  let paso = Math.max(0, Math.min(Number(b.paso) || 0, PASOS.length - 1))
  if (paso >= P_DOCUMENTOS && !S.token) paso = P_EXPERIENCIA
  // Se reconstruye la pila para que «Regresar» recorra los pasos anteriores.
  if (S.vacId) {
    S.idx += 1
    S.v = 'detalle'
    history.pushState(estadoActual(), '')
  }
  for (let i = 0; i <= paso; i++) {
    S.idx += 1
    S.v = 'paso'
    S.paso = i
    history.pushState(estadoActual(), '')
  }
  return true
}

export async function arranca() {
  S.v = 'cargando'
  history.replaceState(estadoActual(), '')
  pinta(false)
  try {
    const data = await api.vacantes()
    S.abiertas = data.postulaciones_abiertas === true
    S.vacantes = Array.isArray(data.vacantes) ? data.vacantes : []
    if (data.aviso_version) S.avisoVersion = data.aviso_version
  } catch {
    S.caido = true
    S.v = 'pausa'
    history.replaceState(estadoActual(), '')
    pinta(true)
    return
  }
  S.v = S.abiertas ? 'inicio' : 'pausa'
  history.replaceState(estadoActual(), '')
  const b = borrador.leer()
  const puedeReanudar = S.abiertas || (b && b.v === 'paso' && Number(b.paso) >= P_DOCUMENTOS && S.token)
  if (puedeReanudar && reanuda()) {
    if (S.paso >= P_DOCUMENTOS) {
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
    pinta(true)
    return
  }
  pinta(true)
}
