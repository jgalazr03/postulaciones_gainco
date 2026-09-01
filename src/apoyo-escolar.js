/**
 * Apoyo para estudios — registro público.
 *
 * Vanilla JS, sin framework (convención del repo). Tres pasos, acuse, y una
 * pantalla de regreso para quien vuelve a completar sus papeles.
 *
 * DECISIÓN DE FLUJO — la solicitud se crea al terminar el PASO 2, no al final:
 * el censo (quién tiene cuántos hijos estudiando) es el dato que RH necesita
 * para dimensionar el apoyo, y los papeles pueden llegar después. Si la
 * creación esperara al último botón, un trabajador que se atora subiendo fotos
 * —el escenario más probable con esta población— no quedaría registrado. Así,
 * su registro está a salvo desde que termina de anotar a sus hijos.
 */

const API_BASE = import.meta.env.VITE_API_BASE || '';
const PROGRAMA = 'escolar_2026_2027';
const BORRADOR_KEY = 'gainco.apoyo-escolar.borrador';
const TOKEN_KEY = 'gainco.apoyo-escolar.token';
const FOLIO_KEY = 'gainco.apoyo-escolar.folio';

// Compresión de fotos: un celular de gama baja saca imágenes de 6-8 MB y con
// la red de una planta esa subida se cae. Sin esto se pierde gente real.
const FOTO_LADO_MAX = 1600;
const FOTO_CALIDAD = 0.75;

// Mismo tope que el backend (`gcsConfig.maxFileSizeBytes`, 30 MB). Se comprueba
// aquí para no gastar la subida entera en descubrirlo.
const TAMANO_MAX_BYTES = 30 * 1024 * 1024;

// ============================================================
// Estado
// ============================================================

const state = {
  programa: null,
  catalogo: { clientes: [], ciudades: [] },
  paso: 1,
  datos: {
    nombre: '', numero_acceso: '', telefono: '', planta: '', ciudad: '',
    correo: '',
    // '' | 'si' | 'no'. El vacío es «todavía no contesta», y no es lo mismo que
    // «no tiene»: sin distinguirlos, la pantalla arrancaría afirmando por él.
    tarjeta: '',
    clabe: '',
  },
  hijos: [nuevoHijo()],
  solicitud: null,
  token: null,
  // `${beneficiarioId}:${tipo}` → object URL de la imagen que el trabajador
  // acaba de elegir, para poder mostrársela. Vive sólo en memoria: el backend
  // no devuelve los archivos al público a propósito.
  previews: new Map(),
};

function nuevoHijo() {
  return { nombre: '', fecha_nacimiento: '', nivel: '', escuela: '' };
}

// ============================================================
// Utilidades DOM
// ============================================================

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const show = (el) => el && el.classList.remove('hidden');
const hide = (el) => el && el.classList.add('hidden');

const VISTAS = [
  'view-loading', 'view-cerrado', 'view-inicio', 'view-form',
  'view-acuse', 'view-otorgamiento', 'view-regreso', 'view-rechazo',
  'view-no-procede', 'view-rescate',
];

/**
 * Sesión local: el token del link personal y el folio, para que el botón de
 * «ya me registré» pueda decir CUÁL registro es. El folio no es secreto (se
 * muestra en pantalla y se dicta por teléfono); el token sí, y por eso ninguno
 * de los dos viaja a otro lado que no sea este navegador.
 */
function guardarSesion(token, folio) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    if (folio) localStorage.setItem(FOLIO_KEY, folio);
  } catch { /* modo privado: se pierde la comodidad, no el registro */ }
}

function leerSesion() {
  try {
    return {
      token: localStorage.getItem(TOKEN_KEY),
      folio: localStorage.getItem(FOLIO_KEY),
    };
  } catch { return { token: null, folio: null }; }
}

function setView(id) {
  VISTAS.forEach((v) => hide(document.getElementById(v)));
  show(document.getElementById(id));
  // El inicio se repinta en CADA entrada: el folio aparece a mitad de la
  // sesión y ahora se vuelve aquí con el «atrás» del teléfono.
  if (id === 'view-inicio') pintarInicio();
  registrarVista(id);
  // Un aviso pertenece a la pantalla donde se produjo. Sin esto, el snackbar
  // del paso 2 («marca la casilla…») seguía flotando encima de la lista de
  // papeles del paso 3, tapándola y hablando de algo que ya no existía.
  cerrarSnackbar();
  // `behavior: 'instant'` sólo es válido desde Chrome 97; antes, el valor
  // inválido invalida el objeto entero y el scroll no ocurre. `auto` es el
  // mismo comportamiento (salto sin animar) y existe desde siempre.
  window.scrollTo({ top: 0, behavior: 'auto' });
}

// ============================================================
// Historial — que «atrás» retroceda dentro del trámite
// ============================================================

/**
 * El botón físico de «atrás» es EL gesto de Android, y en esta página sacaba
 * del sitio desde cualquier pantalla. El caso más caro era el rescate por
 * folio: se llega desde el inicio y no tenía ningún botón de vuelta, así que
 * quien entraba por error sólo podía salirse.
 *
 * Se registra una entrada por VISTA, nunca por paso del formulario. No es una
 * simplificación: los pasos ya tienen su «Regresar» en pantalla, y meterlos en
 * el historial abriría el camino de volver a un formulario cuyos datos YA se
 * enviaron —un segundo «Continuar» crearía una solicitud duplicada que RH
 * tendría que desenredar a mano—. Desde el formulario, atrás lleva al inicio,
 * donde además espera «Continuar con mi registro (FOLIO)».
 *
 * La primera vista REEMPLAZA la entrada del documento en vez de apilarse: así
 * «atrás» en la pantalla de aterrizaje sale del sitio, como en cualquier
 * página. Atrapar a alguien dentro es peor que no manejar el botón.
 */
let historialIniciado = false;
let restaurando = false;

/**
 * Las vistas que ESTA página apiló, para saber si `history.back()` va a caer
 * en una pantalla nuestra o va a sacar a la persona del sitio. Usar «atrás»
 * del navegador a ciegas desde la primera pantalla la echaría fuera.
 *
 * Si el usuario usa el «adelante» del navegador la pila se queda corta; la
 * consecuencia es que un botón «Regresar» pinte la vista en vez de retroceder
 * en el historial. Se ve igual — sólo deja una entrada de más.
 */
const pila = [];

function registrarVista(id) {
  // Durante un `popstate` el navegador YA movió el historial: volver a
  // escribirlo lo dejaría desincronizado de lo que se ve.
  if (restaurando) return;
  try {
    const entrada = { vista: id };
    // Sin URL: el `?t=token` de la barra es la credencial de quien llegó por
    // su link personal y no se puede perder al navegar.
    if (!historialIniciado || history.state?.vista === id) {
      history.replaceState(entrada, '');
      historialIniciado = true;
      pila.splice(0, pila.length, id);
    } else {
      history.pushState(entrada, '');
      pila.push(id);
    }
  } catch { /* sin History API: se pierde el «atrás», no el trámite */ }
}

/**
 * Lo que hace un botón «Regresar» de la pantalla: retroceder de verdad, para
 * que el botón y el «atrás» del teléfono no dejen historiales distintos.
 *
 * Si no hay nada nuestro detrás —el caso de quien abre `?rescate=1` directo—
 * se ejecuta el `respaldo`, que es una FUNCIÓN y no un id de vista: el destino
 * puede necesitar prepararse (montar el alta) o cambiar por completo (con el
 * plazo cerrado, el inicio no es un destino válido). Pintar la vista a secas
 * dejaba botones sin listeners.
 */
function volverAtras(respaldo) {
  if (pila.length > 1) history.back();
  else respaldo();
}

/** La vista que de verdad está pintada, leída del DOM. */
function vistaVisible() {
  return VISTAS.find((v) => !document.getElementById(v)?.classList.contains('hidden')) || null;
}

/**
 * Repinta la vista a la que se retrocedió. No basta con `setView`: el acuse,
 * el regreso y el rechazo componen su contenido a partir del estado actual, y
 * ese estado pudo cambiar desde que se visitaron (subió un papel, RH lo
 * rechazó). Se vuelve a derivar en vez de resucitar lo que había.
 */
function aplicarVista(id) {
  if (!state.solicitud) return setView(id);

  // El formulario deja de ser un destino en cuanto la solicitud existe.
  if (id === 'view-form' && state.paso < 3) return mostrarSolicitud();

  if (id === 'view-acuse') return renderAcuse();
  if (id === 'view-otorgamiento') return renderOtorgamiento();
  if (id === 'view-regreso') return renderRegreso();
  if (id === 'view-rechazo') return renderRechazo();
  if (id === 'view-no-procede') return renderNoProcede();
  return setView(id);
}

function montarHistorial() {
  window.addEventListener('popstate', (evento) => {
    const destino = evento.state?.vista;
    if (!destino) return;

    if (pila.length > 1) pila.pop();

    restaurando = true;
    try {
      aplicarVista(destino);
    } finally {
      restaurando = false;
    }

    // Si `aplicarVista` derivó a otra pantalla —el formulario caducado, o un
    // rechazo que llegó mientras tanto—, la entrada del historial se corrige
    // para que siga describiendo lo que se ve. Sin esto, el siguiente «atrás»
    // parecería no hacer nada.
    const real = vistaVisible();
    if (real && real !== destino) {
      try { history.replaceState({ vista: real }, ''); } catch { /* noop */ }
      if (pila.length) pila[pila.length - 1] = real;
    }
  });
}

let snackTimer = null;
function snackbar(mensaje) {
  const el = $('#snackbar');
  el.textContent = mensaje;
  show(el);
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => hide(el), 6000);
}

