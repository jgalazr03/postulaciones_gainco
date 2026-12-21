// Lógica pura de «Tus documentos» (contrato v0.3): token en la marca de cámara, texto por
// `motivo`, `ayuda` del servidor y 400 VALIDATION_ERROR. Sin DOM.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  tokenValido, textoMotivo, ayudaServidor, esErrorDeValidacion, guardaMarca, tokenDeEnlace, recuperaToken, soltarTodo, TEXTOS_MOTIVO, esRecargaDeDocs,
} from '../src/empleos/candidatura-logica.js'

const TOKEN = 'ab12'.repeat(16)

// `almacen.js` real (sessionStorage de mentira y reloj controlado): comprueba la vigencia de verdad.
const mem = new Map()
globalThis.window = { sessionStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) } }
const { camara, enlaceDocs, vistaDocs } = await import('../src/empleos/almacen.js')
const CLAVE_DOCS = 'gainco_empleos_docs_v1'
const CLAVE_CAMARA = 'gainco_empleos_camara_v1'
const ahora = Date.now
const conReloj = (fn, ms) => { Date.now = () => ahora() + ms; try { return fn() } finally { Date.now = ahora } }
const limpia = () => mem.clear()

test('tokenValido: 64 hexadecimales y nada más', () => {
  assert.equal(tokenValido(TOKEN), true)
  assert.equal(tokenValido(TOKEN.toUpperCase()), true)
  for (const x of [null, undefined, 5, '', 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), ` ${TOKEN}`, {}]) assert.equal(tokenValido(x), false)
})

test('al tocar «Subir»: el token va a su clave propia y la marca camara va SIN token', () => {
  limpia()
  guardaMarca(camara, enlaceDocs, { clave: 'curp', parte: 1, token: TOKEN })
  assert.equal(enlaceDocs.leer().token, TOKEN)
  assert.equal('token' in camara.leer(), false)
  assert.equal(camara.leer().v, 'candidatura')
  assert.doesNotMatch(mem.get(CLAVE_CAMARA), new RegExp(TOKEN))
})

test('token inválido: no se guarda y deja el almacén propio vacío', () => {
  limpia()
  enlaceDocs.guardar({ token: TOKEN })
  guardaMarca(camara, enlaceDocs, { clave: 'curp', parte: 1, token: 'zz' })
  assert.equal(enlaceDocs.leer(), null)
  assert.equal(tokenDeEnlace(null), null)
  assert.equal(tokenDeEnlace({ token: 'zz' }), null)
})

test('recuperaToken: vigente → devuelve el token y borra las DOS claves (uso único)', () => {
  limpia()
  guardaMarca(camara, enlaceDocs, { clave: 'ine', parte: 2, token: TOKEN.toUpperCase() })
  assert.equal(recuperaToken(camara, enlaceDocs), TOKEN)
  assert.equal(mem.has(CLAVE_DOCS), false)
  assert.equal(mem.has(CLAVE_CAMARA), false)
  assert.equal(recuperaToken(camara, enlaceDocs), null)
})

test('recuperaToken: a los 11 minutos ya no se recupera; la marca camara (30 min) sigue para «perdida»', () => {
  limpia()
  guardaMarca(camara, enlaceDocs, { clave: 'ine', parte: 2, token: TOKEN })
  assert.equal(conReloj(() => recuperaToken(camara, enlaceDocs), 11 * 60 * 1000), null)
  assert.equal(mem.has(CLAVE_DOCS), false)
  assert.equal(conReloj(() => camara.leer().v, 11 * 60 * 1000), 'candidatura')
})

test('recuperaToken: a los 9 minutos todavía vale', () => {
  limpia()
  guardaMarca(camara, enlaceDocs, { clave: 'ine', parte: 2, token: TOKEN })
  assert.equal(conReloj(() => recuperaToken(camara, enlaceDocs), 9 * 60 * 1000), TOKEN)
})

