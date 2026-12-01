// El token de la postulación viaja sólo en la cabecera `X-Token-Postulacion`; ninguna URL del
// sitio lo lleva. El simulado exige la cabecera y rechaza la ruta vieja (no es más generoso
// que el servidor real).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const mem = new Map()
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) }
globalThis.location = { search: '' }
// api.js usa `import.meta.env` (lo resuelve Vite): se copia a un temporal con la variable fija.
const orig = new URL('../src/empleos/', import.meta.url)
const tmp = mkdtempSync(join(tmpdir(), 'empleos-mock-'))
writeFileSync(join(tmp, 'api.js'), readFileSync(new URL('api.js', orig), 'utf8').replaceAll('import.meta.env.VITE_API_BASE', "''").replaceAll('import.meta.env.VITE_EMPLEOS_MOCK', "'1'"))
for (const f of ['mock.js', 'mock-vacantes.js']) copyFileSync(new URL(f, orig), join(tmp, f))
const { crearMock } = await import(pathToFileURL(join(tmp, 'mock.js')).href)

const RUTA = '/api/public/empleos/mi-postulacion'
const alta = {
  nombre: 'Juan Pérez López', telefono: '8112345678', fecha_nacimiento: '1990-05-17',
  puesto_interes_otro: 'Soldador', ciudad_interes: 'Monterrey', primer_empleo: true, experiencia_laboral: [],
  experiencia_anios: 'sin_experiencia', experiencia_detalle: 'Soldar', acepta_aviso: true, aviso_version: 'x',
}

test('ningún archivo del sitio arma una URL con el token de la postulación', () => {
  const dir = new URL('../src/empleos/', import.meta.url)
  const api = readFileSync(new URL('api.js', dir), 'utf8')
  assert.match(api, /X-Token-Postulacion/)
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'mock.js')) {
    const src = readFileSync(new URL(f, dir), 'utf8')
    assert.doesNotMatch(src, /empleos\/postulaciones\/\$\{|empleos\/postulaciones\/['"`]\s*\+/, f)
  }
})

test('el simulado exige la cabecera y rechaza la ruta vieja', async () => {
  const m = crearMock()
  const creado = await m.pedir('POST', '/api/public/empleos/postulaciones', alta)
  const t = creado.token
  assert.match(t, /^[0-9a-f]{64}$/)
  const ok = await m.pedir('GET', RUTA, undefined, { 'X-Token-Postulacion': t })
  assert.ok(ok.documentos)
  for (const cab of [undefined, {}, { 'X-Token-Postulacion': 'zz' }, { 'X-Token-Postulacion': 'a'.repeat(64) }]) {
    await assert.rejects(m.pedir('GET', RUTA, undefined, cab), (e) => e.status === 404)
    await assert.rejects(m.pedir('POST', `${RUTA}/enviar`, undefined, cab), (e) => e.status === 404)
  }
  await assert.rejects(m.pedir('GET', `/api/public/empleos/postulaciones/${t}`), /Ruta con token en la URL/)
  await assert.rejects(m.pedir('POST', `/api/public/empleos/postulaciones/${t}/enviar`, undefined, { 'X-Token-Postulacion': t }), /Ruta con token en la URL/)
  const fd = new FormData()
  await assert.rejects(m.subir(`/api/public/empleos/postulaciones/${t}/documentos`, fd, null), /Ruta con token en la URL/)
  await assert.rejects(m.subir(`${RUTA}/documentos`, fd, null), (e) => e.status === 404)
})