function cerrarSnackbar() {
  clearTimeout(snackTimer);
  hide($('#snackbar'));
}

/**
 * Lleva la pantalla al primer campo que quedó mal y lo abre.
 *
 * 🐞 Antes no existía: validar sólo pintaba los campos de rojo. En un teléfono
 * de 360×740 el botón «Continuar» está al fondo y el primer error queda ARRIBA,
 * fuera de la vista — así que al tocar el botón la pantalla no cambiaba en nada
 * que el trabajador pudiera ver. El comportamiento que eso produce es tocar dos
 * y tres veces y cerrar la página, y es indistinguible de una app rota.
 *
 * `focus()` va después del scroll y sólo en campos de texto: en un `select`
 * abriría la lista de opciones encima de la explicación que acaba de aparecer.
 */
function enfocarPrimerError(root = document) {
  // `.field-group` también: la pregunta de la tarjeta no es un `.field`, y
  // dejarla fuera devolvería el defecto que este scroll existe para evitar —el
  // toque en «Continuar» que no mueve nada porque el error está fuera de la
  // vista, y se lee como que la página se trabó.
  const campo = $('.field.is-error, .field-group.is-error', root);
  if (!campo) return;
  campo.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const input = $('input', campo);
  if (input) setTimeout(() => input.focus({ preventScroll: true }), 300);
}

function marcarError(fieldEl, mensaje) {
  if (!fieldEl) return;
  fieldEl.classList.add('is-error');
  const support = $('.field-support', fieldEl);
  if (support) support.textContent = mensaje;
}

/**
 * Cada campo recuerda su texto de ayuda la primera vez que se ve, para poder
 * restaurarlo al limpiar un error. Sin esto, escribir en «Número de acceso»
 * borraba para siempre el «Es el número que trae tu gafete» — y con
 * `.field-support:empty` colapsando el espacio, además brincaba el layout.
 */
function recordarAyudas(root = document) {
  $$('.field, .field-group', root).forEach((f) => {
    if (f.dataset.ayuda !== undefined) return;
    const support = $('.field-support', f);
    if (support) f.dataset.ayuda = support.textContent.trim();
  });
}

function limpiarError(fieldEl) {
  if (!fieldEl) return;
  fieldEl.classList.remove('is-error');
  const support = $('.field-support', fieldEl);
  if (support) support.textContent = fieldEl.dataset.ayuda || '';
}

// ============================================================
// API
// ============================================================

async function api(path, { method = 'GET', body, formData } = {}) {
  const opciones = { method, headers: {} };

  if (formData) {
    opciones.body = formData; // el navegador pone el boundary de multipart
  } else if (body !== undefined) {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(body);
  }

  let respuesta;
  try {
    respuesta = await fetch(`${API_BASE}${path}`, opciones);
  } catch {
    // Falla de red: el mensaje habla de la conexión del trabajador, no de HTTP.
    throw new Error('No se pudo conectar. Revisa tu internet e intenta de nuevo.');
  }

  let json = null;
  try { json = await respuesta.json(); } catch { /* respuesta sin cuerpo */ }

  if (!respuesta.ok || json?.ok === false) {
    // `code` viaja aparte del mensaje para que un llamador pueda reaccionar a
    // un error concreto (p. ej. `SOLICITUD_NO_PROCEDE`) sin comparar contra el
    // texto en español, que es para leer, no para bifurcar sobre él.
    const error = new Error(json?.error?.message || 'Algo salió mal. Intenta de nuevo.');
    error.code = json?.error?.code;
    throw error;
  }
  return json?.data;
}

// ============================================================
// Botón ocupado (espera de red)
// ============================================================

/**
 * Deja un botón «ocupado» mientras espera una llamada a `api()`: guarda su
 * contenido tal cual estaba, fija el ancho actual para que el botón no salte
 * de tamaño al cambiar el texto, lo deshabilita y pinta un spinner girando
 * junto al texto de progreso («Guardando…», «Enviando…»…). Devuelve
 * `liberar()`, que regresa el botón a como estaba.
 *
 * 🐞 Antes cada llamador hacía `botón.textContent = 'Guardando…'` a mano: sin
 * indicador animado, un texto estático con puntos suspensivos y un botón
 * atenuado se leen como «se trabó» en un celular con la red de una planta. Y
 * `textContent = textoOriginal` perdía el `<svg>` de flecha que traía el
 * botón «Continuar» al restaurarlo — el snapshot debe ser `innerHTML`, no
 * `textContent`.
 */
function ocupar(botón, texto) {
  const contenidoOriginal = botón.innerHTML;
  botón.style.minWidth = `${botón.offsetWidth}px`;
  botón.disabled = true;
  botón.setAttribute('aria-busy', 'true');

  // DOM, no interpolación de HTML: `texto` es siempre un literal fijo de este
  // archivo, pero construirlo así evita el hábito de meter datos en HTML.
  botón.textContent = '';
  const spinner = document.createElement('span');
  spinner.className = 'btn-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  const etiqueta = document.createElement('span');
  etiqueta.textContent = texto;
  botón.append(spinner, etiqueta);

  return function liberar() {
    botón.innerHTML = contenidoOriginal;
    botón.removeAttribute('aria-busy');
    botón.disabled = false;
    botón.style.minWidth = '';
  };
}

// ============================================================
// Borrador local (no perder la captura)
// ============================================================

function guardarBorrador() {
  try {
    // La CLABE se queda FUERA del borrador, sola entre todos los campos. El
    // resto es «quién soy» —nombre, gafete, teléfono— y ya vivía aquí; ésta es
    // «dónde está mi dinero», y este mismo archivo documenta que en planta se
    // presta el celular. El costo de excluirla es volver a teclear 18 dígitos
    // en el caso raro de cerrar la pestaña a media captura; el de guardarla es
    // dejarla en un teléfono que va a pasar por otras manos.
    const { clabe: _clabe, ...datos } = state.datos;
    localStorage.setItem(BORRADOR_KEY, JSON.stringify({ datos, hijos: state.hijos }));
  } catch { /* modo privado o sin cuota: el borrador es una comodidad, no un requisito */ }
}

function cargarBorrador() {
  try {
    const crudo = localStorage.getItem(BORRADOR_KEY);
    if (!crudo) return;
    const { datos, hijos } = JSON.parse(crudo);
    if (datos) Object.assign(state.datos, datos);
    if (Array.isArray(hijos) && hijos.length) state.hijos = hijos;
  } catch { /* borrador corrupto: se ignora */ }
}

const limpiarBorrador = () => { try { localStorage.removeItem(BORRADOR_KEY); } catch { /* noop */ } };

// ============================================================
// Paso 1 — datos del trabajador
// ============================================================

function pintarCatalogo() {
  const listaPlantas = $('#plantas-sugeridas');
  const selCiudad = $('#ciudad');

  // Sugerencias, no opciones cerradas: el campo es texto libre porque hay
  // plantas fuera del catálogo (mig. 182).
  state.catalogo.clientes.forEach((c) => {
    const op = document.createElement('option');
    op.value = c.nombre;
    listaPlantas.append(op);
  });

  state.catalogo.ciudades.forEach((nombre) => {
    const op = document.createElement('option');
    op.value = nombre;
    op.textContent = nombre;
    selCiudad.append(op);
  });

  $('#planta').value = state.datos.planta || '';
  selCiudad.value = state.datos.ciudad || '';
  $('#nombre').value = state.datos.nombre || '';
  $('#numero_acceso').value = state.datos.numero_acceso || '';
  $('#telefono').value = state.datos.telefono || '';
  $('#correo').value = state.datos.correo || '';
  $('#clabe').value = state.datos.clabe || '';

  const marcado = $(`input[name="tarjeta"][value="${state.datos.tarjeta}"]`);
  if (marcado) marcado.checked = true;
  aplicarTarjeta();
  pintarConteoClabe();
}

/**
 * Muestra u oculta lo que depende de la respuesta sobre la tarjeta.
 *
 * Se llama tanto al contestar como al restaurar el borrador: si sólo colgara
 * del evento, quien vuelve con un borrador que decía «sí» encontraría marcada
 * la opción y el campo de CLABE escondido, con su valor guardado invisible.
 */
function aplicarTarjeta() {
  const respuesta = $('input[name="tarjeta"]:checked')?.value || '';
  $('#f-clabe').classList.toggle('hidden', respuesta !== 'si');
  $('#panel-sin-tarjeta').classList.toggle('hidden', respuesta !== 'no');
}

/**
 * Filtra el campo de la CLABE a dígitos y dice cuántos van.
 *
 * Se filtra EN EL CAMPO, no sólo al leerlo, para que lo escrito sea exactamente
 * lo que se manda: la CLABE se pega desde la app del banco y suele traer
 * espacios. Y se cuenta en voz alta porque 18 dígitos copiados a mano en un
 * celular se pierden a media cuenta; sin el conteo, el único aviso llegaría al
 * tocar «Continuar», que es tarde.
 *
 * Vive fuera del listener para poder llamarse también al restaurar el borrador.
 */
function pintarConteoClabe() {
  const input = $('#clabe');
  const limpio = input.value.replace(/\D/g, '').slice(0, 18);
  if (limpio !== input.value) input.value = limpio;

  const conteo = $('#clabe-conteo');
  if (limpio.length === 18) conteo.textContent = 'Listo: 18 de 18 dígitos.';
  else if (limpio.length > 0) conteo.textContent = `Van ${limpio.length} de 18 dígitos.`;
  else {
    // Sin dígitos vuelve la ayuda. Se lee de `dataset.ayuda`, pero esta función
    // corre también desde `pintarCatalogo()`, que va ANTES de `recordarAyudas()`:
    // ahí todavía no existe, y escribir `''` borraría el «Son 18 dígitos» que
    // trae el HTML, para siempre y sin dejar rastro de por qué.
    const ayuda = $('#f-clabe').dataset.ayuda;
    if (ayuda !== undefined) conteo.textContent = ayuda;
  }
}