test('recuperaToken: sin token (sólo marca camara) → null y la marca se deja', () => {
  limpia()
  camara.guardar({ v: 'candidatura', clave: 'ine', parte: 2 })
  assert.equal(recuperaToken(camara, enlaceDocs), null)
  assert.equal(camara.leer().v, 'candidatura')
})

test('recuperaToken: almacén propio con basura se borra y no se recupera', () => {
  limpia()
  mem.set(CLAVE_DOCS, JSON.stringify({ token: 'no-es-token', t: Date.now() }))
  assert.equal(recuperaToken(camara, enlaceDocs), null)
  assert.equal(mem.has(CLAVE_DOCS), false)
  mem.set(CLAVE_DOCS, '{rota')
  assert.equal(recuperaToken(camara, enlaceDocs), null)
})

test('soltarTodo borra las dos claves', () => {
  limpia()
  guardaMarca(camara, enlaceDocs, { clave: 'curp', parte: 1, token: TOKEN })
  soltarTodo(camara, enlaceDocs)
  assert.equal(mem.size, 0)
})

test('un oyente ajeno que borra `camara` no toca el almacén propio', () => {
  limpia()
  guardaMarca(camara, enlaceDocs, { clave: 'curp', parte: 1, token: TOKEN })
  camara.borrar() // lo que hace app.js al recibir `focus`
  assert.equal(enlaceDocs.leer().token, TOKEN)
})

test('textoMotivo: sólo con «repetir» y sólo los dos motivos conocidos', () => {
  assert.equal(textoMotivo('repetir', 'no_se_lee'), 'No se alcanza a leer. Tómala otra vez con buena luz.')
  assert.equal(textoMotivo('repetir', 'otra_cosa'), 'Esa foto es de otro documento. Sube el que corresponde.')
  for (const m of [undefined, null, '', 'inventado', 'toString', '__proto__', 7]) assert.equal(textoMotivo('repetir', m), null)
  for (const e of ['falta', 'en_revision', 'recibido', undefined]) assert.equal(textoMotivo(e, 'no_se_lee'), null)
  assert.deepEqual(Object.keys(TEXTOS_MOTIVO).sort(), ['no_se_lee', 'otra_cosa'])
})

test('los textos de motivo no dicen «enlace»', () => {
  for (const t of Object.values(TEXTOS_MOTIVO)) assert.doesNotMatch(t, /enlace/i)
})

test('ayudaServidor: sólo un texto no vacío', () => {
  assert.equal(ayudaServidor('  Que se vea completo. '), 'Que se vea completo.')
  for (const x of [null, undefined, '', '   ', 3, {}, []]) assert.equal(ayudaServidor(x), null)
})

test('esErrorDeValidacion: 400 con code VALIDATION_ERROR y ningún otro', () => {
  assert.equal(esErrorDeValidacion({ status: 400, code: 'VALIDATION_ERROR' }), true)
  assert.equal(esErrorDeValidacion({ status: 400, code: 'FILE_UPLOAD_ERROR' }), false)
  assert.equal(esErrorDeValidacion({ status: 400 }), false)
  assert.equal(esErrorDeValidacion({ status: 422, code: 'VALIDATION_ERROR' }), false)
  assert.equal(esErrorDeValidacion(null), false)
})

test('vistaDocs: marca sin token, vigente 30 min, se borra', () => {
  limpia()
  assert.equal(vistaDocs.hay(), false)
  vistaDocs.marcar()
  assert.equal(vistaDocs.hay(), true)
  assert.doesNotMatch([...mem.values()].join(' '), /[a-f0-9]{64}/i)
  assert.equal(conReloj(() => vistaDocs.hay(), 29 * 60 * 1000), true)
  assert.equal(conReloj(() => vistaDocs.hay(), 31 * 60 * 1000), false)
  vistaDocs.marcar()
  vistaDocs.borrar()
  assert.equal(vistaDocs.hay(), false)
})

