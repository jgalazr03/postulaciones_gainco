// Los 301 de server.js conservan la consulta (?utm_*): un anuncio con enlace viejo o con «/» final
// no pierde su campaña en la redirección. Arranca el servidor real sobre un dist mínimo simulado.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'
import { VACANTES } from '../src/empleos/mock-vacantes.js'
import { slugsDe } from '../src/empleos/slug.js'

const dist = mkdtempSync(join(tmpdir(), 'empleos-dist-'))
writeFileSync(join(dist, 'index.html'), '<!doctype html><html><head><title>t</title><meta name="description" content="d"><meta property="og:url" content="https://empleos.gainco.mx/"></head><body></body></html>')
writeFileSync(join(dist, 'config.json'), JSON.stringify({ apiBase: '', mock: true, vacantes: VACANTES }))
const PUERTO = 5900 + Math.floor(Math.random() * 90)

const pide = (ruta) => new Promise((ok, mal) => {
  http.get({ host: '127.0.0.1', port: PUERTO, path: ruta }, (r) => { r.resume(); r.on('end', () => ok(r)) }).on('error', mal)
})

test('301 con la consulta intacta', async (t) => {
  const hijo = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], { env: { ...process.env, PORT: String(PUERTO), HOST: '127.0.0.1', EMPLEOS_DIST: dist }, stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(() => hijo.kill())
  await new Promise((ok) => hijo.stdout.on('data', (d) => String(d).includes('empleos:') && ok()))
  const canonico = [...slugsDe(VACANTES).values()][0]
  const sufijo = canonico.split('-').pop()
  const q = '?utm_source=facebook&utm_medium=paid_social&utm_campaign=prueba&utm_content=img-a'
  const casos = [
    [`/vacante/${canonico}/${q}`, `/vacante/${canonico}${q}`], // «/» final
    [`/vacante/viejo-${sufijo}${q}`, `/vacante/${canonico}${q}`], // slug con texto viejo
    [`/index.html${q}`, `/${q}`],
  ]
  for (const [pedida, esperada] of casos) {
    const r = await pide(pedida)
    assert.equal(r.statusCode, 301, pedida)
    assert.equal(r.headers.location, esperada, pedida)
  }
  assert.equal((await pide(`/vacante/${canonico}${q}`)).statusCode, 200)
})