/**
 * `cliente_id` del catálogo si lo que escribió coincide con una planta conocida.
 *
 * La comparación ignora mayúsculas, acentos y espacios de sobra: quien escribe
 * «nemak» o «NEMAK » se refiere al mismo sitio que quien eligió la sugerencia,
 * y perder el `cliente_id` por una tilde obligaría a RH a conciliar a mano algo
 * que el sistema ya sabía.
 */
function clienteIdDeLaPlanta(texto) {
  if (!texto) return null;
  const normaliza = (s) => s.trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  const buscado = normaliza(texto);
  return state.catalogo.clientes.find((c) => normaliza(c.nombre) === buscado)?.id || null;
}

function leerPaso1() {
  state.datos = {
    nombre: $('#nombre').value.trim(),
    numero_acceso: $('#numero_acceso').value.trim(),
    telefono: $('#telefono').value.trim(),
    planta: $('#planta').value.trim(),
    ciudad: $('#ciudad').value,
    correo: $('#correo').value.trim(),
    tarjeta: $('input[name="tarjeta"]:checked')?.value || '',
    // Sólo los dígitos: se copia de la app del banco y suele venir con
    // espacios. Rechazarla por eso sería castigar un pegado correcto.
    clabe: $('#clabe').value.replace(/\D/g, ''),
  };
}

function validarPaso1() {
  leerPaso1();
  let ok = true;
  const {
    nombre, telefono, planta, ciudad,
    correo, tarjeta, clabe,
  } = state.datos;

  limpiarError($('#f-nombre'));
  limpiarError($('#f-acceso'));
  limpiarError($('#f-telefono'));
  limpiarError($('#f-planta'));
  limpiarError($('#f-ciudad'));
  limpiarError($('#f-correo'));
  limpiarError($('#f-tarjeta'));
  limpiarError($('#f-clabe'));

  if (nombre.length < 3) {
    marcarError($('#f-nombre'), 'Escribe tu nombre completo.');
    ok = false;
  }
  // El número de acceso NO se valida: es opcional desde la mig. 182 porque no
  // todas las plantas lo manejan. Con él, RH concilia más rápido; sin él,
  // concilia por nombre, teléfono y planta. El teléfono carga ahora el peso de
  // ser la llave de vuelta, así que es el único de los tres que no perdona.
  const digitos = telefono.replace(/\D/g, '');
  if (digitos.length < 10) {
    marcarError($('#f-telefono'), 'Escribe los 10 dígitos de tu celular.');
    ok = false;
  }
  if (!planta) { marcarError($('#f-planta'), 'Escribe en qué planta trabajas.'); ok = false; }
  if (!ciudad) { marcarError($('#f-ciudad'), 'Selecciona tu ciudad.'); ok = false; }

  // El correo es obligatorio desde que el apoyo se paga por transferencia. La
  // comprobación es deliberadamente floja —algo, arroba, algo, punto, algo—:
  // el backend valida de verdad, y una regex estricta aquí rechazaría correos
  // válidos y raros dejando al trabajador sin forma de seguir.
  if (!correo) {
    marcarError($('#f-correo'), 'Escribe tu correo electrónico.');
    ok = false;
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
    marcarError($('#f-correo'), 'Revisa tu correo: se escribe como nombre@correo.com.');
    ok = false;
  }

  if (!tarjeta) {
    marcarError($('#f-tarjeta'), 'Contesta si GAINCO te dio tarjeta.');
    ok = false;
  } else if (tarjeta === 'si' && clabe.length !== 18) {
    marcarError(
      $('#f-clabe'),
      clabe ? `Van ${clabe.length} de 18 dígitos.` : 'Escribe los 18 dígitos de tu CLABE.',
    );
    ok = false;
  }

  guardarBorrador();
  return ok;
}

// ============================================================
// Paso 2 — los hijos
// ============================================================

function renderHijos() {
  const cont = $('#hijos-lista');
  cont.textContent = '';

  state.hijos.forEach((hijo, i) => {
    const nodo = $('#tpl-hijo').content.cloneNode(true);
    const card = $('[data-hijo]', nodo);

    $('[data-titulo]', card).textContent = `Hijo ${i + 1}`;

    const quitar = $('[data-quitar]', card);
    // Con un solo hijo no se ofrece quitarlo: dejaría el formulario sin sentido.
    if (state.hijos.length === 1) hide(quitar);
    quitar.addEventListener('click', () => {
      state.hijos.splice(i, 1);
      if (!state.hijos.length) state.hijos.push(nuevoHijo());
      renderHijos();
      guardarBorrador();
    });

    $$('[data-campo]', card).forEach((input) => {
      const campo = input.dataset.campo;
      input.value = hijo[campo] || '';
      input.id = `hijo-${i}-${campo}`;
      const label = input.parentElement.querySelector('.field-label');
      if (label) label.setAttribute('for', input.id);

      // Tope duro en el selector de fecha del sistema. El error más fácil de
      // cometer aquí es el año: el calendario de Android abre en el actual y
      // hay que retroceder diez o quince, así que un «2026» en lugar de «2016»
      // no es descuido, es el camino de menor esfuerzo. La cota la pone el
      // backend (el cierre del programa), no el reloj del celular, que en
      // estos teléfonos va desfasado con más frecuencia de la que uno espera.
      if (campo === 'fecha_nacimiento' && state.programa?.cierre) {
        input.max = state.programa.cierre;
      }

      input.addEventListener('input', () => {
        state.hijos[i][campo] = input.value;
        limpiarError(input.closest('.field'));
        guardarBorrador();
      });
    });

    cont.append(card);
  });

  recordarAyudas(cont);
}

function validarPaso2() {
  let ok = true;

  state.hijos.forEach((hijo, i) => {
    const campo = (nombre) => document.getElementById(`hijo-${i}-${nombre}`)?.closest('.field');

    limpiarError(campo('nombre'));
    limpiarError(campo('fecha_nacimiento'));
    limpiarError(campo('nivel'));
    limpiarError(campo('escuela'));

    if (!hijo.nombre || hijo.nombre.trim().length < 2) {
      marcarError(campo('nombre'), 'Escribe el nombre del niño o niña.');
      ok = false;
    }
    if (!hijo.fecha_nacimiento) {
      marcarError(campo('fecha_nacimiento'), 'Falta la fecha de nacimiento.');
      ok = false;
    } else {
      const edad = edadEnAnios(hijo.fecha_nacimiento);
      const tope = state.programa?.config?.edad_maxima ?? 25;
      if (edad !== null && edad < 0) {
        // Un año tecleado de más pasaba sin ruido y llegaba así al censo. El
        // mensaje nombra el año porque es el dígito que se equivocó, no la
        // fecha entera.
        marcarError(campo('fecha_nacimiento'), 'Revisa el año: esa fecha todavía no llega.');
        ok = false;
      } else if (edad !== null && edad > tope) {
        marcarError(campo('fecha_nacimiento'), `El apoyo llega hasta los ${tope} años.`);
        ok = false;
      }
    }
    if (!hijo.nivel) {
      marcarError(campo('nivel'), 'Selecciona qué va a cursar.');
      ok = false;
    }
  });

  guardarBorrador();
  return ok;
}

/**
 * Edad en años. Sólo se usa para avisarle al trabajador antes de enviar; la
 * fecha de negocio siempre la manda el backend.
 */
function edadEnAnios(fechaISO) {
  const nacimiento = new Date(`${fechaISO}T00:00:00`);
  if (Number.isNaN(nacimiento.getTime())) return null;
  const hoy = new Date();
  let edad = hoy.getFullYear() - nacimiento.getFullYear();
  const m = hoy.getMonth() - nacimiento.getMonth();
  if (m < 0 || (m === 0 && hoy.getDate() < nacimiento.getDate())) edad -= 1;
  return edad;
}

// ============================================================
// Creación de la solicitud (al salir del paso 2)
// ============================================================

async function crearSolicitud(botón) {
  const liberar = ocupar(botón, 'Guardando…');

  try {
    const data = await api(`/api/public/apoyos/${PROGRAMA}/solicitudes`, {
      method: 'POST',
      body: {
        nombre: state.datos.nombre,
        numero_acceso: state.datos.numero_acceso,
        telefono: state.datos.telefono,
        // La planta viaja SIEMPRE como texto, y el `cliente_id` sólo si lo que
        // escribió coincide con uno del catálogo. Así el dato estructurado no
        // se pierde donde existe, y quien trabaja en una planta que no está en
        // la lista igual se registra (mig. 182).
        planta: state.datos.planta || null,
        cliente_id: clienteIdDeLaPlanta(state.datos.planta),
        ciudad: state.datos.ciudad || null,
        correo: state.datos.correo,
        tiene_tarjeta_gainco: state.datos.tarjeta === 'si',
        // Sólo viaja si contestó que sí. El backend rechaza el par incoherente
        // —CLABE con `tiene_tarjeta_gainco: false`— y con razón: sería una
        // cuenta de la que nadie sabe de quién es.
        clabe: state.datos.tarjeta === 'si' ? state.datos.clabe : null,
        consentimiento: true,
        // El backend descarta la solicitud (201 falso, cero escritura) si este
        // campo trae valor. Una persona nunca lo ve; sólo un bot que llena
        // todos los inputs del DOM.
        website: $('#website')?.value || undefined,
        beneficiarios: state.hijos.map((h) => ({
          nombre: h.nombre.trim(),
          fecha_nacimiento: h.fecha_nacimiento || null,
          nivel: h.nivel || null,
          escuela: h.escuela?.trim() || null,
        })),
      },
    });

    state.token = data.token;
    state.solicitud = data;
    guardarSesion(data.token, data.folio);
    limpiarBorrador();

    irAPaso(3);
  } catch (err) {
    snackbar(err.message);
  } finally {
    liberar();
  }
}

