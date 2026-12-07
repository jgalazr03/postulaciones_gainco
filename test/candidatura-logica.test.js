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
