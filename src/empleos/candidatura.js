// Vista «Tus documentos» para una candidatura de Reclutamiento que entra por el enlace de
// WhatsApp `https://empleos.gainco.mx/#d=<token>` (Suite/.agent-workspace/empleos-publico/
// CONTRATO-VISTA-CANDIDATURA-E3.md, v0.3).
//
// - El token vive en memoria (la variable `C.token`): nunca en localStorage, en el historial, en
//   la URL ni en el DOM. Se quita de la barra con `replaceState` antes de pedir nada. Única
//   excepción (contrato §2, dueño 1 dic): mientras el selector de archivos está abierto, el token
//   se guarda en sessionStorage en una clave PROPIA (`enlaceDocs`, 10 min; `app.js` no la conoce
//   y no la borra), porque Android puede recargar la página al abrir la cámara. Se borra en
//   cuanto la página sigue viva (change, cancel, foco, visibilidad, pageshow), en `pagehide` con
//   la página a la vista (recarga o navegación voluntaria) y al arrancar con él, ANTES de pedir
//   nada (se usa una sola vez).
// - No toca la postulación de ese teléfono (borrador, token, «¿Eres …?»): `main.js` arranca esta
//   vista EN LUGAR de `arranca()` de la postulación.
// - Pinta la lista que manda el servidor (no el catálogo fijo), primero lo que falta o hay que
//   repetir. Sin botón de enviar: cada archivo cuenta al subirlo y RH lo revisa.
// - Al recargar sin el fragmento se pierde la sesión (es lo que pide el contrato): una marca sin
//   token (`vistaDocs`) hace que se vea «vuelve a entrar desde el mensaje de WhatsApp» en lugar
//   de la portada (una sola vez). Si Android recarga la página al abrir la
//   cámara, el token guardado deja seguir donde se quedó; sin token válido y vigente, la marca
//   `camara` lleva a la pantalla «Se cerró la página al abrir la cámara».

import { apiCandidatura } from './api.js'
import { camara, enlaceDocs, vistaDocs } from './almacen.js'
import { preparaArchivo, esPdf } from './archivos.js'
import { tarjetaDoc, esDeDosLados, ayudaDoc, mensajeSubida, subeConProgreso, avisa, partesVisibles } from './papeleria.js'
import { ISOTIPO, UI } from './ui-iconos.js'
import { esc, fechaLarga } from './formato.js'
import {
  tokenValido, ayudaServidor, esErrorDeValidacion, guardaMarca, recuperaToken, soltarTodo,
  estadoConocido, ordenaDocs, cuentaFaltan, textoFaltan, textoRechazo, titularDocs, agrupaDocs, TEXTO_REPETIR, anuncioSubida, creaCierre, llevaAlCierre, esPerdida,
  focoCercano,
} from './candidatura-logica.js'

const CONTACTO = import.meta.env.VITE_CONTACT_WHATSAPP || ''

