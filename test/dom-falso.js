// DOM de mentira, lo justo para correr `candidatura.js` en `node --test` sin navegador: un
// analizador de HTML mínimo (etiquetas, atributos y texto), `querySelector(All)` con selectores
// simples (etiqueta, #id, .clase, [atributo] y [atributo="valor"], separados por espacio),
// foco (`document.activeElement` vuelve a <body> si el elemento enfocado ya no está en la página,
// como en el navegador al reemplazar `innerHTML`) y eventos. No es un navegador: sirve para fijar
// el cableado (qué se pinta, a dónde va el foco, qué se anuncia), no la apariencia.

const VACIOS = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'source', 'wbr'])
const ENTIDADES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }
const decodifica = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTIDADES[m])

export class Nodo {
  constructor(tag, attrs = {}, doc = null) {
    this.tagName = tag.toUpperCase()
    this.attrs = attrs
    this.children = []
    this.parent = null
    this.texto = ''
    this.doc = doc
    this.oyentes = {}
  }
  get dataset() {
    const d = {}
    for (const [k, v] of Object.entries(this.attrs)) if (k.startsWith('data-')) d[k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v
    return d
  }
  get id() {
    return this.attrs.id || ''
  }
  getAttribute(n) {
    return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null
  }
  hasAttribute(n) {
    return Object.prototype.hasOwnProperty.call(this.attrs, n)
  }
  get textContent() {
    return this.tagName === '#TEXT' ? this.texto : this.children.map((c) => c.textContent).join('')
  }
  set textContent(v) {
    this.vacia()
    const t = new Nodo('#text', {}, this.doc)
    t.texto = String(v)
    this.agrega(t)
    if (this.alEscribir) this.alEscribir(String(v))
  }
  set innerHTML(html) {
    this.vacia()
    analiza(String(html), this)
  }
  vacia() {
    for (const c of this.children) c.parent = null
    this.children = []
  }
  agrega(n) {
    n.parent = this
    n.doc = this.doc
    this.children.push(n)
    return n
  }
  contains(n) {
    for (let x = n; x; x = x.parent) if (x === this) return true
    return false
  }
  focus() {
    if (this.doc) this.doc.activo = this
  }
  scrollIntoView() {}
  click() {}
  // Sin layout: la altura la decide la prueba con `pagina.alto(fn)` (0 si no la fija).
  getBoundingClientRect() {
    const h = (this.doc && this.doc.alto && this.doc.alto(this)) || 0
    return { x: 0, y: 0, left: 0, top: 0, width: 0, height: h, right: 0, bottom: h }
  }
  closest(sel) {
    for (let x = this; x && x.tagName !== '#TEXT'; x = x.parent) if (coincide(x, sel)) return x
    return null
  }
  querySelectorAll(sel) {
    const out = []
    const recorre = (n) => {
      for (const c of n.children) {
        if (c.tagName !== '#TEXT' && coincide(c, sel)) out.push(c)
        recorre(c)
      }
    }
    recorre(this)
    return out
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null
  }
  addEventListener(tipo, fn) {
    ;(this.oyentes[tipo] ||= []).push(fn)
  }
  dispara(tipo, ev = {}) {
    for (const fn of this.oyentes[tipo] || []) fn({ type: tipo, target: this, ...ev })
  }
}

function analiza(html, raiz) {
  const pila = [raiz]
  const re = /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g
  let m
  while ((m = re.exec(html))) {
    const arriba = pila[pila.length - 1]
    if (m[1]) {
      const tag = m[1].toUpperCase()
      const i = pila.map((n) => n.tagName).lastIndexOf(tag)
      if (i > 0) pila.length = i
    } else if (m[2]) {
      const attrs = {}
      const ra = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
      let a
      while ((a = ra.exec(m[3] || ''))) attrs[a[1].toLowerCase()] = decodifica(a[2] ?? a[3] ?? a[4] ?? '')
      const n = arriba.agrega(new Nodo(m[2], attrs))
      if (!m[4] && !VACIOS.has(m[2].toLowerCase())) pila.push(n)
    } else if (m[5]) {
      const t = arriba.agrega(new Nodo('#text'))
      t.texto = decodifica(m[5])
    }
  }
}

// Un selector simple: etiqueta, #id, .clase, [atr], [atr="v"]; varios separados por espacio
// (descendiente). Sin comas ni combinadores `>`/`+`.
function simple(n, s) {
  const re = /^[a-z][\w-]*|#[\w-]+|\.[\w-]+|\[([\w-]+)(?:="([^"]*)")?\]/gi
  let m
  let visto = 0
  while ((m = re.exec(s))) {
    visto += m[0].length
    const t = m[0]
    if (t[0] === '#') {
      if (n.attrs.id !== t.slice(1)) return false
    } else if (t[0] === '.') {
      if (!(n.attrs.class || '').split(/\s+/).includes(t.slice(1))) return false
    } else if (t[0] === '[') {
      if (!n.hasAttribute(m[1])) return false
      if (m[2] !== undefined && n.attrs[m[1]] !== m[2]) return false
    } else if (n.tagName !== t.toUpperCase()) return false
  }
  if (visto !== s.length) throw new Error(`Selector no soportado por el DOM de mentira: ${s}`)
  return true
}

function coincide(n, sel) {
  const partes = sel.trim().split(/\s+/)
  if (!simple(n, partes[partes.length - 1])) return false
  let x = n.parent
  for (let i = partes.length - 2; i >= 0; i--) {
    while (x && !(x.tagName !== '#TEXT' && x.attrs && simple(x, partes[i]))) x = x.parent
    if (!x) return false
    x = x.parent
  }
  return true
}

const almacen = () => {
  const mem = new Map()
  return { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), mem }
}

