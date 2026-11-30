// Formatos para pantalla. Las fechas de negocio llegan del servidor como 'YYYY-MM-DD'
// y se leen por partes: `new Date('2026-11-30')` es medianoche UTC y en México pinta el
// día anterior.

export const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export function fechaLarga(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  if (!m) return ''
  const mes = MESES[Number(m[2]) - 1]
  if (!mes) return ''
  return `${Number(m[3])} de ${mes} de ${m[1]}`
}

const fmtPesos = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2, minimumFractionDigits: 0 })
export function pesos(n) {
  const v = Number(n)
  if (n === null || n === undefined || n === '' || !Number.isFinite(v)) return ''
  const entero = Math.round(v * 100) % 100 === 0
  return '$' + (entero ? fmtPesos.format(Math.round(v)) : v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
}

export const PERIODO = { semana: 'a la semana', quincena: 'a la quincena', mes: 'al mes' }
export const EN_PERIODO = { semana: 'en la semana', quincena: 'en la quincena', mes: 'en el mes' }

/**
 * Deja sólo 10 dígitos: quita espacios, guiones, el +52 / +521 si lo pegaron y los prefijos
 * de marcación viejos (044, 045, 01, 1) que mucha gente sigue escribiendo. Sólo se quita el
 * prefijo cuando sobran exactamente esos dígitos.
 */
export function limpiaTelefono(valor) {
  let d = String(valor || '').replace(/\D/g, '')
  if (d.length === 13 && (d.startsWith('521') || d.startsWith('044') || d.startsWith('045'))) d = d.slice(3)
  else if (d.length === 12 && (d.startsWith('52') || d.startsWith('01'))) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  return d
}

/**
 * Lo mismo que rechazaría el servidor (libphonenumber, celular de México): 10 dígitos y sin
 * 0 ni 1 al frente (ninguna clave de larga distancia empieza así). Devuelve el mensaje o null.
 */
export function problemaTelefono(valor) {
  const t = limpiaTelefono(valor)
  if (t.length !== 10) return 'Escribe tu teléfono de 10 dígitos.'
  if (/^[01]/.test(t)) return 'Revisa tu número: un celular de México no empieza con 0 ni con 1.'
  return null
}

export function telefonoBonito(d) {
  const t = limpiaTelefono(d)
  if (t.length !== 10) return t
  // Espacios que no parten: el número nunca se corta en dos renglones.
  return `${t.slice(0, 2)}\u00a0${t.slice(2, 6)}\u00a0${t.slice(6)}`
}

/** Fecha válida del calendario (rechaza 31 de febrero). Sólo aritmética, sin zona horaria. */
export function fechaValida(dia, mes, anio) {
  const d = Number(dia), m = Number(mes), a = Number(anio)
  if (!d || !m || !a) return false
  const bisiesto = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0
  const dias = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
  return d >= 1 && d <= dias
}

export const fechaIso = (dia, mes, anio) =>
  `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`

/**
 * Edad aproximada sólo para anticipar el mensaje en pantalla. La regla real (18 años)
 * la decide el servidor con su fecha de México.
 */
export function edadAproximada(dia, mes, anio) {
  const hoy = new Date()
  let e = hoy.getFullYear() - Number(anio)
  const m = hoy.getMonth() + 1
  if (m < Number(mes) || (m === Number(mes) && hoy.getDate() < Number(dia))) e--
  return e
}

// El servidor manda el valor del CHECK de `vacantes.turno`; aquí se vuelve texto.
const TURNOS = { '1er_turno': '1er turno', '2do_turno': '2do turno', '3er_turno': '3er turno', rolado: 'Rolado', mixto: 'Mixto' }
export function turnoTexto(t) {
  if (!t) return ''
  return TURNOS[t] || String(t).replace(/_/g, ' ')
}
