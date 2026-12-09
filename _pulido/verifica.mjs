// Verificación puntual a 360×640: node _pulido/verifica.mjs <token-char> <selector> [query]
import { createRequire } from 'node:module'
const require = createRequire('/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/worktrees/reclutamiento-e4-fe/package.json')
const { chromium } = require('playwright')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const [c, sel, q = '', shot] = process.argv.slice(2)
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
await ctx.addInitScript(() => {
  window.__an = []
  new MutationObserver((ms) => {
    for (const m of ms) {
      const a = document.getElementById('anuncio')
      if (a && (m.target === a || a.contains(m.target)) && a.textContent.trim()) window.__an.push('#anuncio: ' + a.textContent.trim())
      for (const n of m.addedNodes) if (n.nodeType === 1) for (const v of [n, ...n.querySelectorAll('[role=status],[role=alert]')]) if (v.matches && v.matches('[role=status],[role=alert]') && v.textContent.trim()) window.__an.push(v.getAttribute('role') + ': ' + v.textContent.trim())
    }
  }).observe(document, { subtree: true, childList: true, characterData: true })
})
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto('http://localhost:5193/' + q + '#d=' + c.repeat(64)); await page.waitForSelector('#docs'); await page.waitForTimeout(500)
const loc = page.locator(sel).first(); await loc.scrollIntoViewIfNeeded()
const [fc] = await Promise.all([page.waitForEvent('filechooser'), loc.click()])
await fc.setFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG })
await page.waitForTimeout(200)
await page.waitForFunction(() => !document.querySelector('[data-progreso]'), null, { timeout: 15000 })
await page.waitForTimeout(1500)
console.log(JSON.stringify(await page.evaluate(() => { const n = document.querySelector('.nota.exito'); const r = n && n.getBoundingClientRect(); return { an: window.__an, foco: document.activeElement.tagName + '.' + document.activeElement.className, nota: r && [Math.round(r.top), Math.round(r.bottom)], y: Math.round(scrollY), aviso: document.querySelector('.nota:not(.exito)')?.textContent } }), null, 1))
if (shot) await page.screenshot({ path: shot })
await b.close()