// Página con el cascarón de `index.html` que usa la vista: #app, #archivo y #anuncio.
// `dichos`: cada texto no vacío que llegó a #anuncio (lo que el lector anunciaría).
export function creaPagina({ hash = '', search = '' } = {}) {
  const doc = { activo: null, visibilityState: 'visible', oyentes: {} }
  const html = new Nodo('html', {}, doc)
  const body = html.agrega(new Nodo('body'))
  const app = body.agrega(new Nodo('div', { id: 'app' }))
  const archivo = body.agrega(new Nodo('input', { type: 'file', id: 'archivo' }))
  archivo.value = ''
  archivo.files = null
  const anuncio = body.agrega(new Nodo('div', { id: 'anuncio', 'aria-live': 'polite' }))
  const dichos = []
  anuncio.alEscribir = (t) => {
    if (t) dichos.push(t)
  }
  const document = {
    body,
    get visibilityState() {
      return doc.visibilityState
    },
    get activeElement() {
      return doc.activo && html.contains(doc.activo) ? doc.activo : body
    },
    getElementById: (id) => (html.querySelector(`#${id}`)),
    addEventListener: (t, fn) => (doc.oyentes[t] ||= []).push(fn),
  }
  const oyentes = {}
  const window = {
    scrollY: 0,
    scrollTo(x, y) {
      this.scrollY = y || 0
    },
    matchMedia: () => ({ matches: false }),
    sessionStorage: almacen(),
    localStorage: almacen(),
    addEventListener: (t, fn) => (oyentes[t] ||= []).push(fn),
    dispara: (t, ev = {}) => (oyentes[t] || []).forEach((fn) => fn({ type: t, ...ev })),
  }
  const location = { hash, search, pathname: '/', assign() {} }
  const history = {
    replaceState(_s, _t, url) {
      const u = new URL(url, 'http://x')
      location.hash = u.hash
      location.search = u.search
      location.pathname = u.pathname
    },
  }
  // Globales que leen `candidatura.js`, `almacen.js` y el simulado.
  Object.assign(globalThis, { window, document, location, history, localStorage: window.localStorage })
  // `alto(fn)`: altura de mentira por nodo para `getBoundingClientRect` (el DOM falso no tiene layout).
  const alto = (fn) => {
    doc.alto = fn
  }
  return { window, document, app, archivo, anuncio, dichos, location, alto }
}