// ============================================================
// Documentos
// ============================================================

/**
 * Comprime la foto antes de subirla. Los PDF pasan intactos, y si la
 * compresión no mejora el tamaño se manda el original: nunca se entrega un
 * archivo peor que el que el trabajador eligió.
 */
async function comprimirImagen(file) {
  if (!file.type.startsWith('image/')) return file;

  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const escala = Math.min(1, FOTO_LADO_MAX / Math.max(bitmap.width, bitmap.height));
    if (escala === 1 && file.size < 900_000) return file;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * escala);
    canvas.height = Math.round(bitmap.height * escala);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', FOTO_CALIDAD));
    bitmap.close?.();

    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' });
  } catch {
    // Si el navegador no puede procesarla, se sube tal cual: perder la foto
    // sería peor que subir una pesada.
    return file;
  }
}

/**
 * Sube un documento y REEVALÚA la pantalla contra el estado nuevo.
 *
 * 🐞 Antes repintaba `#docs-lista` fijo, el contenedor del paso 3. Quien subía
 * desde la pantalla de regreso —que es el camino principal: ahí llega el acuse
 * ámbar, el botón «Ya me registré», el rescate por folio y el link `?t=`—
 * repintaba un contenedor OCULTO, así que su renglón se quedaba en «Subiendo…»
 * con `is-busy` (opacidad 0.6 y sin eventos) para siempre. Recargar lo
 * arreglaba porque `abrirRegreso` sí pinta el contenedor correcto.
 *
 * Y aun arreglando eso quedaba el hueco de fondo: quien completaba sus papeles
 * al volver nunca veía el acuse verde, la ÚNICA pantalla autorizada a decir
 * «ya no tienes que hacer nada más». Por eso al terminar se delega en
 * `mostrarSolicitud()` en vez de repintar y ya.
 */
async function subirDocumento(file, tipo, beneficiarioId, uploadEl) {
  uploadEl.classList.add('is-busy');
  const ayuda = $('[data-ayuda]', uploadEl);
  const ayudaOriginal = ayuda.textContent;
  ayuda.textContent = 'Subiendo…';

  // La llamada a la acción se calla mientras sube: el renglón no acepta toques
  // (`is-busy` corta `pointer-events`) y seguir diciendo «toca para…» es
  // pedirle algo que no va a funcionar.
  const cta = $('[data-cta]', uploadEl);
  const ctaOriginal = cta?.textContent || '';
  if (cta) cta.textContent = '';

  // Se le enseña la foto ANTES de que termine de subir, no después: es el
  // instante en que todavía tiene el papel enfrente y puede repetirla si salió
  // movida. Enseñársela al final sería enseñársela cuando ya se fue.
  pintarPreview(uploadEl, recordarPreview(beneficiarioId, tipo, file));

  // El contenedor se deriva del DOM, no se nombra: es la única fuente que no
  // puede desincronizarse de dónde está mirando el trabajador.
  const contenedor = uploadEl.closest('[data-docs-lista]');
  const contexto = contenedor?.dataset.docsLista;
  // Se lee ANTES de subir: sirve para distinguir «acabo de completar» de
  // «vine a cambiar uno que ya estaba», dos cosas que terminan en la misma
  // pantalla y merecen distinto aviso.
  const yaEstabaCompleto = Boolean(state.solicitud?.completo);

  try {
    const comprimido = await comprimirImagen(file);

    // Las fotos ya salen de la compresión en cientos de kB; lo que puede pasar
    // de aquí es un PDF escaneado a máxima calidad. El backend lo corta en 30
    // MB, pero con la red de una planta eso es esperar la subida completa para
    // recibir un error de multer que no le dice nada a nadie.
    if (comprimido.size > TAMANO_MAX_BYTES) {
      throw new Error('Ese archivo pesa demasiado. Tómale una foto en vez de mandar el archivo.');
    }

    const formData = new FormData();
    formData.append('archivo', comprimido, comprimido.name);
    formData.append('tipo', tipo);
    if (beneficiarioId) formData.append('beneficiario_id', beneficiarioId);

    const data = await api(`/api/public/apoyos/solicitudes/${state.token}/documentos`, {
      method: 'POST', formData,
    });

    state.solicitud = data;

    if (contexto === 'alta') {
      // Dentro del alta el trabajador sigue en su flujo: se repinta y él
      // decide cuándo tocar «Terminar». Sacarlo de aquí le quitaría el control
      // justo cuando todavía puede subir el papel del siguiente hijo.
      renderDocs(contenedor);
    } else {
      // Subir NO des-rechaza: eso lo hace el botón «enviar de nuevo», y a
      // propósito. Aquí sólo se confirma que el archivo llegó y se recuerda
      // que falta el aviso, que es el paso que la gente olvida.
      if (contexto === 'rechazo') {
        snackbar(state.solicitud.puede_reenviar
          ? 'Guardada. Ya sólo falta tocar «Ya lo corregí, enviar de nuevo».'
          : 'Guardada. Todavía te falta cambiar otro papel.');
      } else if (yaEstabaCompleto) {
        // Vino desde el acuse verde a cambiar un papel que ya estaba. Al
        // terminar vuelve solo al acuse —la pantalla la decide el estado, no
        // el camino—, así que el aviso es lo que explica el salto.
        snackbar('Listo, ya la cambiamos.');
      }
      mostrarSolicitud();
    }
  } catch (err) {
    // La miniatura se retira con el archivo que no llegó: dejarla afirmaría
    // en pantalla que ese papel ya está mandado. Repintar restaura también el
    // ícono, que `pintarPreview` había sustituido.
    recordarPreview(beneficiarioId, tipo, null);

    // Carrera: RH marcó la solicitud `no_procede` mientras esta subida iba a
    // mitad de camino. No es un error de ESTE archivo —restaurar el renglón
    // de subida prometería que puede reintentarlo, y ya no puede—, así que la
    // pantalla entera se rederiva del estado actual en vez de quedarse aquí.
    if (err.code === 'SOLICITUD_NO_PROCEDE') {
      await refrescarYMostrar();
      return;
    }

    snackbar(err.message);
    ayuda.textContent = ayudaOriginal;
    if (cta) cta.textContent = ctaOriginal;
    if (contenedor) renderDocs(contenedor);
  } finally {
    // El nodo puede haber sido reemplazado por el repintado; quitar la clase
    // de un huérfano es inocuo y cubre el camino de error, donde sigue vivo.
    uploadEl.classList.remove('is-busy');
  }
}

/** Documentos requeridos del programa, con su etiqueta y su texto de ayuda. */
function requeridos() {
  const docs = state.programa?.config?.documentos || [];
  return docs.filter((d) => d.requerido !== false);
}

/**
 * Guarda una miniatura del archivo que el trabajador acaba de elegir.
 *
 * Es lo único que le permite comprobar QUÉ mandó. Sin esto, una foto movida,
 * el papel del otro hijo o una captura equivocada se veían idénticas a la
 * correcta —un renglón verde— y el error aparecía días después, en el rechazo.
 *
 * El object URL anterior se revoca siempre: cada foto retiene su bitmap
 * completo en memoria, y en un teléfono de 2 GB con seis papeles reemplazados
 * eso es lo que hace que la pestaña se muera a la mitad del trámite.
 */
function recordarPreview(beneficiarioId, tipo, file) {
  const clave = `${beneficiarioId}:${tipo}`;
  const anterior = state.previews.get(clave);
  if (anterior) URL.revokeObjectURL(anterior);

  if (!file || !file.type?.startsWith('image/')) {
    state.previews.delete(clave);
    return null;
  }
  const url = URL.createObjectURL(file);
  state.previews.set(clave, url);
  return url;
}

/** Pinta la miniatura dentro del avatar, o lo deja con su ícono. */
function pintarPreview(label, url) {
  const avatar = $('[data-avatar]', label);
  if (!avatar || !url) return;
  avatar.classList.add('has-thumb');
  const img = document.createElement('img');
  img.src = url;
  // Decorativa: lo que el papel ES ya lo dice la etiqueta de al lado, y
  // describir «foto del acta» a un lector de pantalla no agrega nada.
  img.alt = '';
  avatar.textContent = '';
  avatar.append(img);
}

/**
 * Pinta, por hijo, un renglón por documento requerido. Es la misma vista en el
 * paso 3 y en la pantalla de regreso: lo que cambia es dónde se monta.
 */
