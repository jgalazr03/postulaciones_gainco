// Cableado de la vista «Tus documentos» (`candidatura.js`) con el simulado y un DOM de mentira
// (`dom-falso.js`): lo que la lógica pura no alcanza a fijar. Cada prueba arranca una copia nueva
// de la vista. Tarda unos segundos: el simulado espera como el servidor (450 ms la lista, ~1.3 s
// una subida).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { creaPagina } from './dom-falso.js'

// `import.meta.env` lo resuelve Vite: se copia `src/empleos` a un temporal con las variables fijas
// (simulado encendido, sin WhatsApp de contacto).
const orig = new URL('../src/empleos/', import.meta.url)
const tmp = mkdtempSync(join(tmpdir(), 'empleos-vista-'))
for (const f of readdirSync(orig).filter((x) => x.endsWith('.js'))) {
  const src = readFileSync(new URL(f, orig), 'utf8')
    .replaceAll('import.meta.env.VITE_API_BASE', "''")
    .replaceAll('import.meta.env.VITE_EMPLEOS_MOCK', "'1'")
    .replaceAll('import.meta.env.VITE_CONTACT_WHATSAPP', "''")
  writeFileSync(join(tmp, f), src)
}
let copias = 0
const vista = () => import(`${pathToFileURL(join(tmp, 'candidatura.js')).href}?copia=${++copias}`)

const TOKEN = (c) => c.repeat(64)
const pausa = (ms) => new Promise((r) => setTimeout(r, ms))
async function hasta(cond, que, ms = 6000) {
  const fin = Date.now() + ms
  while (!cond()) {
    if (Date.now() > fin) throw new Error(`No pasó a tiempo: ${que}`)
    await pausa(25)
  }
}

// Abre `#d=<token>` y espera la lista.
async function abre(letra, search = '') {
  const p = creaPagina({ hash: `#d=${TOKEN(letra)}`, search })
  const { arrancaCandidatura } = await vista()
  arrancaCandidatura()
  await hasta(() => p.app.querySelector('#docs'), 'la lista')
  return p
}

// Orden de las tarjetas por su etiqueta.
const ETIQUETAS = ['INE', 'Comprobante de domicilio', 'Constancia de situación fiscal', 'CURP', 'Acta de nacimiento']
const orden = (p) => p.app.querySelectorAll('#docs .doc').map((d) => ETIQUETAS.find((e) => d.textContent.trim().startsWith(e)))

// Toca el botón de esa parte (el toque le da el foco), elige un PDF y espera a que termine la
// subida (sin barra) y a que `avisa` escriba (50 ms).
async function sube(p, k) {
  const boton = p.app.querySelector(`#docs [data-k="${k}"]`)
  assert.ok(boton, `no hay botón para ${k}`)
  boton.focus()
  p.app.dispara('click', { target: boton })
  p.archivo.files = [new File(['%PDF-1.4\n%prueba\n'], 'doc.pdf', { type: 'application/pdf' })]
  p.archivo.dispara('change')
  await hasta(() => p.app.querySelector('[data-progreso]'), 'la barra de la subida')
  await hasta(() => !p.app.querySelector('[data-progreso]'), 'el fin de la subida')
  await pausa(150)
}

test('vista: al cargar, lo que está en revisión ofrece «Volver a subir» como botón de texto', async () => {
  const p = await abre('a')
  const curp = p.app.querySelector('#docs [data-k="curp:1"]')
  assert.equal(curp.tagName, 'MD-TEXT-BUTTON')
  assert.equal(curp.textContent.trim(), 'Volver a subir')
  assert.equal(curp.getAttribute('aria-label'), 'Volver a subir: CURP')
  // Lo que falta o hay que repetir sigue siendo tonal.
  assert.equal(p.app.querySelector('#docs [data-k="comprobante_domicilio:1"]').tagName, 'MD-FILLED-TONAL-BUTTON')
  assert.equal(p.app.querySelector('#docs [data-k="ine:1"]').textContent.trim(), 'Subir otra')
  assert.equal(p.app.querySelector('#docs [data-k="ine:1"]').tagName, 'MD-FILLED-TONAL-BUTTON')
})

test('vista: subir no reordena la lista; el foco vuelve a la parte y se anuncia cuánto falta', async () => {
  const p = await abre('a')
  const inicial = ['INE', 'Comprobante de domicilio', 'Constancia de situación fiscal', 'CURP', 'Acta de nacimiento']
  assert.deepEqual(orden(p), inicial)
  await sube(p, 'comprobante_domicilio:1')
  // El comprobante pasó a «En revisión»: por estado iría después de la constancia, pero no salta.
  assert.deepEqual(orden(p), inicial)
  const foco = p.document.activeElement
  assert.equal(foco.dataset.k, 'comprobante_domicilio:1')
  assert.equal(foco.tagName, 'MD-TEXT-BUTTON')
  assert.deepEqual(p.dichos, ['Comprobante de domicilio: en revisión. Te faltan 2 de 5 documentos.'])
})