test('esRecargaDeDocs: recarga o atrás/adelante en «/» sí; navegar a una vacante u otra dirección no', () => {
  assert.equal(esRecargaDeDocs('reload', '/'), true)
  assert.equal(esRecargaDeDocs('back_forward', '/'), true)
  assert.equal(esRecargaDeDocs('navigate', '/'), false)
  assert.equal(esRecargaDeDocs('navigate', '/vacante/soldador-6f1c2a'), false)
  assert.equal(esRecargaDeDocs('reload', '/vacante/soldador-6f1c2a'), false)
  assert.equal(esRecargaDeDocs(undefined, '/'), false)
})

// ======================= Tramo 3 del pulido =======================
// Cuántos faltan (P14), rechazo con qué hacer (P15) y cuándo la vista va al cierre (P13).
import {
  estadoDoc, cuentaFaltan, textoFaltan, todosEnviados, textoRechazo, TEXTO_REPETIR, decideCierre, anuncioSubida,
} from '../src/empleos/candidatura-logica.js'

const doc = (clave, estados, extra = {}) => ({ clave, etiqueta: clave, partes_requeridas: estados.length, partes: estados.map((estado, i) => ({ parte: i + 1, estado })), ...extra })

test('cuentaFaltan: cero, uno y varios', () => {
  assert.deepEqual(cuentaFaltan([doc('a', ['recibido']), doc('b', ['en_revision'])]), { n: 0, m: 2 })
  assert.deepEqual(cuentaFaltan([doc('a', ['falta']), doc('b', ['en_revision'])]), { n: 1, m: 2 })
  assert.deepEqual(cuentaFaltan([doc('a', ['falta']), doc('b', ['repetir']), doc('c', ['recibido'])]), { n: 2, m: 3 })
  assert.deepEqual(cuentaFaltan([]), { n: 0, m: 0 })
  assert.deepEqual(cuentaFaltan(undefined), { n: 0, m: 0 })
})

test('cuentaFaltan: la INE cuenta como uno; con un lado subido y el otro no, sigue faltando', () => {
  assert.deepEqual(cuentaFaltan([doc('ine', ['en_revision', 'falta'])]), { n: 1, m: 1 })
  assert.deepEqual(cuentaFaltan([doc('ine', ['en_revision', 'en_revision'])]), { n: 0, m: 1 })
  // PDF en la parte 1: el servidor baja `partes_requeridas` a 1 y la parte 2 ya no cuenta.
  assert.deepEqual(cuentaFaltan([{ ...doc('ine', ['en_revision', 'falta']), partes_requeridas: 1 }]), { n: 0, m: 1 })
})

test('cuentaFaltan: el estado del documento que manda el servidor gana; uno desconocido es «en revisión»', () => {
  assert.deepEqual(cuentaFaltan([doc('a', ['falta'], { estado: 'en_revision' })]), { n: 0, m: 1 })
  assert.deepEqual(cuentaFaltan([doc('a', ['en_revision'], { estado: 'repetir' })]), { n: 1, m: 1 })
  assert.equal(estadoDoc(doc('a', ['inventado'])), 'en_revision')
  assert.equal(estadoDoc(doc('a', ['falta'], { estado: 'otro_estado' })), 'en_revision')
  assert.deepEqual(cuentaFaltan([doc('a', ['inventado'])]), { n: 0, m: 1 })
})

test('textoFaltan: singular con uno, plural con varios', () => {
  assert.equal(textoFaltan({ n: 1, m: 5 }), 'Te falta 1 de 5 documentos')
  assert.equal(textoFaltan({ n: 3, m: 5 }), 'Te faltan 3 de 5 documentos')
  assert.equal(textoFaltan({ n: 2, m: 6 }), 'Te faltan 2 de 6 documentos')
})

