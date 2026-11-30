// Íconos de puesto: un archivo por clave en esta carpeta (soldador.svg, electrico.svg, …).
//
// Para cambiar un ícono basta con reemplazar el archivo, o dejar otro con la misma
// clave y extensión .png/.webp (si hay dos con la misma clave, gana el PNG/WebP, que
// es lo que se entrega al cambiar los provisionales). Para un puesto nuevo, agregar
// el archivo y, si su nombre no se deduce del puesto, una regla en PALABRAS.
// No hace falta tocar nada más: Vite recoge los archivos al compilar.

const archivos = import.meta.glob('./*.{svg,png,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
})

const PREFERENCIA = { png: 0, webp: 1, svg: 2 }
const ICONOS = {}
const orden = {}
for (const [ruta, url] of Object.entries(archivos)) {
  const m = ruta.match(/\.\/([a-z0-9_-]+)\.(svg|png|webp)$/i)
  if (!m) continue
  const clave = m[1].toLowerCase()
  const peso = PREFERENCIA[m[2].toLowerCase()]
  if (orden[clave] === undefined || peso < orden[clave]) {
    ICONOS[clave] = url
    orden[clave] = peso
  }
}

// Cuando la vacante no trae `icono`, se deduce del puesto (sin tildes ni mayúsculas).
const PALABRAS = [
  ['sold', 'soldador'],
  // De lo más específico a lo más general: «electromecánico» y «electrónico» antes
  // que «eléctrico»; «supervisor de seguridad» antes que «supervisor».
  ['electromec', 'electromecanico'],
  ['electron', 'electronico'],
  ['electr', 'electrico'],
  ['seguridad', 'supervisor_seguridad'],
  ['dibuj', 'dibujante'],
  ['automat', 'automatizacion'],
  ['practic', 'practicante'],
  ['administr', 'administrativo'],
  ['mecan', 'mecanico'],
  ['paile', 'pailero'],
  ['supervis', 'supervisor'],
  ['ayudante', 'ayudante'],
  ['general', 'ayudante'],
  ['operador', 'ayudante'],
]

const normaliza = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

export function iconoDePuesto(icono, puesto) {
  const clave = normaliza(icono).trim()
  if (clave && ICONOS[clave]) return ICONOS[clave]
  const p = normaliza(puesto)
  for (const [palabra, k] of PALABRAS) {
    if (p.includes(palabra) && ICONOS[k]) return ICONOS[k]
  }
  return ICONOS.otro
}
