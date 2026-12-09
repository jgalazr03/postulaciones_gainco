// Config de captura (no versionado): el node_modules enlazado no trae @material/web ni @fontsource/outfit;
// se resuelven desde otro node_modules del suite. Sin npm install.
import { mergeConfig } from 'vite'
import base from '../vite.config.js'
const NM = '/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite/.agent-workspace/worktrees/empleos-docs-sitio/node_modules'
const b = typeof base === 'function' ? base({ command: 'serve', mode: 'development' }) : base
const fuentes = { name: 'comp-fuentes', enforce: 'pre', transform(code, id) { if (id.endsWith('.css') && code.includes('@fontsource/outfit/')) return code.replaceAll("'@fontsource/outfit/", `'${NM}/@fontsource/outfit/`) } }
const conPre = { ...b, plugins: [fuentes, ...(b.plugins || [])] }
export default mergeConfig(conPre, {
  resolve: { alias: [{ find: /^@material\/web\/(.*)$/, replacement: NM + '/@material/web/$1' }] },
  server: { fs: { allow: ['/Users/jesusalonsogalazreyes/Developer/GAINCO/Suite'] } },
})