test('textoFaltan: con una lista de un solo documento, «documento» en singular', () => {
  assert.equal(textoFaltan({ n: 1, m: 1 }), 'Te falta 1 de 1 documento')
  assert.equal(textoFaltan({ n: 1, m: 5 }), 'Te falta 1 de 5 documentos')
  assert.equal(textoFaltan({ n: 2, m: 2 }), 'Te faltan 2 de 2 documentos')
  // El anuncio al lector usa el mismo texto.
  assert.equal(anuncioSubida('INE', { n: 1, m: 1 }), 'INE: en revisión. Te falta 1 de 1 documento.')
  assert.equal(anuncioSubida('INE', { n: 1, m: 5 }), 'INE: en revisión. Te falta 1 de 5 documentos.')
})

test('todosEnviados: sólo sin nada en «falta» ni «repetir»', () => {
  assert.equal(todosEnviados([doc('a', ['recibido']), doc('b', ['en_revision'])]), true)
  assert.equal(todosEnviados([doc('a', ['recibido']), doc('b', ['repetir'])]), false)
})

test('textoRechazo: cada motivo con su texto; sin motivo o desconocido, el respaldo que dice qué hacer', () => {
  assert.equal(textoRechazo('no_se_lee'), TEXTOS_MOTIVO.no_se_lee)
  assert.equal(textoRechazo('otra_cosa'), TEXTOS_MOTIVO.otra_cosa)
  for (const m of [undefined, null, '', 'inventado_por_el_servidor', 'toString', '__proto__', 7]) assert.equal(textoRechazo(m), TEXTO_REPETIR)
  assert.equal(TEXTO_REPETIR, 'Súbela otra vez: que se vea completa y se lea bien.')
  assert.doesNotMatch(TEXTO_REPETIR, /Vuelve a tomarla/)
})

test('anuncioSubida: una sola frase con el documento y cuánto falta', () => {
  assert.equal(anuncioSubida('CURP', { n: 2, m: 5 }), 'CURP: en revisión. Te faltan 2 de 5 documentos.')
  assert.equal(anuncioSubida('INE', { n: 1, m: 5 }), 'INE: en revisión. Te falta 1 de 5 documentos.')
})

test('anuncioSubida: con cero por hacer no se dice «Te faltan 0 de M»', () => {
  assert.equal(anuncioSubida('CURP', { n: 0, m: 5 }), 'CURP: en revisión.')
  assert.equal(anuncioSubida('CURP', undefined), 'CURP: en revisión.')
  assert.doesNotMatch(anuncioSubida('CURP', { n: 0, m: 5 }), /0 de/)
})

test('decideCierre: la última subida de esta visita lleva al cierre una sola vez', () => {
  // Arranque ya terminado: no se mueve, queda marcado.
  assert.deepEqual(decideCierre({ todos: true, mostrado: false, huboSubida: false, enVuelo: 0 }), { mover: false, mostrado: true })
  // Falta algo: nada que hacer y se desmarca.
  assert.deepEqual(decideCierre({ todos: false, mostrado: true, huboSubida: true, enVuelo: 0 }), { mover: false, mostrado: false })
  // La última subida terminó: se mueve.
  assert.deepEqual(decideCierre({ todos: true, mostrado: false, huboSubida: true, enVuelo: 0 }), { mover: true, mostrado: true })
  // Repintados posteriores (409, re-GET, «Subir otra» de algo en revisión): ya no se mueve.
  assert.deepEqual(decideCierre({ todos: true, mostrado: true, huboSubida: true, enVuelo: 0 }), { mover: false, mostrado: true })
  // Con otras subidas en vuelo sólo actúa el repintado final.
  assert.deepEqual(decideCierre({ todos: true, mostrado: false, huboSubida: true, enVuelo: 1 }), { mover: false, mostrado: false })
})