function renderDocs(contenedor) {
  if (!contenedor || !state.solicitud) return;
  contenedor.textContent = '';

  // 'alta' | 'regreso' | 'rechazo' — cambia el énfasis de lo pendiente.
  const contexto = contenedor.dataset.docsLista;

  const faltantesPorHijo = new Map(
    (state.solicitud.faltantes || []).map((f) => [f.beneficiario_id, f.tipos]),
  );
  const rechazadosPorHijo = new Map(
    (state.solicitud.rechazados || []).map((r) => [r.beneficiario_id, r.tipos]),
  );

  state.solicitud.beneficiarios.forEach((b) => {
    const nodo = $('#tpl-docs-hijo').content.cloneNode(true);
    const card = $('[data-docs-hijo]', nodo);
    $('[data-nombre]', card).textContent = b.nombre;

    const faltan = faltantesPorHijo.get(b.id) || [];
    const rechazados = rechazadosPorHijo.get(b.id) || [];
    const chip = $('[data-faltan]', card);

    // Tres estados y no dos, en este orden de urgencia: lo rechazado pesa más
    // que lo que falta —ya hubo un viaje en balde— y ambos pesan más que el
    // «Completo», que sólo se gana cuando no queda ninguno de los dos.
    chip.classList.remove('chip-warn', 'chip-ok', 'chip-error');
    if (rechazados.length) {
      chip.textContent = rechazados.length === 1 ? 'Revisa 1' : `Revisa ${rechazados.length}`;
      chip.classList.add('chip-error');
      show(chip);
    } else if (faltan.length) {
      chip.textContent = faltan.length === 1 ? 'Falta 1' : `Faltan ${faltan.length}`;
      chip.classList.add('chip-warn');
      show(chip);
    } else {
      chip.textContent = 'Completo';
      chip.classList.add('chip-ok');
      show(chip);
    }

    const slots = $('[data-slots]', card);
    const porTipo = new Map((b.documentos || []).map((d) => [d.tipo, d]));

    requeridos().forEach((req) => {
      const fila = $('#tpl-upload').content.cloneNode(true);
      const label = $('[data-upload]', fila);
      const input = $('[data-input]', fila);
      const doc = porTipo.get(req.tipo);

      $('[data-etiqueta]', label).textContent = req.etiqueta || req.tipo;
      const ayuda = $('[data-ayuda]', label);
      const cta = $('[data-cta]', label);

      if (doc && doc.estado === 'rechazado') {
        // ROJO, y sólo este. El color señala el archivo exacto que hay que
        // volver a tomar; el texto es el motivo que escribió RH, que es lo
        // único que le dice qué está mal.
        label.classList.add('is-rejected');
        ayuda.textContent = doc.motivo || 'No nos sirvió.';
        cta.textContent = 'Toca para mandar otra';
        $('[data-avatar]', label).innerHTML =
          '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5"/><circle cx="12" cy="16.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="9"/></svg>';
      } else if (doc) {
        // Verde: de su lado ya quedó. Da igual si RH todavía no la revisa —
        // «pendiente» es trabajo de la oficina, no del trabajador, y pintarlo
        // de otro color le pediría una acción que no existe.
        label.classList.add('is-done');
        ayuda.textContent = doc.subido_por_rh
          ? 'La subió Recursos Humanos'
          : 'Ya la recibimos';
        cta.textContent = 'Toca para cambiarla';
        $('[data-avatar]', label).innerHTML =
          '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
      } else {
        // `is-missing` (ámbar) existía en la hoja de estilos desde el primer
        // día y ningún camino lo aplicaba: un papel pendiente se veía igual
        // que uno que el trabajador ni ha mirado.
        //
        // Pero sólo se marca al VOLVER. Durante el alta, todos los papeles
        // están pendientes por definición: teñir de ámbar la pantalla entera
        // en el paso 3 convertiría el estado normal en una alarma. Al volver
        // es distinto — entró justamente a completar, y lo que falta es la
        // respuesta a la pregunta que trae.
        if (contexto !== 'alta') label.classList.add('is-missing');
        ayuda.textContent = req.ayuda || '';
        // La acción se nombra completa. Decía «toca para tomar la foto»
        // cuando ya no hay `capture` y el selector ofrece también la galería —
        // y para la mayoría el acta YA está en el teléfono, se la mandaron por
        // WhatsApp. Prometer sólo la cámara le pide volver a fotografiar un
        // papel que quizá ni tiene a la mano.
        cta.textContent = 'Toca para tomar la foto o escogerla de tu galería';
      }

      // La miniatura sobrevive al repintado, que ocurre en cada subida.
      pintarPreview(label, state.previews.get(`${b.id}:${req.tipo}`));

      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (file) subirDocumento(file, req.tipo, b.id, label);
        input.value = '';
      });

      slots.append(label);
    });

    contenedor.append(card);
  });

  // El botón del alta habla del estado real de los papeles, no de un deseo.
  if (contexto === 'alta') actualizarBotonAlta();
}

/**
 * «Terminar» sólo cuando hay algo terminado.
 *
 * El paso 3 ofrecía un único botón grande que decía «Terminar» aunque no se
 * hubiera subido ni una foto — y llevaba a un acuse ámbar titulado «Te falta
 * 1 paso». Es la secuencia que hace dudar de si el registro se guardó: el
 * trabajador declaró que terminó y el sistema le contestó que no.
 * Aquí el botón nombra lo que de verdad va a pasar al tocarlo.
 */
function actualizarBotonAlta() {
  const botón = $('#btn-enviar');
  if (!botón || !state.solicitud) return;
  botón.textContent = state.solicitud.completo
    ? 'Terminar'
    : 'Guardar y subir los papeles después';
}

// ============================================================
// Acuse
// ============================================================

function renderAcuse() {
  const s = state.solicitud;
  const completo = s.completo;
  // Que RH ya lo haya revisado y aceptado es MÁS que tener los papeles
  // completos, y el acuse lo dice: si no, un trabajador aprobado y otro cuyo
  // expediente nadie ha abierto leen exactamente la misma pantalla.
  const aprobada = s.estado === 'validada';

  $('#acuse-folio').textContent = s.folio;

  const icono = $('#acuse-icon');
  icono.classList.toggle('ok', completo);
  icono.classList.toggle('warn', !completo);
  icono.innerHTML = completo
    ? '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
    : '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8.5v5"/><circle cx="12" cy="17" r="1.15" fill="currentColor" stroke="none"/><path d="M10.3 3.9 2.6 17.4A1.9 1.9 0 0 0 4.3 20.3h15.4a1.9 1.9 0 0 0 1.7-2.9L13.7 3.9a1.9 1.9 0 0 0-3.4 0Z"/></svg>';

  if (completo) {
    // Única pantalla del flujo autorizada a decir que ya no hay nada que hacer.
    const n = s.beneficiarios.length;
    const hijos = n === 1 ? 'tu hijo' : `tus ${n} hijos`;

    $('#acuse-titulo').textContent = aprobada
      ? 'Tu apoyo quedó aprobado.'
      : 'Listo. Ya no tienes que hacer nada más.';
    $('#acuse-mensaje').textContent = aprobada
      ? `Recursos Humanos revisó los papeles de ${hijos} y los aceptó.`
      : `Recibimos tu registro y los papeles de ${hijos}.`;

    hide($('#acuse-faltantes'));
    hide($('#acuse-consecuencia'));
    hide($('#btn-subir-ahora'));
    hide($('#acuse-oficina'));

    // Aquí es donde nace la pregunta «¿y entonces qué me van a dar?»: es la
    // última pantalla del trámite y, para quien entró por su link, la primera
    // que ve. La mecánica no puede vivir sólo en el inicio.
    show($('#acuse-siguiente'));

    // La salida de vuelta a los papeles. Sólo mientras haya plazo: pasado el
    // cierre el backend rechaza la subida, y ofrecer un botón que no puede
    // cumplir es peor que no ofrecerlo.
    $('#btn-ver-papeles').classList.toggle('hidden', !programaAbierto());
  } else {
    // «Te falta 1 paso» encima de una lista que enumera tres papeles de dos
    // hijos invita a contar y a que la cuenta no cuadre. Sin dígito, «un paso»
    // se lee como «ya casi», que es lo que se quería decir.
    $('#acuse-titulo').textContent = 'Te falta un paso';
    $('#acuse-mensaje').innerHTML =
      'Ya te apartamos, pero tu registro <b>todavía no está completo</b>.';

    const lista = $('#acuse-faltantes-lista');
    lista.textContent = '';
    (s.faltantes || []).forEach((f) => {
      const li = document.createElement('li');
      const etiquetas = f.etiquetas.join(' y ');
      // El `<span>` no es decorativo: el `<li>` es flex para colocar el bullet,
      // y sin él «De», el nombre y la lista de papeles se volvían tres flex
      // items —tres columnas— en lugar de una frase.
      li.innerHTML = `<span>De <b>${escapar(f.beneficiario)}</b>: ${escapar(etiquetas.toLowerCase())}</span>`;
      lista.append(li);
    });

    // Sin fecha de cierre el renglón se oculta en vez de quedarse vacío: un
    // <div> sin texto dentro del panel deja el gap de 10px de `.panel` y se
    // lee como un hueco sin causa.
    const cierre = s.programa?.cierre;
    const deadline = $('#acuse-deadline');
    if (cierre) {
      deadline.textContent = `Tienes hasta el ${formatearFecha(cierre)}.`;
      show(deadline);
    } else {
      hide(deadline);
    }

    show($('#acuse-faltantes'));
    show($('#acuse-consecuencia'));
    show($('#btn-subir-ahora'));
    show($('#acuse-oficina'));
    hide($('#acuse-siguiente'));
    hide($('#btn-ver-papeles'));
  }

  setView('view-acuse');
}

const escapar = (t) => String(t).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/**
 * '2026-08-21' → 'viernes 21 de agosto'. La fecha la genera el backend; aquí
 * sólo se le da forma para leerla dentro de una frase, y por eso se quita la
 * coma que mete `toLocaleDateString` («viernes, 21 de agosto» lee raro en
 * «Tienes hasta el …»).
 */
function formatearFecha(iso) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d
    .toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
    .replace(',', '');
}

// ============================================================
// Navegación entre pasos
// ============================================================

const NOMBRES_PASO = { 1: 'Tus datos', 2: 'Tus hijos', 3: 'Papeles' };

