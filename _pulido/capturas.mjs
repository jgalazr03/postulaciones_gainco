// Capturas y medidas del tramo 3 (no versionado). Uso: node _pulido/capturas.mjs [filtro]
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire('/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/worktrees/reclutamiento-e4-fe/package.json')
const { chromium } = require('playwright')
const OUT = '/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/reclutamiento-pulido/2026-12-06-t0/despues-sitio'
const BASE = 'http://localhost:5193/'
const FILTRO = process.argv[2] || ''
const tk = (c) => '#d=' + c.repeat(64)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const VPS = [[360, 640, 2], [390, 844, 2], [768, 1024, 1]]

const INIT = () => {
  window.__anuncios = []
  window.__scrolls = []
  const orig = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = function (o) { window.__scrolls.push({ cls: this.className, o: JSON.stringify(o) }); return orig.call(this, o) }
  new MutationObserver((ms) => {
    for (const m of ms) {
      const a = document.getElementById('anuncio')
      if (a && (m.target === a || a.contains(m.target)) && a.textContent.trim()) window.__anuncios.push({ t: Math.round(performance.now()), txt: a.textContent.trim(), via: '#anuncio' })
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue
        const vivos = [n, ...n.querySelectorAll('[role=status],[role=alert],[aria-live]')].filter((x) => x.matches && x.matches('[role=status],[role=alert],[aria-live]') && x.id !== 'anuncio')
        for (const v of vivos) if (v.textContent.trim()) window.__anuncios.push({ t: Math.round(performance.now()), txt: v.textContent.trim(), via: v.getAttribute('role') || 'aria-live' })
      }
    }
  }).observe(document, { subtree: true, childList: true, characterData: true })
}

async function medir(page, extra = {}) {
  return page.evaluate((extra) => {
    const vh = innerHeight
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' }
    const palabras = (document.body.innerText || '').trim().split(/\s+/).filter(Boolean).length
    const bs = [...document.querySelectorAll('md-filled-button,md-filled-tonal-button,md-outlined-button,md-text-button,button')].filter(vis)
    const menores48 = bs.map((b) => { const r = b.getBoundingClientRect(); return { t: (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) } }).filter((x) => x.h < 48 || x.w < 48)
    const nota = document.querySelector('.nota.exito')
    const nr = nota ? nota.getBoundingClientRect() : null
    const ae = document.activeElement
    const pie = document.querySelector('.pie')
    return {
      palabras, botones: bs.map((b) => `${b.tagName.toLowerCase().replace('md-', '')}:${(b.textContent || '').trim()}${Math.round(b.getBoundingClientRect().height)}`),
      menores48, altoPagina: document.documentElement.scrollHeight, ventana: vh, scrollY: Math.round(scrollY),
      notaCierre: nr ? { top: Math.round(nr.top), bottom: Math.round(nr.bottom), enVista: nr.top >= 0 && nr.bottom <= vh } : null,
      foco: ae ? `${ae.tagName.toLowerCase()}.${ae.className}` : null,
      pie: pie ? { top: Math.round(pie.getBoundingClientRect().top), h: Math.round(pie.getBoundingClientRect().height) } : null,
      ayudas: document.querySelectorAll('.ayuda').length,
      vivosEnPantalla: [...document.querySelectorAll('[role=status],[role=alert]')].map((x) => x.textContent.trim().slice(0, 50)),
      anuncios: window.__anuncios, scrolls: window.__scrolls,
      sobreflujoHoriz: document.documentElement.scrollWidth > innerWidth,
      textos: [...document.querySelectorAll('main h1, main .cuenta, main .sub, main .ayuda, main .nota, .parte .n small')].map((x) => x.textContent.trim()),
      ...extra,
    }
  }, extra)
}

async function nuevo(browser, [w, h, dsf], o = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, hasTouch: w < 700, isMobile: w < 700, reducedMotion: o.reduce ? 'reduce' : 'no-preference' })
  await ctx.addInitScript(INIT)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  return { ctx, page }
}

async function subirEn(page, loc) {
  await loc.scrollIntoViewIfNeeded()
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), loc.click()])
  await fc.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG })
}
async function esperaFin(page) {
  await page.waitForTimeout(150)
  await page.waitForFunction(() => !document.querySelector('[data-progreso]'), null, { timeout: 15000 })
  await page.waitForTimeout(900)
}
// Índice del primer botón de una parte en «falta» o «repetir».
const pendienteIdx = (page) => page.evaluate(() => [...document.querySelectorAll('#docs [data-c="subir"]')].findIndex((b) => {
  const fila = b.closest('.fila'); return b.textContent.trim() === 'Subir' || !!(fila && fila.querySelector('small.aviso'))
}))

