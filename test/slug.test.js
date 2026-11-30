// Pruebas de la función de slug compartida (servidor y cliente). `npm test` (node:test, sin dependencias).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { textoSlug, slugVacante, slugsDe, resuelveSlug, slugDeRuta } from '../src/empleos/slug.js'

const v = (id, titulo, planta, ciudad, puesto) => ({ id, titulo, planta, ciudad, puesto: puesto || titulo })

test('tildes, ñ, mayúsculas, espacios y símbolos', () => {
  assert.equal(textoSlug('Electromecánico'), 'electromecanico')
  assert.equal(textoSlug('Señalero de Grúa'), 'senalero-de-grua')
  assert.equal(textoSlug('  Soldador   MIG/TIG (2do turno) '), 'soldador-mig-tig-2do-turno')
  assert.equal(textoSlug('Técnico «CNC» — 100%'), 'tecnico-cnc-100')
  assert.equal(textoSlug('Ü ü Ç'), 'u-u-c')
  assert.equal(textoSlug('"><script>alert(1)</script>'), 'script-alert-1-script')
  assert.equal(textoSlug(null), '')
  assert.equal(textoSlug('¡¿!?'), '')
})

test('ejemplo del diseño', () => {
  assert.equal(slugVacante(v('a06e87d2-1111-4000-8000-000000000001', 'Pailero', 'Tupy', 'Saltillo')), 'pailero-tupy-saltillo-a06e87')
})

test('planta nula o vacía se omite; título cae a puesto', () => {
  assert.equal(slugVacante(v('6f1c2a10-0000-4000-8000-000000000002', 'Ayudante General', null, 'Saltillo')), 'ayudante-general-saltillo-6f1c2a')
  assert.equal(slugVacante({ id: 'abcdef01-0000', titulo: '', puesto: 'Soldador', planta: '', ciudad: 'Monclova' }), 'soldador-monclova-abcdef')
  assert.equal(slugVacante({ id: 'abcdef01-0000', titulo: '', puesto: '', planta: null, ciudad: null }), 'abcdef')
})

test('texto muy largo se recorta por palabra', () => {
  const s = slugVacante(v('abcdef01-0000', 'Operador '.repeat(30), 'NEMAK', 'Monterrey'))
  assert.ok(s.length <= 80 + 7, s)
  assert.ok(s.endsWith('-abcdef'))
  assert.ok(!s.includes('--'))
})

test('colisión del sufijo de 6: las dos usan 8', () => {
  const a = v('a06e87d2-0000-4000-8000-000000000001', 'Pailero', 'Tupy', 'Saltillo')
  const b = v('a06e87ff-0000-4000-8000-000000000002', 'Soldador', 'NEMAK', 'Monterrey')
  const c = v('11111111-0000-4000-8000-000000000003', 'Mecánico', null, 'Monclova')
  const m = slugsDe([a, b, c])
  assert.equal(m.get(a.id), 'pailero-tupy-saltillo-a06e87d2')
  assert.equal(m.get(b.id), 'soldador-nemak-monterrey-a06e87ff')
  assert.equal(m.get(c.id), 'mecanico-monclova-111111')
  // Enlace viejo de 6 hex con colisión: decide el texto canónico… si es de 8 no basta el de 6.
  assert.equal(resuelveSlug([a, b, c], 'pailero-tupy-saltillo-a06e87'), null)
  assert.equal(resuelveSlug([a, b, c], 'pailero-tupy-saltillo-a06e87d2').vacante, a)
  assert.equal(resuelveSlug([a, b, c], 'x-a06e87ff').canonico, 'soldador-nemak-monterrey-a06e87ff')
})

test('resuelve por sufijo; el texto no decide', () => {
  const a = v('a06e87d2-0000-4000-8000-000000000001', 'Pailero', 'Tupy', 'Saltillo')
  const r = resuelveSlug([a], 'soldador-viejo-a06e87')
  assert.equal(r.vacante, a)
  assert.equal(r.canonico, 'pailero-tupy-saltillo-a06e87')
  assert.equal(resuelveSlug([a], 'a06e87').canonico, 'pailero-tupy-saltillo-a06e87')
  assert.equal(resuelveSlug([a], 'PAILERO-TUPY-SALTILLO-A06E87').canonico, 'pailero-tupy-saltillo-a06e87')
  assert.equal(resuelveSlug([a], 'pailero-tupy-saltillo-ffffff'), null)
  assert.equal(resuelveSlug([a], 'pailero-tupy-saltillo-a06e8'), null) // menos de 6
  assert.equal(resuelveSlug([a], 'pailero'), null)
  assert.equal(resuelveSlug([], 'pailero-a06e87'), null)
  assert.equal(resuelveSlug(null, 'pailero-a06e87'), null)
})

test('ruta → slug', () => {
  assert.equal(slugDeRuta('/vacante/pailero-tupy-saltillo-a06e87'), 'pailero-tupy-saltillo-a06e87')
  assert.equal(slugDeRuta('/vacante/pailero-tupy-saltillo-a06e87/'), 'pailero-tupy-saltillo-a06e87')
  assert.equal(slugDeRuta('/vacante/'), null)
  assert.equal(slugDeRuta('/vacante/a/b'), null)
  assert.equal(slugDeRuta('/'), null)
})

test('sufijos que empatan también en 8: crece hasta que no', () => {
  const a = v('6f1c2a10-0000-4000-8000-000000000001', 'Soldador', 'NEMAK', 'Monterrey')
  const b = v('6f1c2a10-0000-4000-8000-000000000002', 'Ayudante', null, 'Saltillo')
  const m = slugsDe([a, b])
  assert.equal(m.get(a.id), 'soldador-nemak-monterrey-' + a.id.replace(/-/g, ''))
  assert.equal(resuelveSlug([a, b], m.get(b.id)).vacante, b)
})