test('decideCierre: si un re-GET trae un «repetir», la siguiente vez que todo quede enviado se vuelve a llevar', () => {
  let s = decideCierre({ todos: true, mostrado: false, huboSubida: true, enVuelo: 0 })
  s = decideCierre({ todos: false, mostrado: s.mostrado, huboSubida: true, enVuelo: 0 })
  assert.equal(s.mostrado, false)
  assert.deepEqual(decideCierre({ todos: true, mostrado: s.mostrado, huboSubida: true, enVuelo: 0 }), { mover: true, mostrado: true })
})

// ======================= Cableado del cierre y de la recarga (revisión del tramo 3) =======================
// `candidatura.js` usa `creaCierre`, `llevaAlCierre` y `esPerdida` tal cual; aquí se fijan sin DOM.
import { creaCierre, llevaAlCierre, esPerdida } from '../src/empleos/candidatura-logica.js'

const pendientes = () => [doc('acta', ['recibido']), doc('curp', ['falta'])]
const terminados = () => [doc('acta', ['recibido']), doc('curp', ['en_revision'])]
// Nota y región de mentira que registran lo que les pasa.
const notaFalsa = () => {
  const n = { textContent: ' Listo. Recursos Humanos va a revisar tus documentos. ', llamadas: [] }
  n.scrollIntoView = (o) => n.llamadas.push(['scroll', o])
  n.focus = (o) => n.llamadas.push(['focus', o])
  return n
}

test('cierre: la subida que termina la lista lleva la vista al cierre una sola vez', () => {
  const c = creaCierre()
  c.arranca(pendientes())
  assert.equal(c.revisa({ documentos: pendientes(), enVuelo: 1 }), false) // repintado al empezar a subir
  c.subidaHecha()
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 0 }), true)
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 0 }), false) // repintados posteriores
  c.subidaHecha() // «Volver a subir» de algo en revisión
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 0 }), false)
})

test('cierre: una subida que falla no lleva al cierre', () => {
  const c = creaCierre()
  c.arranca(pendientes())
  // Error de subida: no hay subidaHecha y la lista sigue con pendientes.
  assert.equal(c.revisa({ documentos: pendientes(), enVuelo: 0 }), false)
  // Aunque un re-GET trajera la lista terminada (otra pestaña), sin subida de esta visita no se mueve.
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 0 }), false)
})

test('cierre: un 409 que completa la lista sí lleva al cierre', () => {
  const c = creaCierre()
  c.arranca(pendientes())
  c.subidaHecha() // el 409 cuenta como subida de esta visita
  assert.equal(c.revisa({ documentos: [doc('acta', ['recibido']), doc('curp', ['recibido'])], enVuelo: 0 }), true)
})

test('cierre: la página que arranca terminada no se mueve, ni tras «Volver a subir»', () => {
  const c = creaCierre()
  c.arranca(terminados())
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 0 }), false)
  c.subidaHecha()
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 0 }), false)
})

test('cierre: cargar otra vez la lista olvida las subidas anteriores', () => {
  const c = creaCierre()
  c.arranca(pendientes())
  c.subidaHecha()
  c.arranca(pendientes()) // nueva carga (p. ej. «Intentar de nuevo»): ninguna subida de esta carga
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 0 }), false)
})

test('cierre: con subidas simultáneas sólo actúa el repintado final', () => {
  const c = creaCierre()
  c.arranca(pendientes())
  c.subidaHecha()
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 1 }), false)
  assert.equal(c.revisa({ documentos: terminados(), enVuelo: 0 }), true)
})

test('llevaAlCierre: desplaza, enfoca y vacía #anuncio (un solo anuncio, por el foco)', () => {
  const nota = notaFalsa()
  const anuncio = { textContent: 'Comprobante de domicilio: en revisión. Te falta 1 de 5.' }
  const dichos = []
  assert.equal(llevaAlCierre({ nota, anuncio, tomarFoco: true, reducir: false, avisa: (t) => dichos.push(t) }), true)
  assert.deepEqual(nota.llamadas, [['scroll', { block: 'start', behavior: 'smooth' }], ['focus', { preventScroll: true }]])
  assert.equal(anuncio.textContent, '')
  assert.deepEqual(dichos, [])
})

