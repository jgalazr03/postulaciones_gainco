---
paths:
  - "apoyo-escolar.html"
  - "src/apoyo-escolar.js"
  - "src/apoyo-escolar.css"
---

# Apoyo escolar (`apoyo-escolar.html`): estructura, decisiones y compatibilidad

El trabajador lo ve como «Apoyo para estudios» (ver `CLAUDE.md` del repo). Cada decisión trae su motivo: antes de revertir una, léelo.

## Estructura

- `apoyo-escolar.html` — markup de todas las vistas + `<template>` para los bloques repetibles (hijo, tarjeta de documentos, renglón de subida)
- `src/apoyo-escolar.js` — máquina de 3 pasos, subida de fotos, acuse y pantalla de regreso
- `src/apoyo-escolar.css` — M3 (ver "Dos sistemas de diseño")

## Decisiones del flujo

- **La solicitud se crea al terminar el paso 2, no al final.** El censo —quién tiene cuántos hijos estudiando— es el dato que RH necesita para dimensionar el apoyo, y los papeles pueden llegar después. Si la creación esperara al último botón, quien se atora subiendo fotos (el escenario más probable con esta población) no quedaría registrado. Por eso el paso 3 no tiene «Regresar»: los datos ya se enviaron.
- **El acuse tiene dos caras y sólo la verde dice «ya no tienes que hacer nada más».** La ámbar nombra al hijo y el documento que falta («de Sofía falta el acta»), nunca un conteo: un número no le dice a nadie qué tiene que hacer. Es la defensa contra que el trabajador crea que ya terminó y luego espere un apoyo que no va a llegar.
- **Pasos numerados siempre visibles** — misma razón: cuesta creer que acabaste cuando la pantalla dice «Paso 2 de 3».
- **Las fotos se comprimen en el navegador antes de subir** (1600 px, JPEG 0.75). Un celular de gama baja saca 7 MB y con la red de una planta esa subida se cae. Si la compresión no mejora el tamaño, se manda el original.
- **Borrador en `localStorage`** mientras captura, y el token guardado después: quien ya se registró desde ese celular vuelve a su trámite, no a uno nuevo.
- **El backend nunca confirma si un número de acceso existe.** Si lo hiciera, el endpoint sería un oráculo para enumerar quién trabaja en GAINCO. El trabajador escribe texto libre y RH concilia después contra la nómina.
- **`mostrarSolicitud()` es la única que decide qué pantalla toca.** Ninguna vista se elige a mano. Antes cada camino —link `?t=`, rescate por folio, fin de una subida— la escogía por su cuenta, y divergieron: una solicitud rechazada con los papeles completos entraba por la rama `completo` y mostraba el acuse verde («ya no tienes que hacer nada más») de un apoyo que no iba a llegar. El orden manda: **lo que RH decidió pesa más que el conteo de papeles** (`rechazada` → `completo` → faltantes).
- **Después de subir un documento, se reevalúa la pantalla, no se repinta un contenedor.** `subirDocumento` deriva su contexto del DOM (`data-docs-lista` = `alta` | `regreso` | `rechazo`), nunca de un id fijo. El bug que lo motivó: repintaba `#docs-lista` siempre, así que quien subía desde la pantalla de regreso repintaba un contenedor oculto y su renglón se quedaba en «Subiendo…» hasta recargar. En `alta` sólo repinta (el trabajador sigue en su flujo y toca «Terminar» él); en los otros dos delega en `mostrarSolicitud()`.
- **El veredicto es por documento, no por solicitud** (backend mig. 178). El papel rechazado se pinta en rojo (`is-rejected`) con el motivo que escribió RH pegado debajo; los aceptados y los que están sólo pendientes de revisión se quedan en verde, para que el trabajador no los vuelva a mandar. Antes el rechazo era de toda la solicitud y tenía que adivinar cuál de sus cuatro archivos rehacer. El chip del hijo distingue tres casos con ese orden de urgencia: **«Revisa N» (rojo) pesa más que «Faltan N» (ámbar), y ambos más que «Completo» (verde)**.
- **`is-missing` (ámbar) sólo al volver, no durante el alta.** En el paso 3 todos los papeles están pendientes por definición; teñir la pantalla entera convertiría el estado normal en alarma. Al volver sí, porque entró justamente a completar.
- **El reenvío es un botón, no un efecto de subir el archivo.** Quien tiene dos hijos sube de a uno y a ratos: sin un aviso deliberado, RH revisaría expedientes a medio corregir y los rechazaría otra vez. El botón se habilita sólo cuando no queda nada en rojo, y esa regla la decide el backend (`puede_reenviar`) con el mismo criterio que aplica al recibir el reenvío — tenerla en dos sitios es garantizar que se separen.
- **El `<input type="file">` va sin `capture`.** Ese atributo abre la cámara directo y deja fuera el carrete, y lo normal aquí es que el acta ya esté en el teléfono (se la mandaron por WhatsApp). Sin él, Android ofrece cámara, galería y archivos.
- **El apoyo es dinero por transferencia** (backend mig. 179, agosto 2026). Fue crédito en papelería hasta que el dueño cambió la decisión, antes de publicar la convocatoria. Si aparece una mención a «vale» o «papelería» en esta página, es un resto: hay que quitarla.
- **La pregunta de la tarjeta bifurca, y quien contesta «no» sigue adelante.** La CLABE sólo se le pide a quien tiene tarjeta Santander otorgada por GAINCO; al resto se le dice explícitamente que termine su registro y que RH lo buscará. Pedirle una CLABE que no tiene lo dejaría atorado, y la de su banco no es la que contabilidad pidió. Nadie queda sin vía de pago por no traer tarjeta.
- **La CLABE no se guarda en el borrador de `localStorage`**, sola entre todos los campos. El resto es «quién soy» y ya vivía ahí; ésta es «dónde está mi dinero», y en planta se presta el celular. Cuesta volver a teclear 18 dígitos en el caso raro de cerrar la pestaña a media captura; guardarla cuesta dejarla en un teléfono que va a pasar por otras manos.
- **El campo de CLABE va sin `maxlength`.** Lo tuvo, y truncaba el pegado: la CLABE se copia de la app del banco con espacios («0141 8065 5043 2109 87» son 22 caracteres), el navegador cortaba a los 18 primeros y se perdían cuatro dígitos sin que nadie lo notara. El recorte lo hace el JS después de quitar los espacios.

