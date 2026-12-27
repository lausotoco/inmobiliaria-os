// lib/captacion/ficha.ts
// Lo que Laura averigua al captar un inmueble y Rafael necesita para contestar solo (18 dic 2026).
// Un solo lugar para las preguntas del formulario (PanelRafael) y para lo que recibe el asistente.
// Se guarda en inmueble_ficha (SQL 24), cerrada al equipo interno: «datos» es lo que Rafael puede
// decir y «privado» es solo para Laura. Un dato vacío no viaja: Rafael dice que lo confirman.

import type { Propiedad } from "@/lib/types";

export type Valores = Record<string, string>;

export type Campo = {
  clave: string;
  pregunta: string;
  tipo: "texto" | "largo" | "si_no" | "numero" | "fecha" | "opciones";
  opciones?: string[];
  ejemplo?: string;
  /** Dónde se guarda: ficha (Rafael lo lee), propiedad (columna que ya existía) o privado (solo Laura). */
  en?: "propiedad" | "privado";
  /** Detalle que solo tiene sentido con cierta respuesta en otro campo. */
  si?: [string, string];
};

export const GRUPOS: { titulo: string; campos: Campo[] }[] = [
  {
    titulo: "El negocio",
    campos: [
      { clave: "motivo_venta", pregunta: "Por qué vende, con la frase que autoriza el dueño", tipo: "largo", ejemplo: "Ej.: La familia se va a vivir a otra ciudad por trabajo" },
      { clave: "precio_ofertas", pregunta: "¿El precio es fijo o escucha ofertas?", tipo: "opciones", opciones: ["Precio fijo", "Escucha ofertas"] },
      { clave: "acepta_credito", pregunta: "¿Se puede pagar con crédito?", tipo: "si_no" },
      { clave: "formas_pago", pregunta: "Qué más recibe", tipo: "texto", ejemplo: "Ej.: Leasing, Fondo Nacional del Ahorro y cesantías" },
      { clave: "permuta", pregunta: "¿Recibe un inmueble o un carro como parte de pago?", tipo: "si_no" },
      { clave: "permuta_detalle", pregunta: "Qué recibe y hasta qué valor", tipo: "texto", ejemplo: "Ej.: Apartamento en Bogotá norte, hasta $400 millones", si: ["permuta", "si"] },
      { clave: "incluye", pregunta: "Qué se queda y qué se lleva", tipo: "largo", ejemplo: "Ej.: Se quedan la estufa, el horno y las cortinas. Los muebles no" },
    ],
  },
  {
    titulo: "Los papeles",
    campos: [
      { clave: "certificado_fecha", pregunta: "Fecha del certificado de tradición que leíste", tipo: "fecha" },
      { clave: "lista_escriturar", pregunta: "¿Está libre para escriturar?", tipo: "si_no" },
      { clave: "hipoteca", pregunta: "¿Tiene hipoteca?", tipo: "si_no" },
      { clave: "hipoteca_detalle", pregunta: "Cómo se resuelve, sin decir cuánto debe", tipo: "texto", ejemplo: "Ej.: Se cancela con la venta", si: ["hipoteca", "si"] },
      { clave: "al_dia", pregunta: "¿Predial y administración al día?", tipo: "si_no" },
      { clave: "predial", pregunta: "Predial de este año (pesos)", tipo: "numero" },
    ],
  },
  {
    titulo: "La entrega",
    campos: [
      { clave: "ocupacion", pregunta: "Quién vive hoy ahí", tipo: "opciones", opciones: ["Desocupada", "Habitada por el propietario", "Arrendada"], en: "propiedad" },
      { clave: "ocupacion_detalle", pregunta: "Hasta cuándo está arrendada", tipo: "texto", ejemplo: "Ej.: El contrato va hasta marzo de 2027", si: ["ocupacion", "Arrendada"] },
      { clave: "entrega", pregunta: "Cuándo se entrega, después de firmar", tipo: "opciones", opciones: ["Inmediata", "30 días", "60 días", "A convenir"], en: "propiedad" },
    ],
  },
  {
    titulo: "La casa o el apartamento",
    campos: [
      { clave: "area_privada", pregunta: "Área privada (m²), según el certificado", tipo: "numero" },
      { clave: "area_lote", pregunta: "Área del lote (m²)", tipo: "numero", en: "propiedad" },
      { clave: "anio_construccion", pregunta: "Año de construcción", tipo: "numero", en: "propiedad" },
      { clave: "remodelaciones", pregunta: "Qué se le ha cambiado y cuándo. Si se amplió, ¿tiene licencia?", tipo: "largo", ejemplo: "Ej.: En 2023 cambiaron cocina y baños. No tiene ampliaciones" },
      { clave: "pisos", pregunta: "Pisos y dónde quedan las habitaciones. En apartamento, qué piso es y si hay ascensor", tipo: "largo", ejemplo: "Ej.: Dos pisos, con una habitación y baño completo en el primero" },
      { clave: "arreglos", pregunta: "Qué habría que arreglar (humedades, goteras, grietas)", tipo: "largo", ejemplo: "Ej.: Hay que pintar el altillo. Lo demás está en buen estado" },
      { clave: "parqueaderos_detalle", pregunta: "Cómo son los parqueaderos y si hay depósito", tipo: "largo", ejemplo: "Ej.: Dos cubiertos, uno al lado del otro. Depósito en el sótano" },
      { clave: "distribucion", pregunta: "Cocina, estudio, cuarto de servicio, zona de ropas y gas", tipo: "largo", ejemplo: "Ej.: Cocina abierta con gas natural, estudio en el primer piso" },
    ],
  },
  {
    titulo: "El conjunto (si es independiente, escribe «No aplica»)",
    campos: [
      { clave: "administracion_incluye", pregunta: "Qué incluye la administración", tipo: "largo", ejemplo: "Ej.: Vigilancia 24 horas, jardines y agua de zonas comunes" },
      { clave: "cuota_extraordinaria", pregunta: "¿Hay cuota extraordinaria? De cuánto y hasta cuándo", tipo: "texto", ejemplo: "Ej.: No hay" },
      { clave: "mascotas", pregunta: "Mascotas, según el reglamento", tipo: "texto", ejemplo: "Ej.: Sí, máximo dos por casa" },
      { clave: "zonas_comunes", pregunta: "Zonas comunes que sí funcionan, y las que se pagan aparte", tipo: "largo", ejemplo: "Ej.: Gimnasio y cancha de tenis. La piscina está en obra" },
    ],
  },
  {
    titulo: "La ubicación y la visita",
    campos: [
      { clave: "cerca", pregunta: "Qué queda cerca, con tiempos comprobados", tipo: "largo", ejemplo: "Ej.: A 8 minutos en carro del parque principal" },
      { clave: "horarios_visita", pregunta: "Qué días y horas se puede mostrar", tipo: "largo", ejemplo: "Ej.: Martes y jueves en la tarde, sábado en la mañana" },
      { clave: "otros", pregunta: "Otras cosas que Rafael puede contar", tipo: "largo", ejemplo: "Ej.: Agua de acueducto, fibra óptica, sol en la mañana" },
    ],
  },
  {
    titulo: "Lo que ya le contestaste a compradores",
    campos: [
      { clave: "respuestas", pregunta: "Se llena cuando le contestas a un comprador desde Telegram y tocas «Mandar y guardar». Rafael lo usa con los demás", tipo: "largo", ejemplo: "Ej.: Si permiten mascotas: sí, máximo dos por apartamento" },
    ],
  },
  {
    titulo: "Sus avisos en portales",
    campos: [
      // Sirve para reconocer el inmueble (lib/asistente/inmuebles.ts): no está en paraRafael, así que no viaja a Claude
      { clave: "avisos", pregunta: "Enlace de cada aviso, uno por línea. Quien escriba desde ahí le llega a Rafael con este inmueble", tipo: "largo", ejemplo: "Ej.: https://www.fincaraiz.com.co/inmueble/123456789" },
    ],
  },
  {
    titulo: "Solo para ti: Rafael no lo recibe",
    campos: [
      { clave: "duenos", pregunta: "A nombre de quién está y si todos firman", tipo: "largo", en: "privado" },
      { clave: "tramites", pregunta: "Embargo, sucesión, patrimonio de familia o afectación. Si no hay, escribe «Ninguno»", tipo: "largo", en: "privado" },
      { clave: "notas", pregunta: "Notas (quién abre, precio mínimo, motivo real)", tipo: "largo", en: "privado" },
    ],
  },
];

