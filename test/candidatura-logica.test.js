// Lógica pura de «Tus documentos» (contrato v0.3): token en la marca de cámara, texto por
// `motivo`, `ayuda` del servidor y 400 VALIDATION_ERROR. Sin DOM.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  tokenValido, textoMotivo, ayudaServidor, esErrorDeValidacion, guardaMarca, tokenDeMarca, recuperaToken, TEXTOS_MOTIVO,
} from '../src/empleos/candidatura-logica.js'

const TOKEN = 'ab12'.repeat(16)

// Doble de `camara` (almacen.js): misma forma, en memoria; `t` como en el real.
function camaraFalsa() {
  let v = null
  return {
    leer: () => v,
    guardar: (c) => { v = { ...c, t: Date.now() } },
    borrar: () => { v = null },
  }
}

test('tokenValido: 64 hexadecimales y nada más', () => {
  assert.equal(tokenValido(TOKEN), true)
  assert.equal(tokenValido(TOKEN.toUpperCase()), true)
  for (const x of [null, undefined, 5, '', 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), ` ${TOKEN}`, {}]) assert.equal(tokenValido(x), false)
})

test('la marca guarda el token válido y lo devuelve', () => {
  const c = camaraFalsa()
  guardaMarca(c, { clave: 'curp', parte: 1, token: TOKEN })
  assert.equal(c.leer().token, TOKEN)
  assert.equal(tokenDeMarca(c.leer()), TOKEN)
})

test('una marca sin token válido no lo guarda ni lo recupera', () => {
  const c = camaraFalsa()
  guardaMarca(c, { clave: 'curp', parte: 1, token: 'zz' })
  assert.equal('token' in c.leer(), false)
  assert.equal(tokenDeMarca(c.leer()), null)
  assert.equal(tokenDeMarca(null), null)
  assert.equal(tokenDeMarca({ v: 'otra', token: TOKEN }), null)
})

test('recuperaToken: devuelve el token y borra la marca de una vez', () => {
  const c = camaraFalsa()
  guardaMarca(c, { clave: 'ine', parte: 2, token: TOKEN.toUpperCase() })
  assert.equal(recuperaToken(c), TOKEN)
  assert.equal(c.leer(), null)
  assert.equal(recuperaToken(c), null)
})

test('recuperaToken: marca sin token válido se deja (la pantalla «perdida» la usa)', () => {
  const c = camaraFalsa()
  guardaMarca(c, { clave: 'ine', parte: 2 })
  assert.equal(recuperaToken(c), null)
  assert.equal(c.leer().v, 'candidatura')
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