test('llevaAlCierre: con menos movimiento el desplazamiento es inmediato; sin foco se anuncia por #anuncio', () => {
  const nota = notaFalsa()
  const dichos = []
  llevaAlCierre({ nota, anuncio: { textContent: '' }, tomarFoco: false, reducir: true, avisa: (t) => dichos.push(t) })
  assert.deepEqual(nota.llamadas, [['scroll', { block: 'start', behavior: 'auto' }]])
  assert.deepEqual(dichos, ['Listo. Recursos Humanos va a revisar tus documentos.'])
  assert.equal(llevaAlCierre({ nota: null, tomarFoco: true, avisa: () => dichos.push('x') }), false)
})

test('esPerdida: la marca de recarga sólo cuenta al recargar (o atrás/adelante) en «/» y se borra si no', () => {
  limpia()
  assert.equal(esPerdida(camara, vistaDocs, 'reload', '/'), false) // sin marca
  vistaDocs.marcar()
  assert.equal(esPerdida(camara, vistaDocs, 'reload', '/'), true)
  assert.equal(esPerdida(camara, vistaDocs, 'back_forward', '/'), true)
  assert.equal(vistaDocs.hay(), true) // la borra la pantalla «perdida», no esta función
  assert.equal(esPerdida(camara, vistaDocs, 'navigate', '/vacante/soldador-6f1c2a'), false)
  assert.equal(vistaDocs.hay(), false) // otra navegación: la marca ya no aplica
  vistaDocs.marcar()
  assert.equal(esPerdida(camara, vistaDocs, 'reload', '/vacante/soldador-6f1c2a'), false)
  assert.equal(vistaDocs.hay(), false)
})

test('esPerdida: la marca de la cámara gana sin importar la navegación; la marca de recarga vence', () => {
  limpia()
  guardaMarca(camara, enlaceDocs, { clave: 'curp', parte: 1, token: TOKEN })
  assert.equal(esPerdida(camara, vistaDocs, 'navigate', '/vacante/x'), true)
  limpia()
  vistaDocs.marcar()
  assert.equal(conReloj(() => esPerdida(camara, vistaDocs, 'reload', '/'), 31 * 60 * 1000), false)
})

import { ordenaDocs } from '../src/empleos/candidatura-logica.js'

test('ordenaDocs: al cargar, repetir → falta → en revisión → recibido; luego el orden de la carga no cambia', () => {
  const carga = [doc('acta', ['recibido']), doc('curp', ['en_revision']), doc('comp', ['falta']), doc('ine', ['repetir', 'en_revision'])]
  const orden = ordenaDocs(carga).map((d) => d.clave)
  assert.deepEqual(orden, ['ine', 'comp', 'curp', 'acta'])
  // Tras subir la INE y el comprobante: siguen en su lugar.
  const despues = [doc('acta', ['recibido']), doc('curp', ['en_revision']), doc('comp', ['en_revision']), doc('ine', ['en_revision', 'en_revision'])]
  assert.deepEqual(ordenaDocs(despues, orden).map((d) => d.clave), ['ine', 'comp', 'curp', 'acta'])
  // Un documento que no estaba al cargar va al final, por su estado.
  assert.deepEqual(ordenaDocs([...despues, doc('nss', ['falta'])], orden).map((d) => d.clave), ['ine', 'comp', 'curp', 'acta', 'nss'])
  assert.deepEqual(ordenaDocs(undefined), [])
})

import { focoCercano } from '../src/empleos/candidatura-logica.js'

test('focoCercano: el siguiente botón de la lista; si no hay, el anterior; si no queda ninguno, null', () => {
  const todas = ['comp:1', 'ine:1', 'ine:2', 'curp:1', 'acta:1']
  assert.equal(focoCercano('ine:2', todas, ['comp:1', 'curp:1']), 'curp:1')
  assert.equal(focoCercano('curp:1', todas, ['comp:1', 'ine:1']), 'ine:1')
  assert.equal(focoCercano('curp:1', todas, []), null)
  assert.equal(focoCercano('nss:1', todas, ['comp:1']), null)
})