function irAPaso(n) {
  state.paso = n;
  // Cambiar de paso es cambiar de pantalla aunque la `<section>` sea la misma,
  // y el aviso pertenece al paso donde se produjo: el «falta marcar la casilla»
  // del paso 2 seguía flotando sobre la lista de papeles del paso 3, tapándola.
  cerrarSnackbar();

  [1, 2, 3].forEach((i) => {
    document.getElementById(`step-${i}`).classList.toggle('hidden', i !== n);
  });

  $('#progress-paso').textContent = `Paso ${n} de 3`;
  $('#progress-nombre').textContent = NOMBRES_PASO[n];
  $('#progress-track').setAttribute('aria-valuenow', String(n));
  $$('#progress-track > span').forEach((s, i) => s.classList.toggle('on', i < n));

  // A partir del paso 3 el registro ya existe: la intro y el panel de mecánica
  // estorban, y no hay «regresar» porque los datos ya se enviaron.
  if (n === 3) {
    hide($('#form-intro'));
    hide($('#panel-mecanica'));
    renderDocs($('#docs-lista'));
    const aviso = $('#aviso-guardado');
    if (aviso) aviso.remove();
    const nota = document.createElement('div');
    nota.id = 'aviso-guardado';
    nota.className = 'panel panel-info';
    // «Puedes volver después» no dice CÓMO ni A DÓNDE, y la instrucción de
    // guardar el folio sólo vivía en el acuse — quien cierra aquí nunca la
    // veía. Este aviso es, para mucha gente, la última pantalla que lee.
    nota.innerHTML =
      `<div class="label">Tu registro ya quedó guardado</div>
       <p class="body" style="font-size:15px;line-height:21px">
         Tu folio es <b>${escapar(state.solicitud.folio)}</b>.
         <b>Toma una captura de pantalla</b> para no perderlo.
       </p>
       <p class="body" style="font-size:15px;line-height:21px">
         Si no tienes los papeles ahora, puedes cerrar. Para volver, entra al
         mismo link y toca <b>«Ya me registré»</b>.
       </p>`;
    $('#step-3').prepend(nota);
  }

  if (n === 2) renderHijos();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ============================================================
// Pantalla de regreso
// ============================================================

async function abrirRegreso(token) {
  state.token = token;
  try {
    state.solicitud = await api(`/api/public/apoyos/solicitudes/${token}`);
  } catch (err) {
    snackbar(err.message);
    setView('view-rescate');
    return;
  }
  mostrarSolicitud();
}

/**
 * Carrera con RH: el trabajador tenía la página abierta cuando marcaron su
 * solicitud como `no_procede`, y una subida o un reenvío que iba a mitad de
 * camino se topa con el 409 `SOLICITUD_NO_PROCEDE`. No es un error suelto que
 * mostrar en un snackbar —el trabajador no hizo nada mal—, así que se vuelve
 * a pedir la solicitud y se rederiva la pantalla del estado que tiene AHORA,
 * igual que hace cualquier otro regreso de este flujo.
 */
async function refrescarYMostrar() {
  try {
    state.solicitud = await api(`/api/public/apoyos/solicitudes/${state.token}`);
  } catch (err) {
    snackbar(err.message);
    return;
  }
  mostrarSolicitud();
}

/**
 * Decide qué pantalla le toca al estado ACTUAL de la solicitud.
 *
 * Existe porque antes no existía: cada camino —carga con `?t=`, rescate por
 * folio, fin de una subida— elegía su vista por su cuenta, y por eso divergían.
 * El caso que lo destapó: una solicitud RECHAZADA con los papeles completos
 * entraba por la rama `completo` y le mostraba al trabajador el acuse VERDE
 * («ya no tienes que hacer nada más») de un apoyo que no va a recibir. El
 * backend mandaba `estado` y `motivo_rechazo` desde el primer día; nadie los
 * leía.
 *
 * El orden importa: lo que RH decidió pesa más que el conteo de papeles.
 * `no_procede` va PRIMERO incluso que `rechazada` (contrato de la regla de
 * bajas, mig. 183): es el único estado TERMINAL —rechazada es recuperable,
 * el trabajador corrige y reenvía; no_procede no— y por eso pesa más que
 * cualquier otra lectura del estado.
 *
 * `otorgamiento` (backend 2026-08-31, pago del miércoles 2-sep) se revisa
 * ANTES que `completo`: el backend sólo lo calcula (`calcularOtorgamientoPublico`)
 * cuando la solicitud YA está validada y completa, así que es un caso MÁS
 * específico del mismo `completo` que ya cae en `renderAcuse()` — nunca un
 * estado aparte. Si `otorgamiento` viene `null` (programa sin monto definido
 * todavía, o activo al corte sin resolver de forma concluyente) la pantalla
 * sigue siendo exactamente la de siempre.
 */
function mostrarSolicitud() {
  const s = state.solicitud;
  if (!s) return;
  if (s.estado === 'no_procede') renderNoProcede();
  else if (s.estado === 'rechazada') renderRechazo();
  else if (s.otorgamiento) renderOtorgamiento();
  else if (s.completo) renderAcuse();
  else renderRegreso();
}

/**
 * La lista de papeles, hijo por hijo.
 *
 * Es la pantalla de trabajo del trámite y se llega a ella de dos maneras: para
 * completar lo que falta, y —desde el acuse verde— para revisar o cambiar algo
 * que ya se mandó. El título dice cuál de las dos es, porque «Te faltan
 * papeles» encima de una lista entera en verde era una contradicción que
 * mandaba al trabajador a buscar un faltante inexistente.
 */
function renderRegreso() {
  const s = state.solicitud;

  $('#regreso-titulo').textContent = s.completo ? 'Tus papeles' : 'Te faltan papeles';
  $('#regreso-sub').textContent = `${s.nombre} · folio ${s.folio}`;

  // Pasado el cierre el backend rechaza la subida (`assertProgramaAbierto`),
  // pero los botones se veían idénticos: el trabajador se enteraba DESPUÉS de
  // esperar a que subiera la foto, con un snackbar. Se avisa antes.
  const abierto = programaAbierto();
  $('#regreso-cerrado').classList.toggle('hidden', abierto);
  $('#regreso-lista').classList.toggle('hidden', !abierto);

  if (abierto) renderDocs($('#regreso-lista'));
  setView('view-regreso');
}

/** RH revisó y no aceptó. Con el motivo textual y, si aún hay plazo, la salida. */
function renderRechazo() {
  const s = state.solicitud;

  $('#rechazo-folio').textContent = s.folio;
  $('#rechazo-sub').textContent = `${s.nombre} · folio ${s.folio}`;

  // El panel de arriba resume; el detalle de QUÉ papel está mal vive pegado a
  // cada renglón rojo de abajo, que es donde el trabajador va a actuar.
  const cuantos = (s.rechazados || []).reduce((n, r) => n + r.tipos.length, 0);
  $('#rechazo-motivo').textContent = s.motivo_rechazo
    || (cuantos === 1
      ? 'Hay un papel que no nos sirvió. Abajo te decimos cuál.'
      : `Hay ${cuantos} papeles que no nos sirvieron. Abajo te decimos cuáles.`);

  // Un rechazo no es el final mientras haya plazo: al volver a tomar la foto,
  // la nueva reemplaza a la anterior (`upsertDocumento` ya lo soporta). Sin
  // esta salida, la pantalla sería una puerta cerrada.
  const abierto = programaAbierto();
  $('#rechazo-accion').classList.toggle('hidden', !abierto);

  if (abierto) {
    renderDocs($('#rechazo-lista'));

    // `puede_reenviar` lo decide el backend con la misma regla que aplica al
    // recibir el reenvío: tenerla en dos sitios es garantizar que se separen.
    const listo = Boolean(s.puede_reenviar);
    const botón = $('#btn-reenviar');

    // «Todavía no» se pinta, pero NO se apaga: un botón sordo al toque, con la
    // explicación debajo y fuera de pantalla, es indistinguible de una app
    // rota para quien no está acostumbrado a un celular. Al tocarlo contesta
    // por qué y lleva al papel que lo está deteniendo.
    botón.disabled = false;
    botón.classList.toggle('is-locked', !listo);

    // `aria-disabled` sería mentir en la otra dirección: le anunciaría a un
    // lector de pantalla que el botón no hace nada y luego el botón contesta.
    // Lo correcto es que esté habilitado y que su descripción —la línea de
    // abajo, la misma que lee todo el mundo— diga qué falta para usarlo.
    botón.setAttribute('aria-describedby', 'reenviar-ayuda');

    $('#reenviar-ayuda').textContent = listo
      ? 'Recursos Humanos lo va a revisar otra vez.'
      : 'Primero cambia el papel marcado en rojo de arriba.';
  }

  setView('view-rechazo');
}

/**
 * RH determinó que este registro no procede — por ejemplo, baja del
 * trabajador antes de la fecha de corte del programa (contrato de la regla de
 * bajas, mig. 183). A diferencia del rechazo, aquí no hay papel que corregir
 * ni reenvío que mandar: es un estado TERMINAL, sin ninguna acción posible
 * del lado del trabajador. `motivo_no_procede` lo escribe RH y viaja tal
 * cual, nunca un literal fijo — es lo único que le explica por qué. El
 * respaldo sólo cubre que la solicitud llegue sin motivo, algo que el CHECK
 * del backend no debería permitir; no reemplaza uno real.
 */
function renderNoProcede() {
  const s = state.solicitud;
  $('#no-procede-folio').textContent = s.folio;
  $('#no-procede-sub').textContent = `${s.nombre} · folio ${s.folio}`;
  $('#no-procede-motivo').textContent = s.motivo_no_procede
    || 'Recursos Humanos determinó que este registro no procede.';
  setView('view-no-procede');
}

/** Mismas opciones que el `<select>` del paso 2 — es el único vocabulario que existe. */
const NIVELES = {
  preescolar: 'Kínder / preescolar',
  primaria: 'Primaria',
  secundaria: 'Secundaria',
  preparatoria: 'Preparatoria',
  universidad: 'Universidad',
};

/** 3800 → '$3,800'. El apoyo se otorga en pesos enteros, sin centavos. */
function formatearMonto(monto) {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency', currency: 'MXN', maximumFractionDigits: 0,
  }).format(monto);
}