// Textos de esta vista (propuestos; el dueño los aprueba junto con Reclutamiento).
export const TEXTOS_CANDIDATURA = {
  // Un solo titular (D-d, opción a): «María, te faltan 3 de 5 documentos»; terminado, «María, estos
  // son tus documentos». El contador (TEXTO POR APROBAR, tramo 3) vive dentro de esta frase.
  titulo: titularDocs,
  cuenta: textoFaltan,
  // TEXTOS POR APROBAR (provisionales, tramo 3 del pulido): plazo e instrucción única.
  plazo: (f) => `Tienes hasta el ${f}.`,
  instruccion: 'Toca «Subir» y toma una foto donde se lea todo, o elige el archivo.',
  cierre: 'Listo. Recursos Humanos va a revisar tus documentos.',
  completo: 'Ya recibimos todos tus documentos.',
  // TEXTOS POR APROBAR (provisionales, tramo 3 del pulido): la ayuda única del pie. El aviso «Si
  // cierras esta página…» se quitó: quien recarga ya ve la pantalla que se lo dice (tramo 0, P12).
  ayudaPendiente: '¿Dudas o necesitas más tiempo? Escríbenos.',
  ayudaTerminado: '¿Dudas? Escríbenos.',
  ayudaSinWhatsapp: 'Si necesitas más tiempo, pídele a Recursos Humanos que te mande el mensaje otra vez.',
  // PENDIENTE DE APROBACIÓN DEL DUEÑO — DECISIÓN LEGAL (contrato §5: «una línea propia»; tramo 3,
  // D6): cambio mínimo («solo» sin tilde, coma antes de «escribe»). Si la ley pide un aviso
  // simplificado con más elementos (responsable, enlace al aviso integral), el texto crece.
  privacidad: 'Usamos tus documentos solo para tu contratación en GAINCO. Para verlos, corregirlos o borrarlos, escribe a info@gainco.mx.',
  // El servidor contesta igual si el enlace caducó, se anuló o los documentos ya se completaron:
  // el texto sirve para los tres casos.
  vencidoTitulo: 'Esta página ya no está disponible',
  vencidoSub: 'Si ya mandaste todos tus documentos, no tienes que hacer nada. Si te faltaba alguno, pídele a Recursos Humanos que te mande el mensaje otra vez.',
  sinRedTitulo: 'No pudimos abrir tus documentos',
  sinRedSub: 'Revisa la señal de tu teléfono y vuelve a intentar. Si tienes señal y sigue sin abrir, pídele a Recursos Humanos que te mande el mensaje otra vez.',
  perdidaTitulo: 'Se cerró la página al abrir la cámara',
  // TEXTO POR APROBAR (provisional, tramo 3 del pulido).
  perdidaSub: 'Vuelve a entrar desde el mensaje de WhatsApp que te mandamos. Para que no vuelva a pasar, toma la foto con la cámara de tu teléfono y después elígela en «Subir».',
  // TEXTO POR APROBAR (provisional, tramo 0 del pulido): pantalla cuando la página se recargó.
  recargadaTitulo: 'Vuelve a entrar desde tu WhatsApp',
  recargadaSub: 'Abre el mensaje que te mandamos y toca el enlace otra vez.',
  irEmpleos: 'Ir a la página de empleos',
  yaRecibido: 'Recursos Humanos ya había recibido este documento.',
  tope: 'Ya subiste muchos archivos. Mándanos las fotos por el mismo WhatsApp donde te llegó el mensaje.',
  // `repetir`: respaldo sin motivo o con uno desconocido (TEXTO POR APROBAR, tramo 3).
  estados: { falta: 'Falta', en_revision: 'En revisión', recibido: 'Recibido', repetir: TEXTO_REPETIR },
}
const T = TEXTOS_CANDIDATURA

const C = {
  token: null,
  v: 'cargando', // cargando | lista | vencido | sinred | perdida
  porRecarga: false, // «perdida» por recarga de la página (no por la cámara)
  data: null,
  err: null, // texto de la pantalla «sin red»
  ocupado: false,
  subidas: {},
  aviso: null, // línea informativa arriba de la lista (p. ej. 409)
  focoDoc: null,
  orden: null, // claves en el orden de la carga (la lista no se reordena mientras la persona sube)
  grupos: null, // clave → grupo de la carga (un documento no cambia de grupo mientras la persona sube)
}

let app
let archivoInput
let pendiente = null
let enVuelo = 0
let hubConcurrencia = false
// Un 400 llegó con otras subidas en vuelo: el re-GET se hace cuando `enVuelo` vuelva a 0.
let debeRecargar = false
let alSeguir = null

export const esEnlaceDocumentos = () => /^#d=/.test(location.hash || '')

function tokenDelEnlace() {
  const m = /^#d=([a-f0-9]{64})$/i.exec(location.hash || '')
  return m ? m[1].toLowerCase() : null
}

// ======================= Piezas =======================

const barra = () => `<header class="barra"><div class="marca">${ISOTIPO}<span>GAINCO Empleos</span></div></header>`

