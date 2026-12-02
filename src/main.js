// Entrada de index.html (empleos.gainco.mx): página pública de postulación.
// Sólo se importan los componentes de @material/web que se usan; cada import registra
// su custom element antes de pintar la primera pantalla (sin destello sin estilo).
import '@material/web/button/filled-button.js'
import '@material/web/button/filled-tonal-button.js'
import '@material/web/button/text-button.js'
import '@material/web/iconbutton/icon-button.js'
import '@material/web/textfield/outlined-text-field.js'
import '@material/web/select/outlined-select.js'
import '@material/web/select/select-option.js'
import '@material/web/checkbox/checkbox.js'
import '@material/web/radio/radio.js'
import '@material/web/progress/linear-progress.js'
import '@material/web/progress/circular-progress.js'
import '@material/web/ripple/ripple.js'

import './empleos/empleos.css'
import { arranca } from './empleos/app.js'
import { esEnlaceDocumentos, arrancaCandidatura, candidaturaPerdida, muestraCandidaturaPerdida, recuperaCandidatura } from './empleos/candidatura.js'

// `/d/<token>` (alternativa al fragmento, CONTRATO-VISTA-CANDIDATURA-E3.md): el token pasa al
// fragmento ANTES de pedir nada y la dirección queda en `/`; de ahí sigue igual que `#d=`.
const rutaD = /^\/d\/([^/]+)\/?$/.exec(location.pathname)
if (rutaD) history.replaceState(null, '', '/' + location.search + '#d=' + rutaD[1])

// `#d=<token>`: enlace de documentos de una candidatura de Reclutamiento. Esa vista arranca EN
// LUGAR de la postulación: no lee ni toca el borrador ni el token de postulación del teléfono.
if (esEnlaceDocumentos()) arrancaCandidatura()
else if (recuperaCandidatura()) {
  // Android recargó al abrir la cámara: la vista siguió con el token de la marca.
} else if (candidaturaPerdida()) muestraCandidaturaPerdida(() => arranca())
else arranca()

// Si el enlace se abre en una pestaña donde el sitio ya corre (sólo cambia el fragmento), no
// hay carga nueva: se recarga para que la vista arranque limpia, sin el estado de la postulación.
window.addEventListener('hashchange', () => {
  if (esEnlaceDocumentos()) location.reload()
})
