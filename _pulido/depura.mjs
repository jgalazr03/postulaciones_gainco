import { createRequire } from 'node:module'
const require = createRequire('/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/worktrees/reclutamiento-e4-fe/package.json')
const { chromium } = require('playwright')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
await ctx.addInitScript(() => {
  window.__log = []
  const so = window.scrollTo.bind(window)
  window.scrollTo = (...a) => { window.__log.push(['scrollTo', JSON.stringify(a), Math.round(performance.now()), new Error().stack.split('\n')[2]]); return so(...a) }
  const si = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = function (o) { window.__log.push(['siv', this.className, Math.round(performance.now())]); return si.call(this, o) }
  addEventListener('scroll', () => window.__log.push(['scroll', Math.round(scrollY), Math.round(performance.now())]))
})
const page = await ctx.newPage()
await page.goto('http://localhost:5193/#d=' + 'e'.repeat(64)); await page.waitForSelector('#docs'); await page.waitForTimeout(500)
const loc = page.locator('#docs [data-c="subir"]').first()
await page.evaluate(() => window.scrollTo(0, 400))
await page.waitForTimeout(200)
await page.evaluate(() => { window.__log = [] })
const [fc] = await Promise.all([page.waitForEvent('filechooser'), loc.click()])
await fc.setFiles({ name: 'f.png', mimeType: 'image/png', buffer: PNG })
await page.waitForTimeout(3000)
console.log((await page.evaluate(() => window.__log)).map((x) => x.join(' ')).join('\n'))
console.log(await page.evaluate(() => ({ y: scrollY, top: document.querySelector('.nota.exito')?.getBoundingClientRect().top })))
await b.close()