const botonWhatsapp = (tonal) =>
  CONTACTO
    ? `<md-${tonal ? 'filled-tonal' : 'filled'}-button class="ancho" href="https://wa.me/${CONTACTO.replace(/\D/g, '')}" target="_blank" rel="noopener">${UI.whatsapp.replace('<svg', '<svg slot="icon"')}Escríbenos por WhatsApp</md-${tonal ? 'filled-tonal' : 'filled'}-button>`
    : ''

// Estado por rol semántico (con etiqueta e ícono, nunca sólo color). Botón: «Subir» si falta,
// «Subir otra» si hay que repetirla (P15) y «Volver a subir», de texto, si ya está en revisión.
function estadoParte(doc, parte) {
  const e = estadoConocido(parte.estado || (parte.subido ? 'en_revision' : 'falta'))
  if (e === 'recibido') return { texto: T.estados.recibido, rol: 'positivo', boton: null }
  if (e === 'en_revision') return { texto: T.estados.en_revision, rol: 'informativo', boton: 'volver' }
  if (e === 'repetir') return { texto: textoRechazo(parte.motivo), rol: 'advertencia', boton: 'otra' }
  return { texto: esDeDosLados(doc) ? T.estados.falta : ayudaDoc(doc), rol: 'neutro', boton: 'subir' }
}

// «14 de diciembre» si el plazo es de este año (en México); con el año si es de otro. Sin
// `caduca_el` (o mal formada), nada. El año de hoy es sólo para el texto, no un dato de negocio.
function fechaPlazo(iso) {
  const larga = fechaLarga(iso)
  if (!larga) return ''
  const anio = String(iso).slice(0, 4)
  let hoy = ''
  try {
    hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric' }).format(new Date())
  } catch {
    hoy = ''
  }
  return anio === hoy ? larga.replace(/ de \d{4}$/, '') : larga
}

// El orden se fija al cargar (`C.orden`) y no cambia durante la visita (ver `ordenaDocs`).
function ordenados() {
  return ordenaDocs(C.data.documentos, C.orden)
    // `ayudaServidor`: la ayuda que manda el servidor (sólo texto no vacío) gana a la del sitio.
    // Se escribe siempre la llave: una `ayudaServidor` que llegara del servidor no se cuela.
    .map((d) => ({ ...d, ayudaServidor: ayudaServidor(d.ayuda) }))
}

// Tres grupos con su título (D-d, opción a), cada uno una lista de renglones: lo que hay que volver a
// subir, lo que falta y lo que ya tenemos. Sin cifra en el título: la cuenta ya va en el titular.
// Los grupos tal como se ven (un documento que RH rechazó con la página abierta sube a su grupo).
const enPantalla = () => agrupaDocs(ordenados(), C.grupos)

const listaDocs = () =>
  enPantalla()
    .map(
      (g) => `<section class="grupo" aria-labelledby="grupo-${g.id}"><h2 id="grupo-${g.id}">${esc(g.titulo)}</h2>
      <div class="renglones">${g.docs.map((d) => tarjetaDoc(d, { subidas: C.subidas, estadoParte, accion: 'c' })).join('')}</div></section>`,
    )
    .join('')

// ======================= Vistas =======================

