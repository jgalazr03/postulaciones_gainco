// Datos de campaña (UTM): captura en sessionStorage, saneado, envío y reintentos. Un dato de
// campaña jamás rompe una postulación.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { saneaValor, capturaCampana, leeCampana, altaConReintentos, CLAVE_CAMPANA } from '../src/empleos/campana.js'

const mem = new Map()
const almacen = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) }
globalThis.window = { sessionStorage: almacen }
globalThis.localStorage = almacen
globalThis.location = { search: '' }
const limpia = () => mem.clear()

test('saneaValor: control fuera, trim, 150, vacío o no-cadena = nada', () => {
  assert.equal(saneaValor('  facebook  '), 'facebook')
  assert.equal(saneaValor('a\u0000b\u001Fc\u007Fd\ne\tf'), 'abcdef')
  assert.equal(saneaValor('x'.repeat(300)), 'x'.repeat(150))
  assert.equal(saneaValor('Paid_Social'), 'Paid_Social') // sin pasar a minúsculas
  assert.equal(saneaValor('   '), null)
  assert.equal(saneaValor('\u0000\u0001'), null)
  assert.equal(saneaValor(''), null)
  for (const raro of [null, undefined, 5, {}, [], true]) assert.equal(saneaValor(raro), null)
})

test('saneaValor: invisibles, bidi, sustitutos sueltos y emojis', () => {
  assert.equal(saneaValor('\u200B\u200B \u2060\uFEFF'), null)
  assert.equal(saneaValor('\u202Efacebook'), 'facebook')
  assert.equal(saneaValor('a\u2028b\u2029c\u0085d'), 'abcd')
  assert.equal(saneaValor('a\uD800b'), 'ab')
  assert.equal(saneaValor('a\uDC00b'), 'ab')
  assert.equal(saneaValor('\uD83D'), null)
  assert.equal(saneaValor('\u{1F600}'), '\u{1F600}')
  assert.equal(saneaValor('x\u{1F600}y'), 'x\u{1F600}y')
  const r = saneaValor('\u{1F600}'.repeat(151))
  assert.equal(r, '\u{1F600}'.repeat(150))
  assert.equal(Array.from(r).length, 150)
})

test('captura: guarda las presentes, saneadas, bajo una sola clave', () => {
  limpia()
  capturaCampana('?utm_source=facebook&utm_medium=paid_social&utm_campaign=prueba&utm_content=img-a&otra=1&fbclid=zz')
  assert.deepEqual(JSON.parse(mem.get(CLAVE_CAMPANA)), { utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'prueba', utm_content: 'img-a' })
  assert.deepEqual([...mem.keys()], [CLAVE_CAMPANA])
  limpia()
  capturaCampana('?utm_source=%20wa%20&utm_medium=&utm_campaign=%00%01&utm_term=no&utm_content=' + 'y'.repeat(400))
  assert.deepEqual(leeCampana(), { utm_source: 'wa', utm_content: 'y'.repeat(150) })
})

test('captura: reemplaza lo anterior; sin utm en la URL no toca lo guardado', () => {
  limpia()
  capturaCampana('?utm_source=facebook&utm_medium=paid_social')
  capturaCampana('?utm_campaign=nueva')
  assert.deepEqual(leeCampana(), { utm_campaign: 'nueva' }) // reemplazo, no mezcla
  capturaCampana('')
  capturaCampana('?mock=viejo&x=1')
  capturaCampana('?utm_source=&utm_medium=%20')
  assert.deepEqual(leeCampana(), { utm_campaign: 'nueva' })
})