export const CAMPOS = GRUPOS.flatMap((g) => g.campos);

/** Cuando un detalle ya no corresponde a la respuesta, no se guarda ni viaja. */
export const aplica = (c: Campo, v: Valores) => !c.si || v[c.si[0]] === c.si[1];

/** «1.071.000», «$ 1'071.000» o «147,5» como número. */
export function aNumero(x: string | undefined): number | null {
  const t = (x ?? "").replace(/[^\d.,]/g, "");
  const miles = /^\d{1,3}([.,]\d{3})+$/.test(t);
  return Number(miles ? t.replace(/[.,]/g, "") : t.replace(",", ".")) || null;
}

const hay = (v: Valores, ...claves: string[]) => claves.every((k) => !!v[k]?.trim());

/** Los 23 datos de la guía de captación: cuáles faltan antes de pautar. */
export function faltantes(v: Valores, p: Pick<Propiedad, "area" | "administracion">): string[] {
  const lista: [string, boolean][] = [
    ["motivo de la venta", hay(v, "motivo_venta")],
    ["precio fijo o escucha ofertas", hay(v, "precio_ofertas")],
    ["si recibe crédito", hay(v, "acepta_credito")],
    ["si recibe inmueble o carro", hay(v, "permuta")],
    ["qué se queda", hay(v, "incluye")],
    ["dueños", hay(v, "duenos")],
    ["libre para escriturar, con la fecha del certificado", hay(v, "lista_escriturar", "certificado_fecha")],
    ["hipoteca", hay(v, "hipoteca")],
    ["trámites pendientes", hay(v, "tramites")],
    ["predial y administración al día", hay(v, "al_dia")],
    ["quién vive hoy ahí", hay(v, "ocupacion")],
    ["cuándo se entrega", hay(v, "entrega")],
    ["área construida (en «Editar»)", !!p.area],
    ["año y remodelaciones", hay(v, "anio_construccion", "remodelaciones")],
    ["pisos y habitaciones", hay(v, "pisos")],
    ["qué hay que arreglar", hay(v, "arreglos")],
    ["parqueaderos y depósito", hay(v, "parqueaderos_detalle")],
    ["distribución", hay(v, "distribucion")],
    ["qué incluye la administración", hay(v, "administracion_incluye")],
    ["mascotas", hay(v, "mascotas")],
    ["zonas comunes", hay(v, "zonas_comunes")],
    ["qué queda cerca", hay(v, "cerca")],
    ["horarios de visita", hay(v, "horarios_visita")],
  ];
  return lista.filter(([, listo]) => !listo).map(([nombre]) => nombre);
}
export const TOTAL_DATOS = 23;

