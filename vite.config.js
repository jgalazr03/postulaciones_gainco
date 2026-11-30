import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { VACANTES as VACANTES_SIMULADAS } from './src/empleos/mock-vacantes.js'

// Multi-página: cada HTML de la raíz es una entrada independiente.
//   index.html         → sitio público de empleos (postulación)
//   apoyo-escolar.html → registro del apoyo de útiles escolares
// Los sirve `server.js` (no `vite preview` ni `serve`): `/`, `/vacante/<slug>`, `/d/<token>` y
// `/apoyo-escolar` (ver CLAUDE.md, «Cómo se sirve el sitio»).
const entry = (file) => fileURLToPath(new URL(file, import.meta.url))

// index.html del sitio de empleos:
// - WhatsApp de contacto para el aviso de arranque (guion clásico, sin módulos).
// - Conexión adelantada a la API y `/vacantes` pedida desde el HTML, en paralelo con el JS:
//   el primer pintado ya no espera a la API, pero la lista sí. El `fetch` de `api.js` reutiliza
//   esa respuesta (mismo modo CORS y mismas credenciales; verificado en Chromium: una sola
//   petición llega al servidor y no hay aviso de «preload sin usar»). Sólo contra el servidor
//   real (en modo simulado no hay API). El sitio pide `/vacantes` en TODAS sus entradas, así que
//   la precarga nunca se desperdicia.
function empleosHtml(env) {
  const base = (env.VITE_API_BASE || '').replace(/\/+$/, '')
  const real = /^https?:\/\//.test(base) && env.VITE_EMPLEOS_MOCK !== '1'
  return {
    name: 'empleos-html',
    transformIndexHtml(html, ctx) {
      if (!ctx.filename.endsWith('index.html')) return html
      const wa = String(env.VITE_CONTACT_WHATSAPP || '').replace(/[^\d+ ]/g, '')
      let out = html.replace('__CONTACTO_WHATSAPP__', wa || '__')
      if (real) {
        const origen = new URL(base).origin
        out = out.replace(
          '</title>',
          `</title>\n  <link rel="preconnect" href="${origen}" crossorigin />` +
            `\n  <link rel="preload" as="fetch" href="${base}/api/public/empleos/vacantes" crossorigin />`,
        )
      }
      return out
    },
  }
}

// `dist/config.json`: lo que el servidor del sitio (`server.js`) necesita saber del build. La base
// de la API es la MISMA con la que se compiló el JS (`VITE_API_BASE`), así el servidor pide las
// vacantes al mismo lugar que el navegador sin una variable nueva en Railway. En el build simulado
// lleva las vacantes simuladas (no hay API): `/vacante/<slug>` sale igual que contra la real.
// `server.js` no publica este archivo.
function configServidor(env) {
  const mock = env.VITE_EMPLEOS_MOCK === '1'
  return {
    name: 'empleos-config-servidor',
    apply: 'build',
    generateBundle() {
      const config = { apiBase: (env.VITE_API_BASE || '').replace(/\/+$/, ''), mock }
      if (mock) config.vacantes = VACANTES_SIMULADAS
      this.emitFile({ type: 'asset', fileName: 'config.json', source: JSON.stringify(config, null, 2) + '\n' })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [tailwindcss(), empleosHtml(env), configServidor(env)],
    build: {
      target: 'es2020',
      rollupOptions: {
        input: {
          main: entry('./index.html'),
          'apoyo-escolar': entry('./apoyo-escolar.html'),
        },
      },
    },
  }
})