/**
 * Hijos de la solicitud que NO quedaron reflejados en `otorgamiento.hijos`, o
 * que sí quedaron pero con algún documento rechazado.
 *
 * En la práctica esto casi nunca dispara: `calcularOtorgamientoPublico` (el
 * backend) exige `faltantes.completo` —cero rechazados, cero faltantes— antes
 * de calcular el otorgamiento, así que cuando esta pantalla se muestra TODOS
 * los beneficiarios ya están en `otorgamiento.hijos` sin ningún papel rojo.
 * Se comprueba de todos modos porque el trabajador puede subir un papel nuevo
 * —o RH puede rechazar uno que antes estaba en verde— DESPUÉS de que esta
 * misma respuesta ya viajó, y esta pantalla no vuelve a pedirla sola.
 */
function hijosSinApoyo(s) {
  const otorgados = new Set((s.otorgamiento?.hijos || []).map((h) => h.nombre));
  return (s.beneficiarios || [])
    .map((b) => {
      const rechazado = (b.documentos || []).find((d) => d.estado === 'rechazado');
      if (otorgados.has(b.nombre) && !rechazado) return null;
      return { nombre: b.nombre, motivo: rechazado?.motivo || null };
    })
    .filter(Boolean);
}

/**
 * RH ya validó la solicitud y el backend calculó cuánto le toca
 * (`otorgamiento`, backend 2026-08-31, pago del miércoles 2-sep). Sólo se
 * llega aquí cuando `otorgamiento` no es `null` — ver la nota en
 * `mostrarSolicitud()`. Nunca se muestra `monto_por_hijo` suelto, sólo el
 * total ya multiplicado: mismo criterio que aplica el backend al construirlo.
 */
function renderOtorgamiento() {
  const s = state.solicitud;
  const o = s.otorgamiento;

  $('#otorgamiento-sub').textContent = `${s.nombre} · folio ${s.folio}`;
  $('#otorgamiento-folio').textContent = s.folio;

  const listaHijos = $('#otorgamiento-hijos');
  listaHijos.textContent = '';
  o.hijos.forEach((h) => {
    const li = document.createElement('li');
    const nivel = h.nivel ? (NIVELES[h.nivel] || h.nivel) : null;
    li.innerHTML = `<span><b>${escapar(h.nombre)}</b>${nivel ? ` — ${escapar(nivel)}` : ''}</span>`;
    listaHijos.append(li);
  });

  $('#otorgamiento-monto').textContent = `Se te otorgó: ${formatearMonto(o.monto_total)}`;

  let deposito;
  if (o.deposito === 'tarjeta_gainco') deposito = 'Se deposita en tu tarjeta GAINCO';
  else if (o.deposito === 'clabe') {
    deposito = `Se deposita en tu cuenta CLABE terminación ····${o.clabe_terminacion}`;
  } else deposito = 'Recursos Humanos te contactará para el depósito';
  $('#otorgamiento-deposito').textContent = `${deposito}. Fecha de pago: ${formatearFecha(o.fecha_pago)}.`;

  // Ver la nota de `hijosSinApoyo`: casi nunca tiene algo que mostrar. Tono
  // neutro a propósito —ni rojo ni ámbar— porque el apoyo YA está aprobado;
  // esto es una revisión aparte, no una amenaza sobre el dinero que se acaba
  // de anunciar arriba.
  const pendientes = hijosSinApoyo(s);
  const panelPendientes = $('#otorgamiento-pendientes');
  if (pendientes.length) {
    const listaPendientes = $('#otorgamiento-pendientes-lista');
    listaPendientes.textContent = '';
    pendientes.forEach((p) => {
      const li = document.createElement('li');
      const detalle = p.motivo ? escapar(p.motivo) : 'seguimos revisando su expediente';
      li.innerHTML = `<span>De <b>${escapar(p.nombre)}</b>: ${detalle}</span>`;
      listaPendientes.append(li);
    });
    show(panelPendientes);
  } else {
    hide(panelPendientes);
  }

  setView('view-otorgamiento');
}

/**
 * Avisa a RH que ya quedó. Explícito y con confirmación en pantalla: para el
 * trabajador, este botón es el equivalente a entregar los papeles en la
 * ventanilla, y necesita ver que se recibieron.
 */
async function reenviar(botón) {
  const liberar = ocupar(botón, 'Enviando…');

  try {
    state.solicitud = await api(`/api/public/apoyos/solicitudes/${state.token}/reenviar`, {
      method: 'POST',
    });
    snackbar('Listo. Recursos Humanos va a revisar tus papeles otra vez.');
    // El botón se libera aunque la vista se vaya a re-renderizar: si
    // `mostrarSolicitud()` cae otra vez en `view-rechazo` (o el trabajador
    // vuelve a esta pantalla más tarde), tiene que verse como «Volver a
    // enviar», no como el spinner congelado de la última llamada.
    liberar();
    mostrarSolicitud();
  } catch (err) {
    // Misma carrera que en `subirDocumento`: RH marcó `no_procede` mientras
    // el trabajador tenía la pantalla de rechazo abierta. Rederivar en vez de
    // reactivar un botón «enviar de nuevo» que ya no aplica a nada.
    if (err.code === 'SOLICITUD_NO_PROCEDE') {
      liberar();
      await refrescarYMostrar();
      return;
    }

    snackbar(err.message);
    liberar();
  }
}

/**
 * ¿Sigue abierto el plazo? Se lee del programa que devolvió el backend —la
 * ventana la evalúa Postgres con `CURRENT_DATE`, nunca el reloj del celular,
 * que en estos teléfonos puede ir días desfasado.
 */
function programaAbierto() {
  return state.programa?.abierto !== false;
}

// ============================================================
// Arranque
// ============================================================

async function init() {
  const params = new URLSearchParams(window.location.search);

  try {
    const [programa, catalogo] = await Promise.all([
      api(`/api/public/apoyos/${PROGRAMA}`),
      api('/api/public/apoyos/catalogo'),
    ]);
    state.programa = programa;
    state.catalogo = catalogo;
  } catch (err) {
    setView('view-cerrado');
    $('#view-cerrado').innerHTML =
      `<h1 class="headline">No pudimos cargar el registro</h1>
       <p class="body">${escapar(err.message)}</p>`;
    return;
  }

  if (state.programa.cierre) {
    // El chip decía «Cierra el viernes 21 de agosto» —en futuro— encima del
    // título «El registro ya cerró». Una contradicción en la misma pantalla
    // deja al lector sin saber cuál de las dos creer.
    const chip = $('#chip-cierre');
    chip.textContent = programaAbierto()
      ? `Cierra el ${formatearFecha(state.programa.cierre)}`
      : `Cerró el ${formatearFecha(state.programa.cierre)}`;
    show(chip);
  }

  montarRescate();
  montarConsulta();
  montarCerrado();
  montarHistorial();

  // El token en la URL ES una credencial explícita: quien abre SU link personal
  // va directo a su trámite. Lo que ya no ocurre es el salto automático por
  // `localStorage`: en planta se presta el celular, y ese atajo metía al
  // compañero dentro del registro ajeno. Ahora eso se elige en la bifurcación.
  const tokenURL = params.get('t');
  if (tokenURL) {
    await abrirRegreso(tokenURL);
    return;
  }

  if (params.get('rescate') === '1') {
    setView('view-rescate');
    return;
  }

  irAlInicio();
}

/**
 * Deja el alta lista para usarse: catálogo pintado, borrador restaurado,
 * listeners montados.
 *
 * Se separó de `init()` porque ahora se puede LLEGAR al inicio, no sólo
 * arrancar en él: desde «Regresar» del rescate y desde el «atrás» del teléfono.
 * Con la preparación enterrada en el camino de arranque, quien entraba por
 * `?rescate=1` —que corta antes— y volvía al inicio se encontraba unos botones
 * sin listeners y, si llegaba al formulario, los selectores de planta y ciudad
 * vacíos. Idempotente: llegar dos veces al inicio no duplica los listeners.
 */
let altaPreparada = false;
function prepararAlta() {
  if (altaPreparada || !programaAbierto()) return;
  altaPreparada = true;
  cargarBorrador();
  pintarCatalogo();
  renderHijos();
  recordarAyudas();
  montarFormulario();
  montarInicio();
}

/**
 * La puerta de entrada, venga de donde venga. Con el plazo cerrado el inicio
 * no es un destino válido —ofrecería registrarse a quien ya no puede—, así que
 * la misma llamada lleva a la pantalla de cierre, que sí tiene salidas.
 */
function irAlInicio() {
  if (!programaAbierto()) {
    mostrarCerrado();
    return;
  }
  prepararAlta();
  setView('view-inicio');
}

/**
 * Programa cerrado.
 *
 * Cerrar el registro cierra la puerta de ENTRADA, no el expediente de quien ya
 * pasó por ella. Antes esta pantalla era un punto final para todos: `init()`
 * cortaba aquí y ni el token guardado en el teléfono ni el rescate por folio
 * llegaban a montarse, así que un trabajador registrado se quedaba sin poder
 * ver su folio, qué papeles entregó ni qué decidió RH. Y `renderRegreso` ya
 * sabía comportarse con el programa cerrado —muestra el aviso y esconde los
 * botones de subir—: lo único que faltaba era dejarlo llegar.
 */