const medidas = {}
const guarda = async (page, nom, vp, extra) => {
  medidas[`${nom}__${vp[0]}`] = await medir(page, extra)
  await page.screenshot({ path: `${OUT}/${nom}__${vp[0]}.png` })
  await page.screenshot({ path: `${OUT}/${nom}__${vp[0]}-pagina.png`, fullPage: true })
}

const ESC = [
  ['01-lista-pendientes', tk('a')],
  ['02-rechazo-no-se-lee', tk('2')],
  ['03-rechazo-otra-cosa', tk('3')],
  ['04-rechazo-motivo-desconocido', tk('4')],
  ['05-rechazo-sin-motivo', tk('e')],
  ['06-todo-recibido-al-abrir', tk('b')],
  ['07-otra-planta-plazo-10-dic', tk('f')],
  ['08-enlace-vencido', tk('c'), 'h1'],
  ['09-sin-red', tk('a'), 'h1', '?mock=caido'],
]
const browser = await chromium.launch()
for (const [nom, hash, esperar = '#docs', q = ''] of ESC) {
  if (FILTRO && !nom.includes(FILTRO)) continue
  for (const vp of VPS) {
    const { ctx, page } = await nuevo(browser, vp)
    await page.goto(BASE + q + hash)
    await page.waitForSelector(esperar, { timeout: 8000 })
    await page.waitForTimeout(nom.includes('sin-red') ? 1200 : 700)
    await guarda(page, nom, vp)
    await ctx.close()
  }
}
// Recarga y cámara perdida
for (const vp of VPS) {
  if (FILTRO && !'10-recarga 11-camara-perdida'.includes(FILTRO)) break
  let { ctx, page } = await nuevo(browser, vp)
  await page.goto(BASE + tk('a')); await page.waitForSelector('#docs'); await page.waitForTimeout(400)
  await page.reload(); await page.waitForSelector('h1'); await page.waitForTimeout(600)
  await guarda(page, '10-recarga', vp)
  await ctx.close();
  ({ ctx, page } = await nuevo(browser, vp))
  await page.addInitScript(() => sessionStorage.setItem('gainco_empleos_camara_v1', JSON.stringify({ v: 'candidatura', clave: 'curp', parte: 1, t: Date.now() })))
  await page.goto(BASE); await page.waitForSelector('h1'); await page.waitForTimeout(600)
  await guarda(page, '11-camara-perdida', vp)
  await ctx.close()
}
// Subiendo (instante) y subida que no cierra (anuncio con la cuenta)
for (const vp of VPS) {
  if (FILTRO && !'12-subiendo 13-una-subida'.includes(FILTRO)) break
  const { ctx, page } = await nuevo(browser, vp)
  await page.goto(BASE + tk('a')); await page.waitForSelector('#docs'); await page.waitForTimeout(500)
  await subirEn(page, page.locator('#docs [data-c="subir"][data-clave="comprobante_domicilio"]').first())
  await page.waitForSelector('[data-progreso]:not([indeterminate])', { timeout: 5000 }).catch(() => {})
  await guarda(page, '12-subiendo', vp)
  await esperaFin(page)
  await guarda(page, '13-una-subida-anuncio', vp)
  await ctx.close()
}
// Todo completo recién terminado: subir una por una todas las pendientes
for (const reduce of [false, true]) {
  for (const vp of VPS) {
    if (FILTRO && !'14-terminado'.includes(FILTRO)) break
    if (reduce && vp[0] !== 360) continue
    const { ctx, page } = await nuevo(browser, vp, { reduce })
    await page.goto(BASE + tk('a')); await page.waitForSelector('#docs'); await page.waitForTimeout(500)
    for (let g = 0; g < 10; g++) {
      const i = await pendienteIdx(page)
      if (i < 0) break
      await subirEn(page, page.locator('#docs [data-c="subir"]').nth(i))
      await esperaFin(page)
    }
    await guarda(page, reduce ? '15-terminado-reduce-motion' : '14-terminado-recien', vp)
    await ctx.close()
  }
}
await browser.close()
const prev = fs.existsSync(`${OUT}/medidas.json`) ? JSON.parse(fs.readFileSync(`${OUT}/medidas.json`)) : {}
fs.writeFileSync(`${OUT}/medidas.json`, JSON.stringify({ ...prev, ...medidas }, null, 1))
console.log('ok', Object.keys(medidas).length)