const V = {
  cargando: () => `${barra()}<main class="contenido"><div class="cargando"><md-circular-progress indeterminate aria-label="Cargando"></md-circular-progress><p>Buscando tus documentos…</p></div></main>`,

  lista: () => {
    const d = C.data
    const cuenta = cuentaFaltan(d.documentos)
    const terminado = cuenta.n === 0
    // P13: sin `role="status"`; el cierre se anuncia una sola vez, al llegar a él (`llevarAlCierre`).
    const cierre = terminado
      ? `<p class="nota exito" tabindex="-1">${UI.ok.replace('<svg', '<svg class="ic"')}<span>${d.completo ? T.completo : T.cierre}</span></p>`
      : ''
    const plazo = fechaPlazo(d.caduca_el)
    // P14: mientras falte algo, cuánto falta va en el titular y, pegados debajo, el plazo y la instrucción.
    const cuentaHtml = terminado ? '' : `<p class="sub bajo-titular">${plazo ? `${esc(T.plazo(plazo))} ` : ''}${T.instruccion}</p>`
    // Pie (una regla para las cuatro pantallas): en la lista no hay acción principal, así que
    // WhatsApp va tonal y EN EL FLUJO, después del último documento; sin WhatsApp, sólo la ayuda.
    const ayuda = CONTACTO ? (terminado ? T.ayudaTerminado : T.ayudaPendiente) : terminado ? '' : T.ayudaSinWhatsapp
    return `${barra()}<main class="contenido">
      <h1 tabindex="-1">${esc(T.titulo(d.nombre, cuenta))}</h1>
      ${cuentaHtml}
      ${cierre}
      ${C.aviso ? `<p class="nota">${esc(C.aviso)}</p>` : ''}
      <div class="docs agrupados" id="docs">${listaDocs()}</div>
      ${ayuda ? `<p class="ayuda">${ayuda}</p>` : ''}
      ${CONTACTO ? `<div class="pie-flujo">${botonWhatsapp(true)}</div>` : ''}
      <p class="ayuda">${T.privacidad.replace('info@gainco.mx', '<a href="mailto:info@gainco.mx">info@gainco.mx</a>')}</p>
    </main>`
  },

  vencido: () => `${barra()}<main class="contenido centro">
      <span class="circulo">${UI.alerta}</span>
      <h1 tabindex="-1">${T.vencidoTitulo}</h1>
      <p class="sub">${T.vencidoSub}</p>
    </main>${CONTACTO ? `<div class="pie">${botonWhatsapp(false)}</div>` : ''}`,

  sinred: () => {
    const boton = C.ocupado
      ? `<md-filled-button disabled><md-circular-progress slot="icon" indeterminate aria-label="Cargando"></md-circular-progress>Intentar de nuevo</md-filled-button>`
      : `<md-filled-button data-c="recargar">${UI.reintentar.replace('<svg', '<svg slot="icon"')}Intentar de nuevo</md-filled-button>`
    return `${barra()}<main class="contenido centro">
      <span class="circulo">${UI.alerta}</span>
      <h1 tabindex="-1">${T.sinRedTitulo}</h1>
      <p class="sub">${esc(C.err || T.sinRedSub)}</p>
    </main><div class="pie">${boton}${botonWhatsapp(true)}</div>`
  },

  perdida: () => `${barra()}<main class="contenido centro">
      <span class="circulo">${C.porRecarga ? UI.doc : UI.camara}</span>
      <h1 tabindex="-1">${C.porRecarga ? T.recargadaTitulo : T.perdidaTitulo}</h1>
      <p class="sub">${C.porRecarga ? T.recargadaSub : T.perdidaSub}</p>
    </main><div class="pie">${botonWhatsapp(false)}<md-text-button data-c="ir-empleos">${T.irEmpleos}</md-text-button></div>`,
}

function pinta(cambio) {
  app.innerHTML = V[C.v]()
  if (cambio) {
    window.scrollTo(0, 0)
    const h1 = app.querySelector('h1')
    if (h1) h1.focus({ preventScroll: true })
  }
}

function enfoca(el) {
  if (el) Promise.resolve(el.updateComplete).then(() => el.focus({ preventScroll: true }))
}

// Repinta sólo la lista (subidas): no mueve el scroll y devuelve el foco al botón de la parte.
// Si con este repintado la página pasó a «todo enviado» por una subida de esta visita, la vista va
// al cierre (P13) y devuelve true.
function repintaDocs() {
  const docs = document.getElementById('docs')
  if (!docs) return pinta(false)
  const activo = document.activeElement
  const enDocs = activo && activo !== document.body && docs.contains(activo) ? activo.dataset && activo.dataset.k : null
  const perdido = !activo || activo === document.body || docs.contains(activo)
  // Foco fuera de la página (p. ej. la persona ya está en otra cosa): el cierre no se lo quita.
  const fuera = !!activo && activo !== document.body && !app.contains(activo)
  // Si cambió el cierre o el aviso, se repinta la pantalla completa (sin mover el scroll).
  const y = window.scrollY
  pinta(false)
  window.scrollTo(0, y)
  if (revisaCierre(!fuera)) return true
  const k = enDocs || (perdido ? C.focoDoc : null)
  if (k) enfoca(app.querySelector(`#docs [data-k="${k}"]`) || focoSustituto(k))
  return false
}