const MESES = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
export function fechaLarga(iso: string | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  return m && MESES[Number(m[2]) - 1] ? `${Number(m[3])} de ${MESES[Number(m[2]) - 1]} de ${m[1]}` : null;
}

/**
 * Lo que Rafael recibe de «datos», con nombres que se explican solos. Nunca recibe «privado».
 * Lo de los papeles solo viaja si hay certificado de tradición leído: la palabra del dueño no alcanza.
 * Una hipoteca o un trámite pendiente sí viaja siempre, porque eso no se esconde.
 */
export function paraRafael(datos: unknown) {
  const v = (datos && typeof datos === "object" ? datos : {}) as Record<string, unknown>;
  const t = (k: string, largo = 400) => {
    const x = v[k];
    return typeof x === "string" && x.trim() ? x.trim().slice(0, largo) : undefined;
  };
  const numero = (k: string) => aNumero(t(k)) ?? undefined;
  const siNo = (k: string) => (v[k] === "si" ? "sí" : v[k] === "no" ? "no" : undefined);
  const con = (a: string | undefined, b: string | undefined) => (a && b ? `${a}. ${b}` : a);
  const certificado = fechaLarga(t("certificado_fecha"));
  const segun = certificado ? `según el certificado de tradición del ${certificado}` : null;
  return {
    motivo_de_la_venta: t("motivo_venta"),
    ofertas: v.precio_ofertas === "Precio fijo" ? "el precio es fijo" : v.precio_ofertas === "Escucha ofertas" ? "se reciben ofertas por escrito después de la visita" : undefined,
    se_puede_pagar_con_credito: siNo("acepta_credito"),
    otras_formas_de_pago: t("formas_pago"),
    recibe_inmueble_o_carro_como_parte_de_pago: con(siNo("permuta"), v.permuta === "si" ? t("permuta_detalle") : undefined),
    que_se_queda_y_que_no: t("incluye"),
    lista_para_escriturar: v.lista_escriturar === "si" && segun ? `sí, ${segun}` : v.lista_escriturar === "no" ? "todavía no: hay un trámite pendiente" : undefined,
    hipoteca: v.hipoteca === "si" ? con("sí", t("hipoteca_detalle")) : v.hipoteca === "no" && segun ? `no, ${segun}` : undefined,
    predial_y_administracion_al_dia: siNo("al_dia"),
    predial_de_este_ano: numero("predial"),
    arrendada_hasta: t("ocupacion_detalle"),
    area_privada_m2: numero("area_privada"),
    remodelaciones: t("remodelaciones"),
    pisos_y_habitaciones: t("pisos"),
    por_arreglar: t("arreglos"),
    parqueaderos_y_deposito: t("parqueaderos_detalle"),
    distribucion: t("distribucion"),
    administracion_incluye: t("administracion_incluye"),
    cuota_extraordinaria: t("cuota_extraordinaria"),
    mascotas: t("mascotas"),
    zonas_comunes_que_funcionan: t("zonas_comunes"),
    que_queda_cerca: t("cerca"),
    horarios_de_visita: t("horarios_visita"),
    otros_datos: t("otros", 1000),
    respuestas_ya_confirmadas: t("respuestas", 2500),
  };
}

/**
 * Las casillas que ven los agentes («Negociable», «Acepta crédito»…) salen de las mismas respuestas.
 * Lo que está sin confirmar no se toca.
 */
export function paraAgentes(v: Valores): Partial<Propiedad> {
  const r: Partial<Propiedad> = {};
  if (v.precio_ofertas) r.precio_negociable = v.precio_ofertas === "Escucha ofertas";
  if (v.acepta_credito) r.acepta_credito = v.acepta_credito === "si";
  if (v.permuta) r.acepta_permuta = v.permuta === "si";
  if (v.lista_escriturar === "no" || v.hipoteca === "si") r.libre_gravamenes = false;
  else if (v.lista_escriturar === "si" && v.hipoteca === "no" && v.certificado_fecha) r.libre_gravamenes = true;
  return r;
}
