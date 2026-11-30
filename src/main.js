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

arranca()
