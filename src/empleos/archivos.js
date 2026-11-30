// Prepara un archivo para subir. Las fotos se reducen a JPEG en el teléfono (lado mayor
// 2000 px, calidad 0.8): un Android de gama baja saca fotos de 5–8 MB y por la red de una
// planta esa subida se cae. Los PDF van tal cual. Tope del servidor: 10 MB.

export const MAX_BYTES = 10 * 1024 * 1024
const LADO = 2000
const CALIDAD = 0.8
const TIPOS_IMAGEN = ['image/jpeg', 'image/png', 'image/webp']

export class ErrorArchivo extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

export const esPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')

// Medidas con <img>: el navegador lee el encabezado sin decodificar la foto entera.
function dimensiones(file) {
  return new Promise((resolve) => {
    let url
    try {
      url = URL.createObjectURL(file)
    } catch {
      resolve(null)
      return
    }
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img.naturalWidth && img.naturalHeight ? { w: img.naturalWidth, h: img.naturalHeight } : null)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    img.src = url
  })
}

async function decodifica(file) {
  if (typeof createImageBitmap === 'function') {
    // Una foto de 50 MP decodificada completa son ~200 MB de memoria y en gama baja la pestaña
    // se cae. Se pide el bitmap ya reducido; con un solo lado el otro se escala proporcional,
    // así la proporción sale bien aunque el navegador aplique la orientación EXIF antes o después.
    const dim = await dimensiones(file)
    if (dim && Math.max(dim.w, dim.h) > LADO) {
      const lado = dim.w >= dim.h ? { resizeWidth: LADO } : { resizeHeight: LADO }
      try {
        return await createImageBitmap(file, { imageOrientation: 'from-image', resizeQuality: 'medium', ...lado })
      } catch {
        /* navegador sin opciones de tamaño: sigue el camino de siempre */
      }
    }
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      try {
        return await createImageBitmap(file)
      } catch {
        /* cae a <img> */
      }
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('no se pudo leer'))
    }
    img.src = url
  })
}

async function reduce(file) {
  const img = await decodifica(file)
  const w = img.width || img.naturalWidth
  const h = img.height || img.naturalHeight
  const escala = Math.min(1, LADO / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * escala))
  canvas.height = Math.max(1, Math.round(h * escala))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff' // un PNG con transparencia no debe salir negro en JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  if (typeof img.close === 'function') img.close()
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', CALIDAD))
  canvas.width = canvas.height = 0
  return blob
}

/** Devuelve `{ blob, nombre, esPdf }` o lanza ErrorArchivo('MUY_GRANDE' | 'NO_SE_LEE' | 'TIPO'). */
export async function preparaArchivo(file) {
  if (esPdf(file)) {
    if (file.size > MAX_BYTES) throw new ErrorArchivo('MUY_GRANDE')
    // Algunos gestores de archivos de Android entregan el PDF sin tipo: se mandaría como
    // `application/octet-stream` y el servidor lo rechazaría como «no es PDF».
    const blob = file.type ? file : new Blob([file], { type: 'application/pdf' })
    return { blob, nombre: file.name || 'documento.pdf', esPdf: true }
  }
  let blob = null
  try {
    blob = await reduce(file)
  } catch {
    blob = null
  }
  if (!blob || (TIPOS_IMAGEN.includes(file.type) && file.size <= blob.size)) {
    // Sin compresión posible (o no mejora): se manda el original si el servidor lo acepta.
    if (!TIPOS_IMAGEN.includes(file.type)) throw new ErrorArchivo(blob ? 'TIPO' : 'NO_SE_LEE')
    if (file.size > MAX_BYTES) throw new ErrorArchivo('MUY_GRANDE')
    return { blob: file, nombre: file.name || 'foto.jpg', esPdf: false }
  }
  if (blob.size > MAX_BYTES) throw new ErrorArchivo('MUY_GRANDE')
  return { blob, nombre: 'foto.jpg', esPdf: false }
}
