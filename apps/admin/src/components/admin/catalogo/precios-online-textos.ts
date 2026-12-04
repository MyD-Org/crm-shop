// Textos y helpers de presentación del panel de precios online (change `listas-precio-online`,
// rebanada B). Todo texto visible va en español formal de USTED. Vive aparte para poder
// verificarlo con un test (precios-online-textos.test.ts) sin montar componentes.

import type { OrigenCoeficiente } from "@/lib/precios-online-grilla"

/** "A", "A y B", "A, B y C". */
export const enumerar = (xs: string[]): string => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`)

export const TEXTOS = {
  /** Indicador de la grilla: el producto está en una campaña de precios activa. */
  campania: (etiqueta: string) => `En campaña: ${etiqueta}`,
  titulo: "Precios online",
  ayudaGeneral:
    "El precio de cada producto es su costo (sin impuestos) multiplicado por el coeficiente de cada lista. Los precios de las listas de Alegra no intervienen en el cálculo.",
  sinPendientes: "No hay productos pendientes.",
  alertas: {
    sinCosto: "Sin costo",
    sinPrecio: "Sin precio online",
    nuevos: "Nuevos sin revisar",
    retenidos: "Retenidos por variación de costo",
  },
  grilla: {
    buscar: "Buscar por código o nombre",
    marca: "Marca",
    categoria: "Categoría",
    todasCategorias: "Todas las categorías",
    sinCategoria: "Sin categoría",
    estado: "Estado",
    todosEstados: "Todos los estados",
    producto: "Producto",
    costo: "Costo",
    estadoCol: "Estado",
    sinResultados: "No hay productos que coincidan con los filtros indicados.",
    mostrarReferencia: "Mostrar listas de Alegra",
    referenciaTitulo: "Referencia Alegra (solo informativo)",
    referenciaAyuda: "Estos precios se muestran como referencia. No participan del cálculo.",
    anterior: "Anterior",
    siguiente: "Siguiente",
    cargando: "Cargando…",
    errorCarga: "No pudimos cargar los precios online.",
    sinListas: "Todavía no hay listas de precio online. Cree la primera desde la solapa Listas.",
    coeficiente: "Coeficiente",
  },
  estados: {
    ok: "Con precio",
    "sin-costo": "Sin costo",
    "sin-precio": "Sin precio online",
    retenido: "Retenido",
    nuevo: "Nuevo sin revisar",
  } as Record<string, string>,
  origen: {
    general: "General",
    producto: "Ajuste del producto",
    marca: (m: string) => `Marca ${m}`,
    categoria: (n: string, heredado: boolean) => `Categoría ${n}${heredado ? " (heredado)" : ""}`,
  },
  listas: {
    titulo: "Listas de precio online",
    nueva: "Nueva lista",
    editar: "Editar",
    eliminar: "Eliminar",
    activar: "Activar",
    desactivar: "Desactivar",
    marcarReferencia: "Usar como referencia",
    referencia: "Referencia",
    inactiva: "Inactiva",
    nombre: "Nombre",
    coeficiente: "Coeficiente",
    coeficienteAyuda: "Debe ser mayor o igual a 1. Por ejemplo, 1,60 indica costo más 60 %.",
    orden: "Orden",
    guardar: "Revisar cambio",
    cancelar: "Cancelar",
    ajustes: "Ajustes por marca o categoría",
    ajustesAyuda:
      "El ajuste de producto tiene prioridad sobre el de marca, éste sobre el de categoría, y éste sobre el coeficiente general.",
    nuevoAjuste: "Nuevo ajuste",
    ajusteProducto: "Por producto",
    ajusteMarca: "Por marca",
    ajusteCategoria: "Por categoría",
    quitarAjuste: "Quitar",
    sinListas: "Todavía no hay listas de precio online.",
    sinAjustes: "Esta lista no tiene ajustes.",
    umbrales: "Umbrales de control",
    ajustesAvanzados: "Ajustes avanzados",
    umbralConfirmacion: "Confirmación adicional (variación mayor a, en %)",
    umbralRetencion: "Retención de costos de Alegra (variación mayor a, en %)",
    umbralAyuda: "Los umbrales actúan solo cuando la variación los supera.",
    umbralConfirmacionInfo:
      "Si un cambio de coeficiente mueve algún precio más que este porcentaje, se le pide una segunda confirmación antes de aplicar. Sirve para atajar errores de tipeo (por ejemplo, 16 en vez de 1,6).",
    umbralRetencionInfo:
      "Si el costo de un producto cambia en Alegra más que este porcentaje, su precio online no se actualiza solo: queda en Retenidos hasta que usted lo apruebe.",
    masInformacion: "Más información",
    revisarCambio: "Revisar cambio",
    cerrar: "Cerrar",
    confirmarEliminar: (n: string, enlaces = 0) =>
      `¿Desea eliminar la lista ${n}? ${
        enlaces > 0
          ? `También se ${enlaces === 1 ? "quitará su enlace" : `quitarán sus ${enlaces} enlaces`} con listas de Alegra. `
          : ""
      }Se mostrará una vista previa antes de aplicar el cambio.`,
    privada: "Privada",
    privadaCampo: "Lista privada",
    privadaAyuda:
      "Solo la ven los clientes con cuenta corriente cuya lista de Alegra esté enlazada. No puede ser la lista de referencia ni usarse en un medio de pago.",
    hacerPrivada: "Hacer privada",
    hacerPublica: "Hacer pública",
    confirmarPublica: (n: string, enlaces: number) =>
      `¿Desea hacer pública la lista ${n}? ${
        enlaces > 0
          ? `${enlaces === 1 ? "Se quitará su enlace" : `Se quitarán sus ${enlaces} enlaces`} con listas de Alegra. `
          : ""
      }Dejará de ser exclusiva de los clientes con cuenta corriente. Se mostrará una vista previa antes de aplicar el cambio.`,
    enlaces: "Clientes de cuenta corriente",
    enlacesLinea: "Lista de Alegra que identifica a los clientes de cuenta corriente que ven esta lista en la tienda.",
    enlacesAyuda:
      "Los clientes con cuenta corriente cuya lista en Alegra sea una de estas verán los precios de esta lista. Se ofrecen todas las listas de precios de cada cuenta de Alegra.",
    sinEnlaces: "Esta lista privada todavía no está enlazada a ninguna lista de Alegra: ningún cliente la ve.",
    agregarEnlace: "Enlazar lista de Alegra",
    quitarEnlace: "Quitar enlace",
    cuentaAlegra: "Cuenta de Alegra",
    listaAlegra: "Lista de Alegra",
    seleccioneCuenta: "Seleccione la cuenta",
    seleccioneListaAlegra: "Seleccione la lista de Alegra",
    sinListasAlegra: "No hay listas de precios de Alegra disponibles para enlazar.",
    avisoListasAlegra: (cuentas: string[]) =>
      `No se pudieron obtener todas las listas de Alegra de ${cuentas.length === 1 ? "la cuenta" : "las cuentas"} ${cuentas.join(", ")}: de ${cuentas.length === 1 ? "esa cuenta" : "esas cuentas"} solo se muestran las listas de sus clientes ya sincronizados. Inténtelo nuevamente en unos minutos.`,
    contactos: (n: number) => (n === 0 ? "sin clientes" : `${n} cliente${n === 1 ? "" : "s"}`),
    cuentaPrincipal: "Cuenta principal",
  },
  previa: {
    titulo: "Vista previa del cambio",
    volver: "Volver",
    generando: "Generando la vista previa…",
    afectados: "Productos afectados",
    suben: "Precios que suben",
    bajan: "Precios que bajan",
    nuevos: "Precios nuevos",
    quitan: "Precios que se quitan",
    mayorSuba: "Mayor suba",
    mayorBaja: "Mayor baja",
    sinCosto: "Productos sin costo (excluidos del cálculo)",
    muestra: "Muestra de los mayores cambios",
    columnaProducto: "Producto",
    columnaLista: "Lista",
    columnaAntes: "Anterior",
    columnaDespues: "Nuevo",
    columnaVariacion: "Variación",
    sinCambios: "Este cambio no modifica ningún precio.",
    avisoSuperaReferencia: (n: number) =>
      `En ${n} producto${n === 1 ? "" : "s"} una lista queda más cara que la de referencia. Puede aplicar el cambio igualmente.`,
    confirmacionExtra: (umbral: number) =>
      `Este cambio modifica algún precio en más de ${umbral} %. Para aplicarlo, escriba el nombre de la lista.`,
    escribirNombre: "Nombre de la lista",
    aplicar: "Aplicar cambios",
    cancelar: "Cancelar",
    cerrar: "Cerrar",
    aplicando: "Aplicando…",
    aplicado: "Los cambios se aplicaron correctamente.",
    vencida: "La vista previa quedó desactualizada. Genere una nueva.",
    generarOtra: "Generar nueva vista previa",
    errorGenerico: "No pudimos completar la operación. Inténtelo nuevamente.",
  },
  historial: {
    titulo: "Historial de cambios",
    sinCambios: "Todavía no hay cambios registrados.",
    fecha: "Fecha",
    usuario: "Usuario",
    cambio: "Cambio",
    afectados: "Productos afectados",
    revertir: "Revertir",
    revertido: "Revertido",
    errorCarga: "No pudimos cargar el historial.",
    confirmarRevertir: "Revertir este cambio",
  },
  retenidos: {
    titulo: "Cambios de costo retenidos",
    ayuda:
      "Alegra informó un costo que varía más que el umbral permitido. Mientras no lo apruebe, se mantiene el precio vigente.",
    sinRetenidos: "No hay cambios de costo pendientes de aprobación.",
    costoVigente: "Costo vigente",
    costoPropuesto: "Costo propuesto",
    variacion: "Variación",
    sinCostoPropuesto: "Sin costo",
    aprobar: "Aprobar",
    rechazar: "Rechazar",
    seleccion: (n: number) => `${n} seleccionado${n === 1 ? "" : "s"}`,
    confirmarVarios: (accion: string, n: number) => `¿Desea ${accion} ${n} cambios de costo a la vez?`,
    confirmar: "Confirmar",
    cancelar: "Cancelar",
    omitidos: (n: number) =>
      `${n} cambio${n === 1 ? "" : "s"} no se pudo aprobar porque Alegra no informa un costo. Puede rechazarlo.`,
    resuelto: "Los cambios se resolvieron correctamente.",
    errorCarga: "No pudimos cargar los cambios retenidos.",
  },
  ajusteLote: {
    seleccionarPagina: "Seleccionar esta página",
    seleccionarTodos: (n: number) => `Seleccionar los ${n} resultados`,
    seleccionadosTodos: (n: number) => `Se seleccionaron los ${n} resultados.`,
    topeSeleccion: (tope: number, total: number) =>
      `Se seleccionaron los primeros ${tope} de ${total} resultados. Acote la búsqueda para ajustar el resto.`,
    cantidad: (n: number) => `${n} seleccionado${n === 1 ? "" : "s"}`,
    limpiar: "Quitar la selección",
    ajustar: "Ajustar porcentajes",
    seleccionarFila: "Seleccionar producto",
    errorIds: "No pudimos seleccionar los resultados. Inténtelo nuevamente.",
    titulo: "Ajustar porcentajes por producto",
    descripcion: (n: number) =>
      `Los coeficientes que indique se aplicarán a los ${n} productos seleccionados. Valen para la web y para las listas de Alegra con destino.`,
    lista: "Lista",
    coefGeneral: "Coeficiente general",
    nuevoCoef: "Nuevo coeficiente",
    sinCambio: "Vacío = sin cambio",
    quitar: "Volver al porcentaje de la marca",
    ayudaQuitar: "Elimina el ajuste por producto de esta lista; rige el de la marca, la categoría o el general.",
    continuar: "Revisar cambio",
    cancelar: "Cancelar",
    sinNada: "Indique el coeficiente de al menos una lista, o elija quitar el ajuste.",
    coefInvalido: (lista: string) => `El coeficiente de ${lista} debe ser un número de 1 o más, con hasta 4 decimales.`,
    remiteListas: "Para ajustar muchos productos a la vez, selecciónelos en la solapa Productos y use Ajustar porcentajes.",
  },
  fuente: {
    // Matriz «Listas de Alegra por tienda»: lista web × tienda -> lista de Alegra de su cuenta.
    titulo: "Listas de Alegra por tienda",
    ayuda:
      "Indique de qué lista de Alegra de la cuenta de cada tienda toma su precio cada lista web cuando esa tienda usa los precios de Alegra. Vincular no cambia ningún precio publicado.",
    columnaLista: "Lista web",
    columnaTienda: (tienda: string, cuenta: string) => `${tienda} · Alegra ${cuenta}`,
    selectLabel: (lista: string, tienda: string) => `Lista de Alegra de ${tienda} para ${lista}`,
    quitarLabel: (lista: string, tienda: string) => `Quitar la lista de Alegra de ${tienda} para ${lista}`,
    seleccione: "Seleccione una lista de Alegra",
    sinListas: "No hay listas de Alegra disponibles en esta cuenta.",
    sinListasWeb: "Todavía no hay listas web activas para vincular.",
    quitar: "Quitar",
    guardado: "Vínculo guardado.",
    errorCarga: "No se pudieron cargar las listas de Alegra de las tiendas. Inténtelo nuevamente.",
    errorGuardar: "No se pudo guardar el vínculo. Inténtelo nuevamente.",
    avisoListas: (cuentas: string[]) => `No se pudieron leer las listas de Alegra de: ${cuentas.join(", ")}. Inténtelo nuevamente en unos minutos.`,
    modoAlegra: "Usa los precios de Alegra",
    // Sección plegable con el cálculo del CRM.
    calculoTitulo: "Cálculo del CRM (coeficientes y ajustes)",
    calculoUsadoEn: (tiendas: string[]) => `Se usa en: ${tiendas.join(", ")}.`,
    calculoSinUso:
      "Ninguna tienda lo usa: todas venden con los precios de Alegra. Para editar coeficientes o ajustes, vuelva primero una tienda a los precios calculados.",
  },
  // Panel "Fuente de precios por tienda" (precios-desde-listas-alegra, E3).
  fuentePanel: {
    titulo: "Fuente de precios",
    ayuda:
      "Cada tienda vende con los precios calculados por el CRM o con los de las listas de Alegra de su cuenta. El cambio se hace por tienda, con el informe de comparación aprobado.",
    tiendaCuenta: (tienda: string, cuenta: string) => `${tienda} · Alegra ${cuenta}`,
    sinSitio:
      "No se pudo identificar el sitio de esta tienda. Declare la cuenta de Alegra de este sitio en la configuración de los sitios de la tienda online.",
    pasosTitulo: (tienda: string) => `Pasos para usar los precios de Alegra en ${tienda}`,
    pasoVinculadas: (n: number, total: number) => `Listas vinculadas: ${n} de ${total} listas web activas`,
    pasoPreparados: "Precios de Alegra preparados",
    pasoPreparando: (procesados: string, total: string) => `Preparando precios de Alegra… ${procesados} de ${total}`,
    pasoSinPreparar: "Precios de Alegra sin preparar",
    pasoInforme: (aprobado: string | null) => (aprobado ? `Informe de comparación aprobado el ${aprobado}` : "Informe de comparación sin revisar"),
    pasoActivo: (activo: boolean) => (activo ? "Precios de Alegra activos" : "Precios de Alegra sin activar"),
    estadoPaso: { done: "completo", current: "paso actual", pending: "pendiente" },
    vincular: "Vincular listas",
    recordatorioMasivo: "Después de cambiar precios en forma masiva en Alegra, use Traer precios de Alegra ahora.",
    modoCalculo: "Precios calculados por el CRM",
    modoAlegra: "Precios de las listas de Alegra",
    ultimaLectura: (fecha: string) => `Última lectura completa de Alegra: ${fecha}`,
    sinLectura: "Todavía no hay una lectura completa de Alegra.",
    errorCarga: "No se pudo cargar la fuente de precios de las tiendas. Inténtelo nuevamente.",
    // Traer precios
    traer: "Traer precios de Alegra ahora",
    trayendo: "Leyendo Alegra…",
    trayendoPrincipal: (leidos: string, estimado: string | null) =>
      estimado ? `Leyendo Alegra… cuenta principal, ${leidos} de unos ${estimado}` : `Leyendo Alegra… cuenta principal, ${leidos} productos leídos`,
    trayendoCuenta: (cuenta: string, leidos: string | null, estimado: string | null) =>
      leidos === null
        ? `Leyendo Alegra… cuenta ${cuenta}`
        : estimado
          ? `Leyendo Alegra… cuenta ${cuenta}, ${leidos} de unos ${estimado}`
          : `Leyendo Alegra… cuenta ${cuenta}, ${leidos} productos leídos`,
    traerListo: "Lectura terminada. Los precios de Alegra quedaron actualizados.",
    traerParcial: "Lectura terminada, pero incompleta en alguna cuenta: no se dieron de baja productos.",
    traerSigue: "La lectura de Alegra sigue en curso. Vuelva a pulsar el botón para continuar.",
    traerError: "No se pudo completar la lectura de Alegra. Inténtelo nuevamente en unos minutos.",
    sinConexion: "No pudimos conectarnos. Revise su conexión e inténtelo nuevamente: la lectura retoma donde quedó.",
    // Recálculo por tramos de los precios tomados de Alegra (0114)
    preparando: (procesados: string, total: string) => `Preparando precios de Alegra… ${procesados} de ${total}`,
    preparar: "Preparar precios de Alegra",
    prepararListo: "Los precios de Alegra quedaron preparados.",
    prepararSigue: "Los precios de Alegra se siguen preparando. Vuelva a pulsar Preparar precios de Alegra para continuar.",
    prepararError: "No se pudieron preparar los precios de Alegra. Inténtelo nuevamente en unos minutos.",
    informeProvisorio: "Los precios de Alegra de esta tienda todavía se están preparando: este informe es provisorio y no se puede aprobar.",
    // Informe
    verInforme: "Ver informe de comparación",
    informeTitulo: (tienda: string) => `Informe de comparación de ${tienda}`,
    informeAyuda:
      "Compara, por lista, el precio que hoy muestra la tienda con el que tomaría de Alegra. No cambia ningún precio. Revíselo y, si está conforme, apruébelo.",
    generando: "Generando el informe…",
    descargarCsv: "Descargar CSV",
    aprobar: "Aprobar informe",
    aprobado: "Informe aprobado.",
    aprobadoVigente: "Este informe está aprobado.",
    aprobadoVencido: "Hay un informe aprobado anterior, pero los precios cambiaron desde entonces: apruebe este.",
    cerrar: "Cerrar",
    corrida: (fecha: string) => `Basado en la lectura completa de Alegra del ${fecha}.`,
    sinCorrida: "Todavía no hay una lectura completa de Alegra de esta cuenta.",
    mostrandoPrimeros: (n: number, total: number) => `Se muestran ${n} de ${total}. Descargue el CSV para ver todos.`,
    sinHallazgos: "Sin hallazgos.",
    secciones: {
      vinculosFaltantes: "Listas sin lista de Alegra",
      sinReferencia: "Quedarían sin precio de referencia (no comprables)",
      fueraDeCuenta: "Sólo existen en otra cuenta de Alegra: en esta tienda se verán sin stock",
      diferencias: "Diferencias de más de 0,5 % y saltos de escala",
      campanias: "Campañas vigentes sobre el precio nuevo",
      paresAmbiguos: "Productos con más de un ítem en la cuenta (pares ambiguos)",
      ivaDistinto: "Pares con alícuota de IVA distinta",
    },
    resumen: (r: { productos: number; enCuenta: number; fueraDeCuenta: number; diferencias: number; saltos: number }) =>
      `${r.productos} productos publicables: ${r.enCuenta} en la cuenta, ${r.fueraDeCuenta} fuera de la cuenta. ${r.diferencias} diferencias (${r.saltos} saltos de escala).`,
    sinCalcular: (n: number) => `${n} productos todavía no tienen precio tomado de Alegra. Use Traer precios de Alegra ahora.`,
    col: {
      producto: "Producto",
      lista: "Lista",
      mostrado: "Precio actual",
      alegra: "Precio de Alegra",
      diferencia: "Diferencia",
      stock: "Stock en otra cuenta",
      ventas: "Vendidas en esta tienda (90 días)",
      campania: "Campaña",
      items: "Ítems en la cuenta",
      iva: "IVA principal / cuenta",
    },
    sinPrecio: "Sin precio",
    // Modo
    pasarAlegra: "Pasar a precios de Alegra",
    volverCalculo: "Volver a precios calculados",
    confirmarAlegraTitulo: (tienda: string) => `Pasar ${tienda} a precios de Alegra`,
    confirmarAlegraAyuda:
      "La tienda pasará a mostrar y cobrar los precios de las listas de Alegra de esta cuenta, con las campañas vigentes. Puede volver al cálculo en cualquier momento.",
    confirmarCalculoTitulo: (tienda: string) => `Volver ${tienda} al cálculo`,
    confirmarCalculoAyuda: "La tienda volverá a mostrar los precios calculados por el CRM, que se siguieron calculando.",
    retenidos: (n: number) =>
      n === 0
        ? "No hay costos retenidos pendientes."
        : `Hay ${n} costos retenidos pendientes de aprobar: esos productos mantienen el precio anterior hasta que los revise en Retenidos.`,
    revisando: "Revisando los requisitos…",
    faltan: "Para activar falta:",
    listoParaActivar: "La configuración está completa y el informe aprobado sigue vigente.",
    confirmar: "Confirmar",
    cancelar: "Cancelar",
    modoCambiado: (tienda: string, alegra: boolean) =>
      alegra ? `${tienda} ahora vende con los precios de Alegra.` : `${tienda} volvió a los precios calculados por el CRM.`,
    sinAviso: "El cambio quedó guardado, pero no se pudo avisar a la tienda: puede tardar unos minutos en verse.",
    errorModo: "No se pudo cambiar la fuente de precios. Inténtelo nuevamente.",
  },
  tipoCambio: {
    lista_alta: "Lista creada",
    lista_edicion: "Lista modificada",
    lista_baja: "Lista eliminada",
    referencia: "Lista de referencia",
    override_alta: "Ajuste agregado",
    override_edicion: "Ajuste modificado",
    override_baja: "Ajuste quitado",
    ajuste_lote: "Ajuste masivo de productos",
    umbral: "Umbrales",
    condicion: "Lista de un medio de pago",
    mapeo: "Enlace con lista de Alegra",
    revertir: "Reversión",
    costo_aprobado: "Costo aprobado",
    costo_rechazado: "Costo rechazado",
    fuente_vinculo: "Lista de Alegra por tienda",
    fuente_modo: "Fuente de precios de una tienda",
    fuente_informe_aprobado: "Informe de comparación aprobado",
  } as Record<string, string>,
  // CRM por tienda (precios-desde-listas-alegra, E6): de dónde salen los precios de cada tienda.
  fuenteTiendas: {
    titulo: "Precios por tienda",
    // Texto de arriba de Precios online cuando alguna tienda usa los precios de Alegra.
    vendeAlegra: (tienda: string, cuenta: string) => `${tienda} vende con los precios de las listas de Alegra ${cuenta}.`,
    vendeCalculo: (tiendas: string[]) =>
      `${enumerar(tiendas)} ${tiendas.length === 1 ? "vende" : "venden"} con los precios calculados por el CRM (costo × coeficiente).`,
    soloCalculo: (tiendas: string[]) =>
      tiendas.length === 1
        ? `Los coeficientes, ajustes y costos retenidos sólo cambian los precios de ${tiendas[0]}.`
        : `Los coeficientes, ajustes y costos retenidos sólo cambian los precios de: ${tiendas.join(", ")}.`,
    campanias: "Las campañas y los cupones se aplican también sobre esos precios.",
    medios: "Los medios de pago y las cuotas se aplican sobre esos precios.",
    bloqueado:
      "Ninguna tienda usa los precios calculados: todas toman los precios de Alegra. Para editar coeficientes, ajustes o costos retenidos, vuelva primero una tienda al cálculo en Fuente de precios, en la solapa Listas.",
    calculado: "calculado",
    columna: (tienda: string) => `Precio en ${tienda}`,
    columnaAyuda: (cuenta: string) => `Alegra ${cuenta}`,
    listaCalculo: (tiendas: string[]) => `Cálculo: ${tiendas.join(", ")}`,
    fueraDeCuenta: "Sin stock en esta tienda",
    sinReferencia: "Sin precio de referencia",
    sinPrecio: "Sin precio",
    previaNoAfecta: (tiendas: string[]) =>
      tiendas.length === 1
        ? `Este cambio no modifica los precios de ${tiendas[0]}: salen de Alegra.`
        : `Este cambio no modifica los precios de: ${tiendas.join(", ")}. Salen de Alegra.`,
  },
} as const

/** "150.00" -> "$ 150,00". Un valor ausente se muestra como un guion. */
export function fmtPrecio(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return "—"
  const n = typeof valor === "number" ? valor : Number(valor)
  if (!Number.isFinite(n)) return "—"
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 })
}

/** "1.6000" -> "1,6". */
export function fmtCoef(valor: string | null | undefined): string {
  if (!valor) return "—"
  const n = Number(valor)
  if (!Number.isFinite(n)) return "—"
  return n.toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 4 })
}

export function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—"
  const signo = n > 0 ? "+" : ""
  return `${signo}${n.toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} %`
}

export function textoOrigen(o: OrigenCoeficiente): string {
  if (o.tipo === "producto") return TEXTOS.origen.producto
  if (o.tipo === "marca") return TEXTOS.origen.marca(o.marca ?? "")
  if (o.tipo === "categoria") return TEXTOS.origen.categoria(o.categoriaNombre ?? "sin nombre", Boolean(o.heredado))
  return TEXTOS.origen.general
}