test('vista: un error de subida se anuncia una sola vez y la fila no lleva role="alert"', async () => {
  const p = await abre('a', '?mock=fallasubida')
  await sube(p, 'comprobante_domicilio:1')
  assert.equal(p.app.querySelectorAll('[role="alert"]').length, 0)
  assert.deepEqual(p.dichos, ['Se cortó la conexión. Toca «Reintentar».'])
  assert.equal(p.app.querySelector('#docs [data-k="comprobante_domicilio:1"]').textContent.trim(), 'Reintentar')
})

test('vista: un 409 que deja todo enviado lleva al cierre, con el foco en la nota y sin otro anuncio', async () => {
  const p = await abre('6')
  await sube(p, 'comprobante_domicilio:1')
  await pausa(500) // el 409 vuelve a pedir la lista
  const foco = p.document.activeElement
  assert.equal(foco.tagName, 'P')
  assert.equal(foco.getAttribute('class'), 'nota exito')
  assert.equal(p.anuncio.textContent, '')
  assert.deepEqual(p.dichos, [])
})

test('vista: volver con atrás desde la caché olvida la sesión y pide entrar otra vez desde WhatsApp', async () => {
  const p = await abre('a')
  assert.equal(p.window.sessionStorage.mem.has('gainco_empleos_vista_docs_v1'), true)
  // Un `pageshow` normal (sin caché) no hace nada.
  p.window.dispara('pageshow', { persisted: false })
  assert.equal(p.app.querySelector('h1').textContent, 'María, te faltan 3 de 5 documentos')
  p.window.dispara('pageshow', { persisted: true })
  assert.equal(p.app.querySelector('h1').textContent, 'Vuelve a entrar desde tu WhatsApp')
  assert.equal(p.document.activeElement, p.app.querySelector('h1'))
  assert.doesNotMatch(p.document.body.textContent, /María/)
  assert.equal(p.window.sessionStorage.mem.size, 0)
  // Un segundo `pageshow` no cambia nada.
  p.window.dispara('pageshow', { persisted: true })
  assert.equal(p.app.querySelector('h1').textContent, 'Vuelve a entrar desde tu WhatsApp')
})

test('vista: tras un 409 que no completa la lista, el foco va al botón más cercano (nunca a <body>) y se anuncia una vez', async () => {
  const p = await abre('d')
  // Orden de Luis: comprobante, INE (2 lados), constancia, CURP (en revisión), acta (recibida).
  await sube(p, 'curp:1')
  await pausa(500) // el 409 vuelve a pedir la lista
  assert.match(p.app.querySelector('#docs').textContent, /CURP\s*Recibido/)
  assert.equal(p.app.querySelector('#docs [data-k="curp:1"]'), null)
  const foco = p.document.activeElement
  assert.notEqual(foco, p.document.body)
  // Después de la CURP sólo queda el acta, ya recibida: el más cercano es el de antes (constancia).
  assert.equal(foco.dataset.k, 'constancia_fiscal:1')
  assert.deepEqual(p.dichos, ['Recursos Humanos ya había recibido este documento.'])
})

// Tres grupos (D-d, opción a): título de cada grupo y las claves de sus documentos.
const grupos = (p) => p.app.querySelectorAll('#docs section').map((s) => [s.querySelector('h2').textContent.trim(), s.querySelectorAll('.doc').map((x) => ETIQUETAS.find((e) => x.textContent.trim().startsWith(e)))])

test('vista: la lista va en tres grupos, con un solo titular y la privacidad al final', async () => {
  const p = await abre('a')
  assert.deepEqual(grupos(p), [
    ['Vuelve a subir', ['INE']],
    ['Te faltan', ['Comprobante de domicilio', 'Constancia de situación fiscal']],
    ['Ya los tenemos', ['CURP', 'Acta de nacimiento']],
  ])
  assert.equal(p.app.querySelector('h1').textContent, 'María, te faltan 3 de 5 documentos')
  assert.equal(p.app.querySelector('.cuenta'), null)
  // Cada grupo se nombra por su título para el lector.
  for (const s of p.app.querySelectorAll('#docs section')) assert.equal(s.getAttribute('aria-labelledby'), s.querySelector('h2').id)
  const main = p.app.querySelector('main')
  const elementos = main.children.filter((n) => n.tagName !== '#TEXT')
  assert.match(elementos[elementos.length - 1].textContent, /^Usamos tus documentos solo para tu contratación/)
})

test('vista: al subir, el documento se queda en su grupo y el titular cuenta lo que falta', async () => {
  const p = await abre('a')
  await sube(p, 'comprobante_domicilio:1')
  assert.deepEqual(grupos(p)[1], ['Te faltan', ['Comprobante de domicilio', 'Constancia de situación fiscal']])
  assert.equal(p.app.querySelector('h1').textContent, 'María, te faltan 2 de 5 documentos')
})

