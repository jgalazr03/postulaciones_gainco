// Vacantes del servidor simulado (VITE_EMPLEOS_MOCK=1). En un archivo aparte, sin nada del
// navegador, porque las leen dos: `mock.js` (el `GET /vacantes` simulado) y `vite.config.js`, que en
// el build simulado las copia a `dist/config.json` para que `server.js` sirva `/vacante/<slug>`
// con sus metadatos igual que contra la API real. Nunca entra al build de producción.

export const VACANTES = [
  {
    id: '6f1c2a10-0000-4000-8000-000000000001', puesto: 'Soldador', titulo: 'Soldador', ciudad: 'Monterrey', planta: 'NEMAK',
    turno: 'rolado', horario: 'Turnos de 8 horas, de lunes a sábado',
    sueldo_semanal_neto: 4080, sueldo_desde: false, bono_transporte: 300, bono_transporte_condicion: 'Si no faltas en la semana',
    bono_asistencia: 400, bono_asistencia_condicion: 'Si llegas puntual toda la semana', bonos_periodo: 'semana',
    requisitos: ['1 año o más soldando con microalambre (MIG)', 'Saber leer un plano sencillo', 'Poder rolar turnos'],
    requiere_probeta: true, icono: 'soldador', vigente_al: '2026-11-30',
  },
  {
    id: '93b0e4c1-5d2a-4f7e-9c11-2b8d0a6f0002', puesto: 'Ayudante General', titulo: 'Ayudante General', ciudad: 'Saltillo', planta: null,
    turno: '2do_turno', horario: '15:00 a 23:00, de lunes a sábado',
    sueldo_semanal_neto: 2640.5, sueldo_desde: false, bono_transporte: 250, bono_transporte_condicion: null,
    bono_asistencia: null, bono_asistencia_condicion: null, bonos_periodo: 'semana',
    requisitos: ['No se necesita experiencia', 'Ganas de aprender y de trabajar en equipo'],
    requiere_probeta: false, icono: null, vigente_al: '2026-11-28',
  },
  {
    // Adenda 2: vacante sólo del sitio, sueldo «desde», sin turno ni bono de asistencia.
    id: 'a06e87d2-7c3b-4e19-8a54-d1f0b2c90003', puesto: 'Pailero', titulo: 'Pailero', ciudad: 'Saltillo', planta: 'Tupy',
    turno: null, horario: 'Lunes a viernes, de 7:00 a 19:00. Con disponibilidad para trabajar también el domingo en el mismo horario.',
    sueldo_semanal_neto: 5400, sueldo_desde: true, bono_transporte: 300, bono_transporte_condicion: 'Si no faltas en la semana',
    bono_asistencia: null, bono_asistencia_condicion: null, bonos_periodo: 'semana',
    requisitos: [
      'Experiencia comprobable de al menos 2 años como pailero en planta industrial o taller de estructuras metálicas',
      'Saber interpretar planos de fabricación y hacer trazo, corte y armado de piezas de placa y perfil',
      'Manejo de equipo de oxicorte, esmeriladora, taladro de banco y herramienta de medición (flexómetro, escuadra, nivel)',
      'Conocimientos básicos de soldadura con microalambre (MIG) o electrodo para puntear y armar',
      'Disponibilidad para trabajar de lunes a viernes de 7:00 a 19:00 y también en domingo cuando se requiera',
      'Contar con secundaria terminada y documentos en regla para tu contratación (INE, CURP, NSS y comprobante de domicilio)',
    ],
    requiere_probeta: true, icono: 'pailero', vigente_al: '2026-11-30',
  },
]
