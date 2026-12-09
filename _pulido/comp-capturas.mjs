// Auditoría de composición (7 dic, no versionado). Uso: node _pulido/comp-capturas.mjs [filtro]
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire('/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/worktrees/reclutamiento-e4-fe/package.json')
const { chromium } = require('playwright')
const OUT = '/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/reclutamiento-pulido/2026-12-07-composicion/capturas-sitio'
fs.mkdirSync(OUT, { recursive: true })
const BASE = 'http://localhost:4304/'
const FILTRO = process.argv[2] || ''
const tk = (c) => '#d=' + c.repeat(64)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const VPS = [[360, 640], [390, 844], [768, 1024], [1280, 800]]

// Escenarios propios inyectados en la base simulada (la clave del token manda sobre ESCENARIOS_CAND).
const doc = (clave, etiqueta, estados, extra = {}) => ({ clave, etiqueta, ...extra, docs: undefined, partes: estados.map((st, i) => ({ parte: i + 1, estado: Array.isArray(st) ? st[0] : st, es_pdf: false, ...(Array.isArray(st) ? { motivo: st[1] } : {}) })) })
const PROPIOS = {
  // Cargado: 8 documentos, nombre largo, mezcla.
  ['7'.repeat(64)]: { nombre: 'María Guadalupe de los Ángeles', caduca_el: '2026-12-14', docs: [
    doc('acta_nacimiento', 'Acta de nacimiento', ['recibido']),
    doc('curp', 'CURP', [['repetir', 'no_se_lee']]),
    doc('comprobante_domicilio', 'Comprobante de domicilio', ['falta']),
    doc('ine', 'INE', ['en_revision', 'falta']),
    doc('constancia_fiscal', 'Constancia de situación fiscal', ['falta']),
    doc('nss', 'Número de Seguro Social', ['falta']),
    doc('comprobante_estudios', 'Comprobante de estudios', ['en_revision']),
    doc('fotografia', 'Fotografía', ['falta']),
  ] },
  // Casi vacío: un solo documento pendiente.
  ['8'.repeat(64)]: { nombre: 'Juan', caduca_el: '2026-12-14', docs: [doc('curp', 'CURP', ['falta'])] },
  // Todo enviado, en revisión (cierre «Listo» al abrir).
  ['9'.repeat(64)]: { nombre: 'Ana', caduca_el: '2026-12-14', docs: [
    doc('acta_nacimiento', 'Acta de nacimiento', ['en_revision']), doc('curp', 'CURP', ['recibido']),
    doc('comprobante_domicilio', 'Comprobante de domicilio', ['en_revision']), doc('ine', 'INE', ['en_revision', 'en_revision']),
    doc('constancia_fiscal', 'Constancia de situación fiscal', ['en_revision'])] },
}
const INIT = (propios) => {
  const k = 'gainco_empleos_mock_candidaturas'
  const t = JSON.parse(localStorage.getItem(k) || '{}')
  for (const [tok, c] of Object.entries(propios)) if (!t[tok]) t[tok] = { nombre: c.nombre, caduca_el: c.caduca_el, confirmaAlSubir: null, tope: false, validacion: false, docs: c.docs.map((d) => ({ clave: d.clave, etiqueta: d.etiqueta, partes: d.partes })) }
  localStorage.setItem(k, JSON.stringify(t))
}