// La parte ya no tiene botón porque quedó «Recibido» (un 409): el foco va al botón más cercano de la
// lista (el siguiente; si no hay, el anterior) y, si no queda ninguno, al título; nunca a <body>.
// No anuncia nada: lo que se dice sigue siendo el único `avisa` de quien llamó. Mientras la parte
// sube o muestra su error no se sustituye (al terminar el foco vuelve a ella).
function focoSustituto(k) {
  if (C.subidas[k]) return null
  // En el orden en que se ve la lista (los grupos), no en el de la carga: si RH rechazó otro documento
  // con la página abierta, ése ya está arriba y no es «el anterior».
  const partes = enPantalla().flatMap((g) => g.docs).flatMap((d) => partesVisibles(d).map((p) => `${d.clave}:${p.parte}`))
  const conBoton = Array.from(app.querySelectorAll('#docs [data-k]'), (el) => el.dataset.k)
  const otro = focoCercano(k, partes, conBoton)
  return otro ? app.querySelector(`#docs [data-k="${otro}"]`) : app.querySelector('h1')
}

// ======================= Cierre (P13) =======================

// Estado del cierre de esta visita y movimiento hasta él: `creaCierre` / `llevaAlCierre`
// (candidatura-logica.js, con pruebas). La nota queda bajo la barra fija por `scroll-margin-top`.
const cierre = creaCierre()

function revisaCierre(tomarFoco) {
  if (C.v !== 'lista' || !C.data) return false
  if (!cierre.revisa({ documentos: C.data.documentos, enVuelo })) return false
  return llevaAlCierre({
    nota: app.querySelector('.nota.exito'),
    anuncio: document.getElementById('anuncio'),
    tomarFoco,
    reducir: !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches),
    avisa,
  })
}

// ======================= Servidor =======================

async function cargar(cambio = true) {
  try {
    C.data = await apiCandidatura.documentos(C.token)
    C.v = 'lista'
    C.err = null
    // Si arranca ya terminada, el cierre cuenta como mostrado: nada se mueve.
    cierre.arranca(C.data.documentos)
    C.orden = ordenaDocs(C.data.documentos).map((d) => d.clave)
    C.grupos = new Map(agrupaDocs(C.data.documentos).flatMap((g) => g.docs.map((x) => [x.clave, g.id])))
  } catch (e) {
    if (e.status === 404) {
      C.v = 'vencido'
      enlaceDocs.borrar()
      vistaDocs.borrar()
    } else {
      C.v = 'sinred'
      C.err = e.status === 0 ? null : e.status === 429 ? 'Hay mucha gente entrando ahora. Espera un minuto y vuelve a intentar.' : 'Algo falló de nuestro lado. Intenta de nuevo en un momento.'
    }
  }
  C.ocupado = false
  pinta(cambio)
}

function mensajeError(e) {
  if (esErrorDeValidacion(e)) return { msg: mensajeSubida(), prep: false, recarga: true }
  if (e && e.code === 'TOPE_DE_ARCHIVOS') return { msg: T.tope, prep: false, sinBoton: true }
  if (e && (e.status === 413 || e.code === 'ARCHIVO_MUY_GRANDE')) return { msg: mensajeSubida({ code: 'MUY_GRANDE' }), prep: false }
  if (e && (e.status === 415 || e.code === 'ARCHIVO_NO_ADMITIDO')) return { msg: mensajeSubida({ status: 415 }), prep: false }
  if (e && e.status === 400) return { msg: mensajeSubida({ status: 400 }), prep: false }
  if (e && e.status === 422) return { msg: T.tope, prep: false, sinBoton: true }
  // Red, 429 y 5xx: se puede reintentar con el mismo archivo ya preparado.
  if (e && e.status !== undefined) return { msg: e.status === 0 || e.status === 429 ? mensajeSubida(e) : 'No se pudo subir. Toca «Reintentar».', prep: true }
  return { msg: mensajeSubida(e), prep: false }
}