test('captura y lectura nunca lanzan: sin sessionStorage, JSON dañado o dirección rara', () => {
  limpia()
  mem.set(CLAVE_CAMPANA, '{no es json')
  assert.deepEqual(leeCampana(), {})
  for (const dañado of ['null', '[]', '5', '"x"', '{"utm_source":5,"utm_medium":"  ok ","otra":"z"}']) {
    mem.set(CLAVE_CAMPANA, dañado)
    assert.doesNotThrow(() => leeCampana())
  }
  assert.deepEqual(leeCampana(), { utm_medium: 'ok' })
  const guardado = globalThis.window
  globalThis.window = { get sessionStorage() { throw new Error('SecurityError') } }
  assert.deepEqual(leeCampana(), {})
  assert.doesNotThrow(() => capturaCampana('?utm_source=a'))
  globalThis.window = { sessionStorage: { getItem() { throw new Error('x') }, setItem() { throw new Error('QuotaExceeded') } } }
  assert.doesNotThrow(() => capturaCampana('?utm_source=a'))
  assert.deepEqual(leeCampana(), {})
  globalThis.window = guardado
  assert.doesNotThrow(() => capturaCampana('%E0%A4%A'))
})

const err400 = (field = null) => Object.assign(new Error('400'), { status: 400, field })
const CUERPO = { nombre: 'Juan' }
const CAMP = { utm_source: 'facebook', utm_medium: 'paid_social' }

test('envío: con token y campaña, la primera petición lleva ambos; sólo las claves que existen', async () => {
  const vistos = []
  const r = await altaConReintentos(async (c) => (vistos.push(c), 'ok'), CUERPO, 'T', CAMP)
  assert.equal(r, 'ok')
  assert.deepEqual(vistos, [{ nombre: 'Juan', utm_source: 'facebook', utm_medium: 'paid_social', token: 'T' }])
  assert.ok(!('utm_campaign' in vistos[0]) && !('utm_content' in vistos[0]))
})

test('envío: sin campaña, el cuerpo es el de siempre (ni null ni vacías)', async () => {
  const vistos = []
  await altaConReintentos(async (c) => (vistos.push(c), 'ok'), CUERPO, null, {})
  await altaConReintentos(async (c) => (vistos.push(c), 'ok'), CUERPO, 'T', {})
  assert.deepEqual(vistos, [{ nombre: 'Juan' }, { nombre: 'Juan', token: 'T' }])
})

test('reintentos: servidor sin campaña → 2.ª con token y sin utm', async () => {
  const vistos = []
  const crear = async (c) => { vistos.push(c); if (c.utm_source) throw err400(); return 'ok' }
  assert.equal(await altaConReintentos(crear, CUERPO, 'T', CAMP), 'ok')
  assert.deepEqual(vistos.map((c) => [!!c.token, !!c.utm_source]), [[true, true], [true, false]])
})

test('reintentos: servidor sin token ni campaña → 3 peticiones, la última pelona', async () => {
  const vistos = []
  const crear = async (c) => { vistos.push(c); if (c.token || c.utm_source) throw err400(); return 'ok' }
  assert.equal(await altaConReintentos(crear, CUERPO, 'T', CAMP), 'ok')
  assert.deepEqual(vistos.map((c) => [!!c.token, !!c.utm_source]), [[true, true], [true, false], [false, false]])
  assert.deepEqual(vistos[2], CUERPO)
})

test('reintentos: sin token, con campaña → 2 peticiones; 400 con campo `utm_*` o `token` también reintenta', async () => {
  let n = 0
  assert.equal(await altaConReintentos(async (c) => { n++; if (c.utm_source) throw err400('utm_source'); return 'ok' }, CUERPO, null, CAMP), 'ok')
  assert.equal(n, 2)
  n = 0
  assert.equal(await altaConReintentos(async (c) => { n++; if (c.token) throw err400('token'); return 'ok' }, CUERPO, 'T', {}), 'ok')
  assert.equal(n, 2)
})