async function medir(page) {
  return page.evaluate(() => {
    const vh = innerHeight, vw = innerWidth
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' }
    const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) } }
    const barra = document.querySelector('.barra')
    const h1 = document.querySelector('main h1')
    const docs = [...document.querySelectorAll('#docs .doc')]
    const primerDoc = docs[0] || null
    const botones = [...document.querySelectorAll('md-filled-button,md-filled-tonal-button,md-outlined-button,md-text-button')].filter(vis)
    const primerBoton = botones[0] || null
    const enPrimera = (el) => { const r = el && el.getBoundingClientRect(); return !!r && r.top >= 0 && r.bottom <= vh }
    const docsVisibles = docs.filter((d) => { const r = d.getBoundingClientRect(); return r.top < vh && r.bottom > 0 }).length
    const docsCompletos = docs.filter(enPrimera).length
    const botonesSubirVisibles = botones.filter((b) => /Subir|Volver a subir|Subir otra/.test(b.textContent) && enPrimera(b)).length
    const txt = (sel) => [...document.querySelectorAll(sel)].filter(vis).map((x) => x.textContent.trim().replace(/\s+/g, ' '))
    // Niveles tipográficos visibles en main (tamaño/peso)
    const niveles = new Set()
    document.querySelectorAll('main *').forEach((el) => { if (!vis(el) || !el.childNodes.length) return; if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return; const cs = getComputedStyle(el); niveles.add(`${cs.fontSize}/${cs.fontWeight}`) })
    // Bordes izquierdos distintos de bloques de texto en main
    const izq = new Set()
    document.querySelectorAll('main > *, #docs .doc, #docs .parte .n').forEach((el) => { if (vis(el)) izq.add(Math.round(el.getBoundingClientRect().left)) })
    const privacidad = [...document.querySelectorAll('main .ayuda')].find((p) => /documentos solo|sólo para tu contratación/.test(p.textContent))
    return {
      ventana: [vw, vh], altoPagina: document.documentElement.scrollHeight, pantallas: +(document.documentElement.scrollHeight / vh).toFixed(2),
      barra: R(barra), h1: R(h1), h1txt: h1 && h1.textContent.trim(), primerDoc: R(primerDoc),
      pctAntesDelPrimerDoc: primerDoc ? Math.round(Math.min(primerDoc.getBoundingClientRect().top, vh) / vh * 100) : null,
      primerBoton: primerBoton ? { t: primerBoton.textContent.trim().slice(0, 40), ...R(primerBoton), enPrimeraPantalla: enPrimera(primerBoton) } : null,
      docsTotal: docs.length, docsVisiblesParcial: docsVisibles, docsCompletosEnVista: docsCompletos, botonesSubirEnVista: botonesSubirVisibles,
      cuenta: txt('main .cuenta'), sub: txt('main .sub'), notas: txt('main .nota'), ayudas: txt('main .ayuda'),
      privacidad: privacidad ? { ...R(privacidad), enPrimeraPantalla: enPrimera(privacidad) } : null,
      estados: txt('#docs .parte .n small'), tituloFilas: [...document.querySelectorAll('#docs .parte .n')].map((n) => n.childNodes[0] && n.childNodes[0].textContent.trim()),
      botones: botones.map((b) => `${b.tagName.toLowerCase().replace('md-', '')}:${b.textContent.trim().slice(0, 30)}:${Math.round(b.getBoundingClientRect().height)}`),
      nivelesTipo: [...niveles], bordesIzq: [...izq].sort((a, b) => a - b),
      tarjetasAnidadas: document.querySelectorAll('.doc .doc').length,
      palabras: (document.body.innerText || '').trim().split(/\s+/).filter(Boolean).length,
      pie: R(document.querySelector('.pie')), anchoColumna: R(document.querySelector('#app')),
    }
  })
}

const MED = []
async function nuevo(browser, [w, h], o = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 700, isMobile: w < 700, reducedMotion: 'reduce' })
  await ctx.addInitScript(INIT, PROPIOS)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  return { ctx, page }
}
async function guarda(page, nom, vp, completa = false) {
  const m = await medir(page)
  MED.push({ archivo: `comp-${nom}__${vp[0]}.png`, ...m })
  await page.screenshot({ path: `${OUT}/comp-${nom}__${vp[0]}.png` })
  if (completa) await page.screenshot({ path: `${OUT}/comp-${nom}__${vp[0]}-pagina.png`, fullPage: true })
}
async function subirEn(page, loc) {
  await loc.scrollIntoViewIfNeeded()
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), loc.click()])
  await fc.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG })
}

const ESC = [
  ['s01-tipico-5docs', tk('a')],
  ['s02-cargado-8docs', tk('7')],
  ['s03-casi-vacio-1doc', tk('8')],
  ['s04-rechazo', tk('2')],
  ['s05-todo-en-revision', tk('9')],
  ['s06-todo-recibido', tk('b')],
  ['s07-vencido', tk('c'), 'h1'],
  ['s08-sin-red', tk('a'), 'h1', '?mock=caido'],
]
const browser = await chromium.launch()
for (const [nom, hash, esperar = '#docs', q = ''] of ESC) {
  if (FILTRO && !nom.includes(FILTRO)) continue
  for (const vp of VPS) {
    const { ctx, page } = await nuevo(browser, vp)
    await page.goto(BASE + q + hash)
    await page.waitForSelector(esperar, { timeout: 8000 })
    await page.waitForTimeout(nom.includes('sin-red') ? 1500 : 700)
    await guarda(page, nom, vp, vp[0] === 360)
    await ctx.close()
  }
}
for (const vp of VPS) {
  if (FILTRO && !'s09-recarga s10-terminado'.includes(FILTRO)) break
  let { ctx, page } = await nuevo(browser, vp)
  await page.goto(BASE + tk('a')); await page.waitForSelector('#docs'); await page.waitForTimeout(400)
  await page.reload(); await page.waitForSelector('h1'); await page.waitForTimeout(600)
  await guarda(page, 's09-recarga', vp)
  await ctx.close();
  ({ ctx, page } = await nuevo(browser, vp))
  await page.goto(BASE + tk('8')); await page.waitForSelector('#docs'); await page.waitForTimeout(400)
  await subirEn(page, page.locator('#docs [data-c="subir"]').first())
  await page.waitForTimeout(150)
  await page.waitForFunction(() => !document.querySelector('[data-progreso]'), null, { timeout: 15000 })
  await page.waitForTimeout(900)
  await guarda(page, 's10-terminado-recien', vp)
  await ctx.close()
}
await browser.close()
fs.writeFileSync(`${OUT}/_medidas.jsonl`, MED.map((m) => JSON.stringify(m)).join('\n') + '\n')
console.log('ok', MED.length)