// ======================= Tres grupos (decisión D-d, opción a) =======================
const { agrupaDocs, titularDocs } = await import('../src/empleos/candidatura-logica.js')
const d = (clave, estado) => ({ clave, etiqueta: clave, partes_requeridas: 1, estado, partes: [{ parte: 1, estado }] })

test('grupos: «Vuelve a subir», «Te faltan» y «Ya los tenemos», en ese orden y sin grupos vacíos', () => {
  const docs = [d('acta', 'recibido'), d('curp', 'en_revision'), d('dom', 'falta'), d('ine', 'repetir')]
  const g = agrupaDocs(docs)
  assert.deepEqual(g.map((x) => x.titulo), ['Vuelve a subir', 'Te faltan', 'Ya los tenemos'])
  assert.deepEqual(g.map((x) => x.docs.map((y) => y.clave)), [['ine'], ['dom'], ['acta', 'curp']])
  assert.deepEqual(agrupaDocs([d('acta', 'recibido')]).map((x) => x.id), ['tenemos'])
  assert.deepEqual(agrupaDocs([]), [])
})

test('grupos: con el grupo de la carga, un documento que se sube no cambia de grupo durante la visita', () => {
  const carga = [d('dom', 'falta'), d('acta', 'recibido')]
  const fijos = new Map(agrupaDocs(carga).flatMap((x) => x.docs.map((y) => [y.clave, x.id])))
  const ahoraDocs = [d('dom', 'en_revision'), d('acta', 'recibido'), d('nuevo', 'falta')]
  const g = agrupaDocs(ahoraDocs, fijos)
  assert.deepEqual(g.map((x) => [x.id, x.docs.map((y) => y.clave)]), [['falta', ['dom', 'nuevo']], ['tenemos', ['acta']]])
})

test('grupos: un estado desconocido cuenta como en revisión («Ya los tenemos»)', () => {
  assert.deepEqual(agrupaDocs([d('x', 'raro')]).map((x) => x.id), ['tenemos'])
})

test('titular: el nombre y cuánto falta en una sola frase; terminado, «estos son tus documentos»', () => {
  assert.equal(titularDocs('María', { n: 3, m: 5 }), 'María, te faltan 3 de 5 documentos')
  assert.equal(titularDocs('María', { n: 1, m: 1 }), 'María, te falta 1 de 1 documento')
  assert.equal(titularDocs('', { n: 2, m: 5 }), 'Te faltan 2 de 5 documentos')
  assert.equal(titularDocs('María', { n: 0, m: 5 }), 'María, estos son tus documentos')
  assert.equal(titularDocs(null, { n: 0, m: 5 }), 'Estos son tus documentos')
})

test('grupos: si RH rechaza o pide de nuevo un documento con la página abierta, sube a su grupo (nunca baja)', () => {
  const fijos = new Map([['acta', 'tenemos'], ['dom', 'falta']])
  const g = agrupaDocs([d('acta', 'repetir'), d('dom', 'repetir')], fijos)
  assert.deepEqual(g.map((x) => [x.id, x.docs.map((y) => y.clave)]), [['repetir', ['acta', 'dom']]])
  assert.deepEqual(agrupaDocs([d('acta', 'falta')], fijos).map((x) => x.id), ['falta'])
})

test('grupos: con nada por hacer, todo queda en «Ya los tenemos» aunque se haya fijado otro grupo al cargar', () => {
  const fijos = new Map([['dom', 'falta'], ['ine', 'repetir']])
  const g = agrupaDocs([d('dom', 'en_revision'), d('ine', 'recibido')], fijos)
  assert.deepEqual(g.map((x) => [x.id, x.docs.map((y) => y.clave)]), [['tenemos', ['dom', 'ine']]])
})