test('reintentos: otros errores no reintentan; sin bucles aunque todo falle', async () => {
  for (const e of [Object.assign(new Error('x'), { status: 400, field: 'telefono' }), Object.assign(new Error('x'), { status: 409 }), Object.assign(new Error('x'), { status: 429 }), Object.assign(new Error('x'), { status: 0 }), Object.assign(new Error('x'), { status: 503 })]) {
    let n = 0
    await assert.rejects(altaConReintentos(async () => { n++; throw e }, CUERPO, 'T', CAMP), (x) => x === e && x.conToken === true)
    assert.equal(n, 1)
  }
  let n = 0
  const siempre = err400()
  await assert.rejects(altaConReintentos(async () => { n++; throw siempre }, CUERPO, 'T', CAMP), (x) => x === siempre && !x.conToken)
  assert.equal(n, 3) // tope: token+campaña, token, nada
  n = 0
  await assert.rejects(altaConReintentos(async () => { n++; throw err400() }, CUERPO, null, CAMP))
  assert.equal(n, 2)
  n = 0
  await assert.rejects(altaConReintentos(async () => { n++; throw err400() }, CUERPO, null, {}))
  assert.equal(n, 1)
})

// --- Contra el simulado real (mock.js), que rechaza claves desconocidas como el servidor ---
const orig = new URL('../src/empleos/', import.meta.url)
const tmp = mkdtempSync(join(tmpdir(), 'empleos-campana-'))
writeFileSync(join(tmp, 'api.js'), readFileSync(new URL('api.js', orig), 'utf8').replaceAll('import.meta.env.VITE_API_BASE', "''").replaceAll('import.meta.env.VITE_EMPLEOS_MOCK', "'1'"))
for (const f of ['mock.js', 'mock-vacantes.js']) copyFileSync(new URL(f, orig), join(tmp, f))
const { crearMock } = await import(pathToFileURL(join(tmp, 'mock.js')).href)
const ALTA = {
  nombre: 'Juan Pérez López', telefono: '8112345678', fecha_nacimiento: '1990-05-17',
  puesto_interes_otro: 'Soldador', ciudad_interes: 'Monterrey', primer_empleo: true, experiencia_laboral: [],
  experiencia_anios: 'sin_experiencia', experiencia_detalle: 'Soldar', acepta_aviso: true, aviso_version: 'x',
}
const URL_ALTA = '/api/public/empleos/postulaciones'

test('simulado: acepta las cuatro utm_* y deja ver lo recibido', async () => {
  limpia()
  globalThis.__empleosMockAltas = []
  const m = crearMock()
  const camp = { utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'prueba', utm_content: 'img-a' }
  await m.pedir('POST', URL_ALTA, { ...ALTA, ...camp })
  assert.deepEqual(globalThis.__empleosMockAltas.at(-1), { ...ALTA, ...camp })
})

test('simulado «sincampana» y «viejo»: rechazan utm_*; el reintento sin campaña pasa', async () => {
  for (const esc of ['sincampana', 'viejo']) {
    limpia()
    globalThis.location = { search: `?mock=${esc}` }
    const m = crearMock()
    const crear = (c) => m.pedir('POST', URL_ALTA, c)
    await assert.rejects(crear({ ...ALTA, utm_source: 'a' }), (e) => e.status === 400 && !e.field)
    const r = await altaConReintentos(crear, ALTA, null, { utm_source: 'a' })
    assert.match(r.token, /^[0-9a-f]{64}$/)
  }
  globalThis.location = { search: '' }
})

test('la campaña no entra a cuerpoAlta (huella de «¿cambió algo?») ni a «Compartir»', () => {
  const app = readFileSync(new URL('app.js', orig), 'utf8')
  const cuerpo = app.slice(app.indexOf('function cuerpoAlta()'), app.indexOf('// ======================= Acciones con servidor'))
  assert.doesNotMatch(cuerpo, /campana|utm_/i)
  const compartir = app.slice(app.indexOf('function datosCompartir'), app.indexOf('function datosCompartir') + 600)
  assert.doesNotMatch(compartir, /search|utm_/)
  for (const f of readdirSync(orig).filter((x) => x.endsWith('.js') && x !== 'campana.js' && x !== 'mock.js')) {
    if (f === 'app.js') continue
    assert.doesNotMatch(readFileSync(new URL(f, orig), 'utf8'), /gainco_empleos_campana/, f)
  }
})