// Alto del renglón de la parte `k` tal como se ve ahora (con su botón o con su barra). Mientras prepara
// y sube, el renglón lo conserva como mínimo: sin botón ocupa menos y todo lo de abajo brincaba (B2).
function altoParte(k) {
  const el = app.querySelector(`#docs [data-k="${k}"]`) || app.querySelector(`#docs [data-progreso="${k}"]`)
  const parte = el && el.closest('.parte')
  return parte ? parte.getBoundingClientRect().height : 0
}

async function subir(clave, parte, file) {
  const k = `${clave}:${parte}`
  C.aviso = null
  C.subidas[k] = { estado: 'preparando', pct: 0, pdf: esPdf(file), alto: altoParte(k) }
  repintaDocs()
  try {
    C.subidas[k].prep = await preparaArchivo(file)
  } catch (e) {
    C.subidas[k] = { estado: 'error', msg: mensajeSubida(e) }
    repintaDocs()
    avisa(C.subidas[k].msg)
    return
  }
  await intenta(k)
}

// Cuenta las subidas que dejaron `C.data` al día: un GET que salió antes no debe pisarla.
let versionData = 0

// Vuelve a pedir la lista sin tumbar la pantalla: si contesta bien se actualiza; 404 → «vencido»
// (devuelve true); cualquier otro fallo se ignora. Con otras subidas en vuelo no pide nada (el
// GET de fin de concurrencia lo hará) y una respuesta vieja no pisa una subida más reciente.
async function recargaSilenciosa() {
  if (enVuelo > 0) return false
  const v = versionData
  try {
    const data = await apiCandidatura.documentos(C.token)
    if (v === versionData && enVuelo === 0) C.data = data
  } catch (e) {
    if (e && e.status === 404) {
      C.subidas = {}
      C.v = 'vencido'
      enlaceDocs.borrar()
      vistaDocs.borrar()
      pinta(true)
      return true
    }
  }
  return false
}

