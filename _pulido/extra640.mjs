import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire('/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/worktrees/reclutamiento-e4-fe/package.json')
const { chromium } = require('playwright')
const OUT = '/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/reclutamiento-pulido/2026-12-06/capturas/sitio'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
const page = await ctx.newPage()
await page.goto('http://localhost:5183/#d=' + 'a'.repeat(64)); await page.waitForSelector('#docs'); await page.waitForTimeout(500)
const out = {}
for (let g = 0; g < 10; g++) {
  const info = await page.evaluate(() => [...document.querySelectorAll('#docs [data-c="subir"]')].map((x) => x.textContent.trim()))
  const i = info.findIndex((t) => t === 'Subir'); if (i < 0) break
  const loc = page.locator('#docs [data-c="subir"]').nth(i)
  await loc.scrollIntoViewIfNeeded()
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), loc.click()])
  await fc.setFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG })
  await page.waitForTimeout(2400)
}
out.final = await page.evaluate(() => { const n = document.querySelector('.nota.exito'); const r = n && n.getBoundingClientRect(); return { scrollY: Math.round(scrollY), H: document.documentElement.scrollHeight, V: innerHeight, nota: r && { top: Math.round(r.top), bottom: Math.round(r.bottom), enVista: r.top >= 0 && r.bottom <= innerHeight } } })
await page.screenshot({ path: `${OUT}/23-terminado-ventana-360x640__360-claro.png` })
await page.screenshot({ path: `${OUT}/23-terminado-pagina-360x640__360-claro.png`, fullPage: true })
fs.writeFileSync(OUT + '/medidas-360x640.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out))
await b.close()
