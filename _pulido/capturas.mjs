import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire('/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/worktrees/reclutamiento-e4-fe/package.json')
const { chromium } = require('playwright')
const OUT = '/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/reclutamiento-pulido/2026-12-06/capturas/sitio'
const BASE = 'http://localhost:5183/'
const tk = (c) => '#d=' + c.repeat(64)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const VPS = [[390, 844, 2], [768, 1024, 1], [1280, 800, 1]]

async function medir(page, extra = {}) {
  return page.evaluate((extra) => {
    const vh = innerHeight
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' }
    const palabras = (document.body.innerText || '').trim().split(/\s+/).filter(Boolean).length
    const bs = [...document.querySelectorAll('md-filled-button,md-filled-tonal-button,md-outlined-button,md-text-button,button,a[href]')].filter(vis)
    const alto = bs.filter((b) => b.tagName.toLowerCase() === 'md-filled-button')
    const chicos = bs.map((b) => { const r = b.getBoundingClientRect(); return { t: (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) } }).filter((x) => x.h < 48 || x.w < 48)
    const rec = []
    document.querySelectorAll('body *').forEach((el) => {
      if (!vis(el) || !el.children.length === false && false) return
      const cs = getComputedStyle(el)
      if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' || (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1)) rec.push(el.tagName + '.' + el.className + ' :: ' + (el.textContent || '').trim().slice(0, 40))
    })
    const nota = document.querySelector('.nota.exito')
    const nr = nota ? nota.getBoundingClientRect() : null
    const primero = bs[0] ? bs[0].getBoundingClientRect() : null
    const fuera = bs.filter((b) => b.getBoundingClientRect().top >= vh).length
    const pie = document.querySelector('.pie')
    return {
      palabras, botones: bs.length, enfasisAlto: alto.length, tonales: bs.filter((b) => b.tagName.toLowerCase() === 'md-filled-tonal-button').length,
      menores48: chicos, recortes: rec.slice(0, 10), altoPagina: document.documentElement.scrollHeight, ventana: vh, scrollY: Math.round(scrollY),
      notaCierre: nr ? { topVentana: Math.round(nr.top), topDocumento: Math.round(nr.top + scrollY), enVista: nr.top >= 0 && nr.bottom <= vh } : null,
      botonesBajoElPliegue: fuera, pie: pie ? { top: Math.round(pie.getBoundingClientRect().top), h: Math.round(pie.getBoundingClientRect().height) } : null,
      sobreflujoHoriz: document.documentElement.scrollWidth > innerWidth, ...extra,
    }
  }, extra)
}

async function nuevo(browser, [w, h, dsf], scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  return { ctx, page }
}

const ESC = [
  ['01-lista-pendientes', tk('a'), { esperar: '#docs' }],
  ['02-todo-completo', tk('b'), { esperar: '#docs' }],
  ['03-repetir-no-se-lee', tk('2'), { esperar: '#docs' }],
  ['04-repetir-otra-cosa', tk('3'), { esperar: '#docs' }],
  ['05-repetir-motivo-desconocido', tk('4'), { esperar: '#docs' }],
  ['06-repetir-una-resto-en-revision', tk('e'), { esperar: '#docs' }],
  ['07-otra-planta-todo-falta', tk('f'), { esperar: '#docs' }],
  ['08-ayudas-del-servidor', tk('1'), { esperar: '#docs' }],
  ['09-enlace-vencido', tk('c'), { esperar: 'h1' }],
  ['10-sin-red', tk('a') + '', { query: '?mock=caido', esperar: 'h1', extraEspera: 600 }],
  ['11-camara-perdida', '', { camara: true, esperar: 'h1' }],
  ['12-cargando', tk('a'), { esperar: '.cargando', sinEsperarFin: true }],
]
const medidas = {}
const browser = await chromium.launch()
for (const [nom, hash, o] of ESC) {
  for (const vp of VPS) {
    const { ctx, page } = await nuevo(browser, vp)
    if (o.camara) await page.addInitScript(() => sessionStorage.setItem('gainco_empleos_camara_v1', JSON.stringify({ v: 'candidatura', clave: 'curp', parte: 1, t: Date.now() })))
    await page.goto(BASE + (o.query || '') + hash)
    await page.waitForSelector(o.esperar, { timeout: 8000 })
    if (!o.sinEsperarFin) await page.waitForTimeout(o.extraEspera || 500)
    await page.waitForTimeout(300)
    const m = await medir(page)
    await page.screenshot({ path: `${OUT}/${nom}__${vp[0]}-claro.png`, fullPage: true })
    medidas[`${nom}__${vp[0]}`] = m
    await ctx.close()
  }
}
// oscuro: confirma que no hay modo oscuro
for (const vp of VPS) {
  const { ctx, page } = await nuevo(browser, vp, 'dark')
  await page.goto(BASE + tk('a')); await page.waitForSelector('#docs'); await page.waitForTimeout(600)
  await page.screenshot({ path: `${OUT}/01-lista-pendientes__${vp[0]}-oscuro.png`, fullPage: true })
  medidas[`01-oscuro__${vp[0]}`] = { fondo: await page.evaluate(() => getComputedStyle(document.body).backgroundColor), colorScheme: await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme) }
  await ctx.close()
}