async function intenta(k) {
  const s = C.subidas[k]
  if (!s || !s.prep) return
  const [clave, parte] = k.split(':')
  // Al reintentar, el renglón medía lo de su error; al pasar de «preparando», ya trae su alto.
  Object.assign(s, { estado: 'subiendo', pct: 0, msg: null, lenta: false, alto: Math.max(s.alto || 0, altoParte(k)) })
  repintaDocs()
  enVuelo += 1
  if (enVuelo > 1) hubConcurrencia = true
  try {
    const data = await subeConProgreso({
      s, k, raiz: app,
      enviar: (alAvanzar) => apiCandidatura.subir(C.token, clave, Number(parte), s.prep.blob, s.prep.nombre, alAvanzar),
    })
    delete C.subidas[k]
    versionData += 1
    cierre.subidaHecha()
    if (data && Array.isArray(data.documentos)) C.data = data
  } catch (e) {
    enVuelo -= 1
    if (e.status === 404) {
      // El enlace dejó de valer con la página abierta (caducó, se anuló o se cerró la candidatura).
      C.subidas = {}
      C.v = 'vencido'
      enlaceDocs.borrar()
      vistaDocs.borrar()
      pinta(true)
      return
    }
    if (e.status === 409) {
      // RH ya confirmó esa casilla: se refresca la lista en silencio. Si el refresco falla, la lista
      // que ya estaba en pantalla se queda y la nota se ve (nunca la pantalla de error).
      delete C.subidas[k]
      C.aviso = T.yaRecibido
      // Para el cierre cuenta como una subida de esta visita: si el 409 deja todo enviado, la vista
      // va al cierre igual que tras una subida normal.
      cierre.subidaHecha()
      if (enVuelo === 0) debeRecargar = false
      // El servidor acaba de decir que ya la tiene: la fila queda «Recibido» aunque el refresco falle.
      const dc = C.data && C.data.documentos && C.data.documentos.find((x) => x.clave === clave)
      const pt = dc && dc.partes && dc.partes.find((x) => x.parte === Number(parte))
      if (pt) {
        pt.estado = 'recibido'
        if (dc.estado && (Number(dc.partes_requeridas) || 1) <= 1) dc.estado = 'recibido'
      }
      if (await recargaSilenciosa()) return
      // Si llevó al cierre, el cierre es lo único que se anuncia; si no, «ya lo habíamos recibido».
      if (!repintaDocs()) avisa(T.yaRecibido)
      return
    }
    const m = mensajeError(e)
    C.subidas[k] = { ...s, estado: 'error', msg: m.msg, prep: m.prep ? s.prep : null, sinBoton: !!m.sinBoton }
    avisa(m.msg)
    if (m.recarga) {
      // 400 VALIDATION_ERROR: re-GET silencioso; el mensaje de la casilla se queda.
      if (enVuelo > 0) debeRecargar = true
      else {
        debeRecargar = false
        if (await recargaSilenciosa()) return
        hubConcurrencia = false
      }
      repintaDocs()
      return
    }
    // Otro error de esta subida: si un 400 anterior esperaba el re-GET y ya no queda nada en vuelo, se hace ahora.
    if (enVuelo === 0 && debeRecargar) {
      debeRecargar = false
      if (await recargaSilenciosa()) return
    }
    repintaDocs()
    return
  }
  enVuelo -= 1
  if (enVuelo === 0 && (hubConcurrencia || debeRecargar)) {
    hubConcurrencia = false
    debeRecargar = false
    try {
      C.data = await apiCandidatura.documentos(C.token)
    } catch {
      /* se queda con lo último que respondió el servidor */
    }
  }
  // La subida que deja todo enviado se anuncia con el cierre; las demás, con cuánto falta.
  if (repintaDocs()) return
  const doc = C.data.documentos.find((x) => x.clave === clave)
  avisa(anuncioSubida(doc ? doc.etiqueta : 'Documento', cuentaFaltan(C.data.documentos)))
}

// ======================= Eventos =======================

const ACCIONES = {
  subir: (el) => {
    pendiente = { clave: el.dataset.clave, parte: Number(el.dataset.parte) }
    C.focoDoc = el.dataset.k
    // Marca `camara` (sin token) y token en su clave propia (sessionStorage, 10 min): si Android
    // recarga la página al abrir la cámara, el arranque lo recupera una vez. Se borran en cuanto
    // la página sigue viva.
    armadoHasta = Date.now() + GRACIA_MS
    guardaMarca(camara, enlaceDocs, { clave: pendiente.clave, parte: pendiente.parte, token: C.token })
    archivoInput.value = ''
    archivoInput.click()
  },
  reintentar: (el) => {
    C.focoDoc = el.dataset.k
    intenta(el.dataset.k)
  },
  recargar: () => {
    if (C.ocupado) return
    C.ocupado = true
    pinta(false)
    cargar(false)
  },
  'ir-empleos': () => {
    window.__empleosCandidatura = false
    enlaceDocs.borrar()
    vistaDocs.borrar()
    C.v = 'fuera'
    if (alSeguir) alSeguir()
  },
}

// El propio clic en «Subir» puede levantar eventos de foco/visibilidad en el mismo instante en
// que se abre el selector: se ignoran durante una gracia corta. (`Date.now()` es de interfaz.)
const GRACIA_MS = 500
let armadoHasta = 0

// La página sigue viva y el selector se cerró: el token ya está en memoria, la marca sobra.
function soltarMarca(conGracia) {
  if (!window.__empleosCandidatura) return
  if (conGracia && Date.now() < armadoHasta) return
  soltarTodo(camara, enlaceDocs)
}