test('vista: con todo recibido queda un solo grupo y el titular no cuenta', async () => {
  const p = await abre('b')
  assert.deepEqual(grupos(p).map((g) => g[0]), ['Ya los tenemos'])
  assert.equal(p.app.querySelector('h1').textContent, 'José, estos son tus documentos')
})

test('vista: al subir el último pendiente, el cierre no deja «Te faltan» debajo', async () => {
  const p = await abre('6')
  await sube(p, 'comprobante_domicilio:1')
  await pausa(500)
  assert.deepEqual(grupos(p).map((g) => g[0]), ['Ya los tenemos'])
  assert.equal(p.app.querySelector('h1').textContent, 'Gloria, estos son tus documentos')
})

// ======================= Remates del 21 dic (defectos que ya existían) =======================

const tieneClase = (n, c) => (n.getAttribute('class') || '').split(/\s+/).includes(c)

test('vista (A10): en un renglón rechazado el botón va debajo del motivo; en los demás, a la derecha', async () => {
  const p = await abre('a')
  // INE, lado de enfrente: «repetir» con su motivo.
  assert.equal(tieneClase(p.app.querySelector('#docs [data-k="ine:1"]').closest('.fila'), 'abajo'), true)
  for (const k of ['ine:2', 'comprobante_domicilio:1', 'constancia_fiscal:1', 'curp:1'])
    assert.equal(tieneClase(p.app.querySelector(`#docs [data-k="${k}"]`).closest('.fila'), 'abajo'), false, k)
})

test('vista (A10): un error de subida también deja el botón debajo del mensaje', async () => {
  // El simulado falla una sola vez por parte en todo el archivo: otra parte que la de la prueba de arriba.
  const p = await abre('a', '?mock=fallasubida')
  await sube(p, 'constancia_fiscal:1')
  const boton = p.app.querySelector('#docs [data-k="constancia_fiscal:1"]')
  assert.equal(boton.textContent.trim(), 'Reintentar')
  assert.equal(tieneClase(boton.closest('.fila'), 'abajo'), true)
})

test('vista (D2): el nombre y el botón comparten un cuerpo que puede partirse en dos renglones', async () => {
  const p = await abre('a')
  for (const k of ['ine:1', 'comprobante_domicilio:1', 'curp:1']) {
    const boton = p.app.querySelector(`#docs [data-k="${k}"]`)
    assert.equal(tieneClase(boton.parent, 'cuerpo'), true, k)
    assert.ok(boton.parent.querySelector('.n'), k)
  }
})

test('vista (B2): mientras prepara y sube, el renglón conserva la altura que tenía', async () => {
  const p = await abre('a')
  p.alto((n) => (tieneClase(n, 'parte') ? 121 : 0))
  const k = 'comprobante_domicilio:1'
  const boton = p.app.querySelector(`#docs [data-k="${k}"]`)
  boton.focus()
  p.app.dispara('click', { target: boton })
  p.archivo.files = [new File(['%PDF-1.4\n%prueba\n'], 'doc.pdf', { type: 'application/pdf' })]
  p.archivo.dispara('change')
  // Al instante («Preparando…») y mientras sube (barra con valor).
  const parteDe = () => p.app.querySelector(`#docs [data-texto-subida="${k}"]`).closest('.parte')
  assert.match(parteDe().getAttribute('style') || '', /min-height:\s*121px/)
  await hasta(() => p.app.querySelector('[data-progreso]') && p.app.querySelector('[data-progreso]').hasAttribute('value'), 'la barra con avance')
  assert.match(parteDe().getAttribute('style') || '', /min-height:\s*121px/)
  await hasta(() => !p.app.querySelector('[data-progreso]'), 'el fin de la subida')
  // Al terminar, el renglón vuelve a su altura natural.
  assert.equal(p.app.querySelector(`#docs [data-k="${k}"]`).closest('.parte').getAttribute('style'), null)
})

test('vista (D5): tras un 409, «el siguiente o el anterior» se cuenta en el orden en que se ve la lista', async () => {
  const p = await abre('d')
  // Con la página abierta RH rechaza la constancia: sube al grupo «Vuelve a subir», arriba de todo.
  const CLAVE = 'gainco_empleos_mock_candidaturas'
  const todas = JSON.parse(p.window.localStorage.getItem(CLAVE))
  todas[TOKEN('d')].docs.find((x) => x.clave === 'constancia_fiscal').partes[0].estado = 'repetir'
  p.window.localStorage.setItem(CLAVE, JSON.stringify(todas))
  await sube(p, 'curp:1')
  await pausa(500) // el 409 vuelve a pedir la lista
  assert.deepEqual(grupos(p).map((g) => g[0]), ['Vuelve a subir', 'Te faltan', 'Ya los tenemos'])
  assert.deepEqual(grupos(p)[0][1], ['Constancia de situación fiscal'])
  // En pantalla, arriba de la CURP queda la INE (lado de atrás); la constancia ya está hasta arriba.
  assert.equal(p.document.activeElement.dataset.k, 'ine:2')
})