// Flujos con subida
async function subir(page, sel, { archivo = { name: 'foto.png', mimeType: 'image/png', buffer: PNG } } = {}) {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator(sel).first().click()])
  await fc.setFiles(archivo)
}
const FLUJOS = [
  // [nombre, hash, query, selector del botón, espera ms antes de captura, etiqueta]
  ['13-foto-preparando', tk('a'), '', '#docs [data-c="subir"][data-clave="curp"]', 20],
  ['14-foto-subiendo', tk('a'), '', '#docs [data-c="subir"][data-clave="curp"]', 650],
  ['15-subida-lista-en-revision', tk('a'), '', '#docs [data-c="subir"][data-clave="curp"]', 2600],
  ['16-error-tope-de-archivos', tk('0'), '', '#docs [data-c="subir"][data-clave="curp"]', 2600],
  ['17-error-validacion-400', tk('5'), '', '#docs [data-c="subir"][data-clave="curp"]', 2600],
  ['18-error-409-ya-recibido', tk('d'), '', '#docs [data-c="subir"][data-clave="curp"]', 2800],
  ['19-error-subida-red-reintentar', tk('a'), '?mock=fallasubida', '#docs [data-c="subir"][data-clave="curp"]', 2600],
  ['20-error-limite-429', tk('a'), '?mock=limite', '#docs [data-c="subir"][data-clave="curp"]', 2600],
  ['21-terminado-cierre', tk('e'), '', '#docs [data-c="subir"][data-clave="comprobante_domicilio"]', 3000],
]
for (const [nom, hash, q, sel, ms] of FLUJOS) {
  for (const vp of VPS) {
    const { ctx, page } = await nuevo(browser, vp)
    await page.goto(BASE + q + hash)
    await page.waitForSelector('#docs'); await page.waitForTimeout(500)
    const antes = await medir(page)
    const sel2 = nom.startsWith('21') || nom.startsWith('13') || nom.startsWith('14') ? sel : sel
    // desplaza al botón para simular el toque real
    await page.locator(sel2).first().scrollIntoViewIfNeeded()
    const yAntes = await page.evaluate(() => scrollY)
    await subir(page, sel2)
    await page.waitForTimeout(ms)
    const m = await medir(page, { yAlTocar: Math.round(yAntes) })
    await page.screenshot({ path: `${OUT}/${nom}__${vp[0]}-claro.png`, fullPage: true })
    if (nom.startsWith('21')) {
      // vista real tras terminar (no página completa), para ver lo que ve la persona
      await page.screenshot({ path: `${OUT}/${nom}-ventana__${vp[0]}-claro.png`, fullPage: false })
    }
    medidas[`${nom}__${vp[0]}`] = m
    await ctx.close()
  }
}
// terminado desde la parte baja de una lista larga: 'b' no; usa 'a' subiendo todo lo que falta, última = la de abajo
for (const vp of VPS) {
  const { ctx, page } = await nuevo(browser, vp)
  await page.goto(BASE + tk('a')); await page.waitForSelector('#docs'); await page.waitForTimeout(500)
  let guard = 0
  while (guard++ < 10) {
    const btns = page.locator('#docs [data-c="subir"]')
    const n = await btns.count()
    // sólo las partes que faltan/repetir (todas menos 'Cambiar')
    const info = await page.evaluate(() => [...document.querySelectorAll('#docs [data-c="subir"]')].map((b) => b.textContent.trim()))
    const i = info.findIndex((t) => t === 'Subir')
    if (i < 0) break
    await btns.nth(i).scrollIntoViewIfNeeded()
    await subir(page, `#docs [data-c="subir"] >> nth=${i}`)
    await page.waitForTimeout(2400)
  }
  const m = await medir(page)
  await page.screenshot({ path: `${OUT}/22-terminado-tras-subir-todo__${vp[0]}-claro.png`, fullPage: true })
  await page.screenshot({ path: `${OUT}/22-terminado-tras-subir-todo-ventana__${vp[0]}-claro.png`, fullPage: false })
  medidas[`22-terminado-tras-subir-todo__${vp[0]}`] = m
  await ctx.close()
}
await browser.close()
fs.writeFileSync('/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/reclutamiento-pulido/2026-12-06/capturas/sitio/medidas.json', JSON.stringify(medidas, null, 1))
console.log('ok', Object.keys(medidas).length)