function escucha() {
  app.addEventListener('click', (e) => {
    if (!window.__empleosCandidatura && C.v !== 'perdida') return
    const el = e.target.closest('[data-c]')
    if (!el || el.hasAttribute('disabled')) return
    const f = ACCIONES[el.dataset.c]
    if (f) f(el, e)
  })
  archivoInput.addEventListener('cancel', () => soltarMarca(false))
  window.addEventListener('focus', () => soltarMarca(true))
  window.addEventListener('pageshow', (e) => {
    soltarMarca(true)
    // Atrás desde otro sitio con la lista en la caché de atrás/adelante: el token seguía en memoria y
    // otra persona con el mismo teléfono vería los documentos. Se trata como una recarga.
    if (e && e.persisted && window.__empleosCandidatura && C.token) olvidaYPideVolver()
  })
  // Recarga o navegación voluntaria con la página a la vista: el token no se queda. Si Android
  // descarta la pestaña con la cámara abierta, la página ya está oculta y la clave se conserva.
  window.addEventListener('pagehide', () => {
    if (document.visibilityState === 'visible') soltarMarca(false)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') soltarMarca(true)
  })
  archivoInput.addEventListener('change', () => {
    if (!window.__empleosCandidatura) return
    soltarMarca(false)
    const f = archivoInput.files && archivoInput.files[0]
    if (f && pendiente) subir(pendiente.clave, pendiente.parte, f)
    pendiente = null
  })
}

function prepara() {
  app = document.getElementById('app')
  archivoInput = document.getElementById('archivo')
  window.__empleosVivo = true
  escucha()
}

// ======================= Arranque =======================

// `recuperado`: token guardado en `enlaceDocs` (recarga de Android); el `#d=` nuevo gana.
export function arrancaCandidatura(recuperado = null) {
  prepara()
  window.__empleosCandidatura = true
  if (window.__empleosSinSoporte) return
  C.token = tokenDelEnlace() || (tokenValido(recuperado) ? recuperado.toLowerCase() : null)
  // El token sale de la barra (y del historial) antes de pedir nada. El estado de la entrada no
  // lo lleva: si se recarga, la sesión se pierde a propósito (teléfono prestado).
  history.replaceState({ candidatura: true }, '', location.pathname + location.search)
  soltarTodo(camara, enlaceDocs)
  if (!C.token) {
    C.v = 'vencido'
    pinta(true)
    return
  }
  // Marca sin token: si la persona recarga, main.js le dice que vuelva a entrar desde WhatsApp.
  vistaDocs.marcar()
  C.v = 'cargando'
  pinta(false)
  cargar(true)
}

// Arranque sin `#d=`: si `enlaceDocs` trae un token válido y vigente, se usa una vez (las dos claves se
// borra antes de pedir nada) y la vista sigue con su GET normal. Devuelve true si arrancó.
export function recuperaCandidatura() {
  if (esEnlaceDocumentos() || window.__empleosSinSoporte) return false
  const token = recuperaToken(camara, enlaceDocs)
  if (!token) return false
  arrancaCandidatura(token)
  return true
}

// Android recargó la página al abrir la cámara y la marca no trae token válido (respaldo).
// También cuando la página se recargó con «Tus documentos» abierta (marca `vistaDocs`, sin token).
export function candidaturaPerdida() {
  const nav = typeof performance !== 'undefined' && performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null
  return esPerdida(camara, vistaDocs, nav && nav.type, location.pathname)
}

// La sesión ya no vale en esta página: se olvida el token y se pide entrar desde WhatsApp.
function olvidaYPideVolver() {
  C.token = null
  C.data = null
  C.subidas = {}
  C.porRecarga = true
  soltarTodo(camara, enlaceDocs)
  vistaDocs.borrar()
  alSeguir = () => location.assign('/')
  C.v = 'perdida'
  pinta(true)
}

export function muestraCandidaturaPerdida(seguir) {
  prepara()
  const c = camara.leer()
  C.porRecarga = !(c && c.v === 'candidatura')
  soltarTodo(camara, enlaceDocs)
  vistaDocs.borrar()
  alSeguir = seguir
  C.v = 'perdida'
  pinta(true)
}