function mostrarCerrado() {
  const { token } = leerSesion();
  $('#btn-cerrado-mi-registro')?.classList.toggle('hidden', !token);
  $('#btn-cerrado-buscar')?.classList.remove('hidden');
  setView('view-cerrado');
}

function montarCerrado() {
  $('#btn-cerrado-mi-registro')?.addEventListener('click', async () => {
    const { token } = leerSesion();
    if (token) await abrirRegreso(token);
    else setView('view-rescate');
  });
  $('#btn-cerrado-buscar')?.addEventListener('click', () => setView('view-rescate'));
}

/**
 * Bifurcación de entrada. Dos caminos explícitos —registrarse o volver— en vez
 * de aterrizar en un formulario largo: es una sola decisión, y hace visible el
 * regreso, que antes vivía escondido al final del paso 1.
 */
/**
 * Estado de la bifurcación de inicio, según si ESTE teléfono ya tiene un
 * registro. Va aparte de `montarInicio` porque el folio aparece a mitad de la
 * sesión —en cuanto se crea la solicitud— y a esta pantalla se vuelve: con el
 * pintado dentro del montaje, quien terminaba el alta y regresaba al inicio se
 * encontraba el botón genérico «Ya me registré», sin su folio, como si no
 * hubiera pasado nada.
 *
 * Idempotente y simétrica en las dos ramas: se llama en cada entrada a la
 * vista, y una rama que sólo supiera poner y no quitar dejaría el botón
 * mintiendo si la sesión se borra.
 */
function pintarInicio() {
  const { folio } = leerSesion();
  const continuar = $('#btn-ya-registrado');
  const registrarse = $('#btn-registrarme');
  if (!continuar || !registrarse) return;

  // Si este teléfono ya tiene un registro, el segundo botón deja de ser una
  // pregunta y pasa a nombrarlo. Y aparece la salida para quien NO es esa
  // persona — el caso del celular prestado.
  //
  // Además se invierte la jerarquía: continuar pasa a ser el botón principal
  // y registrarse el secundario. Quien abre un teléfono que YA tiene un
  // registro casi siempre es esa persona volviendo, y con «Registrarme» de
  // primero lo normal era tocarlo por inercia y crear un duplicado que
  // después RH tiene que desenredar a mano. Se invierte el énfasis, no la
  // decisión: siguen siendo dos caminos explícitos y nadie es redirigido
  // solo — en planta se presta el celular.
  if (folio) {
    continuar.textContent = `Continuar con mi registro (${folio})`;
    continuar.classList.remove('btn-outlined');
    continuar.classList.add('btn-filled', 'is-first');

    registrarse.textContent = 'Registrarme (soy otra persona)';
    registrarse.classList.remove('btn-filled');
    registrarse.classList.add('btn-outlined');

    show($('#btn-otro-registro'));
  } else {
    continuar.textContent = 'Ya me registré, me falta subir papeles';
    continuar.classList.remove('btn-filled', 'is-first');
    continuar.classList.add('btn-outlined');

    registrarse.textContent = 'Registrarme';
    registrarse.classList.remove('btn-outlined');
    registrarse.classList.add('btn-filled');

    hide($('#btn-otro-registro'));
  }
}

function montarInicio() {
  pintarInicio();

  $('#btn-registrarme').addEventListener('click', () => {
    irAPaso(1);
    setView('view-form');
  });

  $('#btn-ya-registrado').addEventListener('click', async () => {
    const { token } = leerSesion();
    if (token) await abrirRegreso(token);
    else setView('view-rescate');
  });

  $('#btn-otro-registro').addEventListener('click', () => setView('view-rescate'));
}

function montarFormulario() {
  $('#form-datos').addEventListener('submit', (e) => {
    e.preventDefault();
    if (validarPaso1()) irAPaso(2);
    else enfocarPrimerError($('#step-1'));
  });

  $('#btn-agregar-hijo').addEventListener('click', () => {
    state.hijos.push(nuevoHijo());
    renderHijos();
    guardarBorrador();
    // El bloque recién agregado es lo que el usuario quiere ver.
    $('#hijos-lista').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  $('#btn-volver-1').addEventListener('click', () => irAPaso(1));

  $('#form-hijos').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validarPaso2()) {
      enfocarPrimerError($('#step-2'));
      return;
    }

    const consentimiento = $('#consentimiento-wrap');
    if (!$('#consentimiento').checked) {
      // El aviso se queda EN la casilla, no sólo en un snackbar que se
      // desvanece: quien vuelve a la pantalla treinta segundos después ya no
      // tiene ninguna pista de qué lo detuvo.
      consentimiento.classList.add('is-error');
      snackbar('Falta marcar la casilla del aviso de privacidad.');
      consentimiento.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    crearSolicitud(e.submitter || $('#form-hijos button[type="submit"]'));
  });

  $('#consentimiento').addEventListener('change', () => {
    $('#consentimiento-wrap').classList.remove('is-error');
  });

  // El paso 3 no tiene «regresar»: al llegar ahí la solicitud ya está creada y
  // los datos ya se enviaron, así que ofrecer volver prometería una edición
  // que no existe. Si se equivocó, RH lo corrige al conciliar.
  $('#btn-enviar').addEventListener('click', renderAcuse);

  // Retrocede de verdad en vez de apilar otra entrada: si no, «Regresar» y el
  // «atrás» del teléfono dejarían historiales distintos y volver dos veces
  // acabaría trayendo de nuevo el formulario que se acaba de abandonar.
  $('#btn-volver-inicio').addEventListener('click', () => volverAtras(irAlInicio));

  $$('#form-datos input, #form-datos select').forEach((el) => {
    el.addEventListener('input', () => limpiarError(el.closest('.field')));
  });

  // Contestar la pregunta de la tarjeta abre o cierra el campo de la CLABE. Los
  // radios no emiten `input` en todos los navegadores del piso de esta página
  // (Chrome 84), así que va por `change`, y limpia su propio error a mano.
  $$('input[name="tarjeta"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      limpiarError($('#f-tarjeta'));
      aplicarTarjeta();
    });
  });

  // La CLABE se teclea o se pega desde la app del banco. Se filtran los no
  // dígitos EN EL CAMPO —no sólo al leerlo— para que lo que ve escrito sea
  // exactamente lo que se va a mandar, y se cuenta en voz alta: 18 dígitos
  // copiados a mano en un celular se pierden a media cuenta, y sin el conteo
  // el único aviso llegaría al tocar «Continuar».
  $('#clabe').addEventListener('input', () => {
    limpiarError($('#f-clabe'));
    pintarConteoClabe();
  });
}

/**
 * Botones de las pantallas de CONSULTA (acuse y regreso).
 *
 * Se montan siempre, no dentro de `montarFormulario`: a esas dos vistas se
 * llega también por el link `?t=` y por el rescate con folio, caminos donde
 * `init()` retorna antes de montar el formulario. Vivían ahí y, por esas dos
 * entradas, sus botones quedaban muertos.
 */
function montarConsulta() {
  $('#btn-subir-ahora').addEventListener('click', renderRegreso);
  $('#btn-ver-acuse').addEventListener('click', renderAcuse);
  $('#btn-ver-papeles').addEventListener('click', renderRegreso);

  // Retrocede de verdad (decisión 15), igual que los demás «Regresar» de la
  // página: si no hay nada nuestro detrás —se llegó directo por el link
  // `?t=`—, cae al inicio, que sí ofrece una salida («Ver mi registro»).
  $('#btn-volver-no-procede')?.addEventListener('click', () => volverAtras(irAlInicio));
  $('#btn-volver-otorgamiento')?.addEventListener('click', () => volverAtras(irAlInicio));

  $('#btn-reenviar').addEventListener('click', (e) => {
    const botón = e.currentTarget;
    if (botón.classList.contains('is-locked')) {
      // Contestar el toque es el punto: dice qué falta y lleva el ojo al
      // renglón rojo, en vez de dejar al trabajador tocando un botón mudo.
      snackbar('Primero cambia el papel marcado en rojo.');
      $('#rechazo-lista .upload.is-rejected')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    reenviar(botón);
  });
}

function montarRescate() {
  const form = $('#form-rescate');
  if (!form || form.dataset.montado) return;
  form.dataset.montado = '1';

  $('#btn-volver-rescate')?.addEventListener('click', () => volverAtras(irAlInicio));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const folio = $('#folio').value.trim().toUpperCase();
    const acceso = $('#acceso_rescate').value.trim();
    const tel = $('#telefono_rescate').value.trim();

    limpiarError($('#f-folio'));
    limpiarError($('#f-acceso-rescate'));
    limpiarError($('#f-telefono-rescate'));

    if (folio.length !== 5) {
      marcarError($('#f-folio'), 'El folio tiene 5 caracteres.');
      return;
    }
    // Basta con UNA de las dos llaves (mig. 182). El error se pinta en el
    // teléfono, no en el gafete: es el campo que todo el mundo puede llenar.
    if (!acceso && !tel) {
      marcarError($('#f-telefono-rescate'), 'Escribe tu teléfono o tu número de gafete.');
      return;
    }

    const botón = form.querySelector('button[type="submit"]');
    const liberar = ocupar(botón, 'Buscando…');

    try {
      const data = await api('/api/public/apoyos/rescate', {
        method: 'POST',
        body: { folio, numero_acceso: acceso || null, telefono: tel || null },
      });
      state.token = data.token;
      state.solicitud = data;
      guardarSesion(data.token, data.folio);
      await abrirRegreso(data.token);
    } catch {
      // Mensaje idéntico exista o no la solicitud: el backend tampoco
      // distingue, para que nadie pueda cosechar folios probando.
      snackbar('No encontramos un registro con ese folio y número de acceso.');
    } finally {
      liberar();
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