## Compatibilidad con teléfonos de gama baja

Es un requisito, no una aspiración: quien llena esto es un trabajador de planta. Lo que fija el piso no es la versión de Android sino la de Chrome, que en Android se actualiza solo por Play Store (un Android 8 de 2017 con Play Services corre Chrome actual).

| Lo que usa la página (apoyo escolar) | Piso |
|---|---|
| `gap` en flexbox (19 usos) | **Chrome 84** ← el más alto |
| `:focus-visible` | Chrome 86 (degrada a sin outline) |
| `?.` / `??` (target `es2020`) | Chrome 80 |
| `createImageBitmap` | Chrome 50, y va dentro de `try/catch` que cae al archivo original |
| `env(safe-area-inset-*)` | degrada a 0 |

Reglas al tocar esta página: **nada de `inset:`** (Chrome 87), `:has()`, `oklch()` ni `@layer`; y `scrollTo({behavior:'instant'})` es Chrome 97 — usar `'auto'`, que hace lo mismo. El presupuesto actual es **~13.2 kB gzip** (CSS + JS propios: 4.45 + 8.78 al 2026-08-31, tras la pantalla de otorgamiento con monto para el pago del miércoles 2-sep); cualquier cosa que lo multiplique tiene que justificarse contra los segundos de pantalla en blanco que cuesta en la red de una planta. Esta cifra **se mide, no se hereda**: decía 9.4 kB cuando el bundle real ya iba en 11.5, porque nadie la volvió a medir tras el repaso de UX. Al tocar la página, correr `npm run build` y actualizarla aquí es parte de «terminado».

**Apoyo escolar no importa `@material/web`.** Se evaluó. Está en modo mantenimiento desde junio de 2024 (Google reasignó a sus ingenieros a Wiz; sin features nuevas, sin M3 Expressive) — mala apuesta para una página pensada para reusarse cada ciclo escolar. Además trae Lit como runtime, y sus custom elements no tienen estilo hasta que el JS los define: en gama baja esa ventana se ve, mientras que hoy el CSS pinta desde el primer frame y un fallo de JS aún deja `<input>` usables. Y no compraría fidelidad que no esté ya: el esquema lo generó el algoritmo oficial de Google y las medidas son las specs M3. Lo que sí faltaba de M3 era *comportamiento* —el state layer al tocar, el ámbar de lo pendiente— y eso se cableó en CSS, sin peso.
