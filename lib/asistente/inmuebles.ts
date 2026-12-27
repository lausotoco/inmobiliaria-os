// Los inmuebles captados por KYRELO, para que el asistente de WhatsApp atienda a quien pregunta
// por uno en particular (18 dic 2026).
// Cada anuncio de Meta lleva la referencia del inmueble («SAB-076») en el mensaje con el que la
// persona escribe, en el título o en la pregunta del formulario. Con esa referencia el asistente
// abre la ficha de Captaciones y contesta con sus datos. Si no hay referencia, lo reconoce por el
// enlace de su aviso en un portal, por el nombre del conjunto o pregunta cuál es.
// A Claude solo le llega lo que arma fichaPublica: los datos públicos y lo que Laura llenó en «Datos
// para Rafael» (inmueble_ficha.datos). Nunca la dirección, el propietario, el margen de negociación,
// las notas jurídicas, la matrícula ni la columna «privado».

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Propiedad } from "@/lib/types";
import { paraRafael } from "@/lib/captacion/ficha";
import { codigoSabana } from "@/lib/utils";

const SITIO = "https://kyrelocorp.com";

/** avisos: los enlaces de sus anuncios en portales, uno por línea. Sirven para reconocerlo; a Claude no le llegan. */
export type Inmueble = Propiedad & { ref: string; avisos?: string | null };

/** Lo que Meta cuenta del anuncio que trajo a la persona. */
export type Anuncio = { headline?: string; body?: string; source_id?: string; source_url?: string; welcome_message?: { text?: string } };

/** «SAB-076», «sab 76» o «SAB076» en cualquier texto. Devuelve la referencia como se ve en la plataforma. */
export function referenciaEn(texto: string | null | undefined): string | null {
  const n = /\bSAB[\s\-–_.#]{0,3}(\d{1,4})(?!\d)/i.exec(texto ?? "")?.[1];
  return n ? codigoSabana(Number(n)) : null;
}

export async function inmueblesKyrelo(admin: SupabaseClient): Promise<Inmueble[]> {
  const [{ data }, { data: fichas }] = await Promise.all([
    admin.from("propiedades").select("*").eq("es_captacion", true),
    admin.from("inmueble_ficha").select("propiedad_id, avisos:datos->>avisos"),
  ]);
  const avisos = new Map(((fichas ?? []) as unknown as { propiedad_id: string; avisos: string | null }[]).map((f) => [f.propiedad_id, f.avisos]));
  return ((data ?? []) as Propiedad[]).filter((p) => p.consecutivo !== null).map((p) => ({ ...p, ref: codigoSabana(p.consecutivo), avisos: avisos.get(p.id) ?? null }));
}

// ── Avisos en portales (27 dic 2026) ──
// Quien escribe desde Fincaraíz trae el código y el enlace del aviso, no la referencia de KYRELO:
// «Estoy interesado en su inmueble 194688661 que vi por https://www.fincaraiz.com.co/inmueble/194688661».
// Laura guarda ese enlace en el inmueble, desde el panel o por Telegram, y el código basta para saber cuál es.

/** El primer enlace de un portal que haya en un texto, sin lo que va después de «?», con su código. */
export function avisoEn(texto: string | null | undefined): { enlace: string; codigo: string } | null {
  for (const linea of (texto ?? "").split(/\s+/)) {
    const enlace = ENLACE_PORTAL.exec(linea)?.[0].replace(/[).,;:!»"']+$/, "").slice(0, 300);
    const codigo = enlace?.match(/\d{6,}/g)?.pop();
    if (enlace && codigo) return { enlace: /^https?:/i.test(enlace) ? enlace : `https://${enlace}`, codigo };
  }
  return null;
}
const ENLACE_PORTAL = /(?:https?:\/\/|(?<![\w./@-]))(?:[\w-]+\.)*(?:fincaraiz|metrocuadrado|ciencuadras|mercadolibre|properati)\.com(?:\.co)?\/[^\s?#<>]*/i;

const codigosDe = (p: Inmueble) =>
  new Set([...(p.avisos ?? "").split(/\s+/), p.url_original, p.codigo].flatMap((x) => (x ?? "").split(/[?#]/)[0].match(/\d{6,}/g)?.pop() ?? []));

/** El inmueble cuyo aviso nombra la persona, por el enlace o por el código solo. */
export function porAviso(texto: string, todos: Inmueble[]): string | null {
  const numeros = texto.match(/\d{6,}/g);
  if (!numeros) return null;
  const hallados = todos.filter((p) => {
    const suyos = codigosDe(p);
    return numeros.some((n) => suyos.has(n));
  });
  return hallados.length === 1 ? hallados[0].ref : null;
}

/** Guarda el enlace de un aviso en su inmueble. Devuelve lo que se le contesta a Laura. */
export async function enlazarAviso(admin: SupabaseClient, ref: string, texto: string): Promise<{ ok: boolean; mensaje: string; codigo?: string }> {
  const aviso = avisoEn(texto);
  if (!aviso) return { ok: false, mensaje: "No pude leer el código de ese enlace. Ábrelo en el portal, copia la dirección completa y mándamela otra vez." };
  const todos = await inmueblesKyrelo(admin);
  const p = todos.find((x) => x.ref === ref);
  if (!p) return { ok: false, mensaje: `No encontré ${ref} en tus captaciones.` };
  const cual = `${p.ref} · ${p.titulo ?? "Inmueble"}`;
  const dueno = porAviso(aviso.codigo, todos);
  if (dueno === ref) return { ok: true, codigo: aviso.codigo, mensaje: `Ese aviso ya estaba en ${cual}. Rafael lo reconoce.` };
  if (dueno) return { ok: false, mensaje: `Ese aviso ya está en ${dueno}. Si es de ${ref}, bórralo primero en «Datos para Rafael» de ${dueno}.` };
  const { data: ficha, error } = await admin.from("inmueble_ficha").select("datos").eq("propiedad_id", p.id).maybeSingle();
  if (error) return { ok: false, mensaje: "No pude leer la ficha. No cambié nada; intenta de nuevo." }; // sin leerla, guardar borraría lo que tiene
  const datos = { ...((ficha?.datos as Record<string, unknown>) ?? {}), avisos: [p.avisos?.trim(), aviso.enlace].filter(Boolean).join("\n") };
  const { data: guardado } = await admin
    .from("inmueble_ficha")
    .upsert({ propiedad_id: p.id, datos, actualizado_en: new Date().toISOString() })
    .select("propiedad_id");
  if (!guardado?.length) return { ok: false, mensaje: "No se pudo guardar. Intenta de nuevo." };
  return { ok: true, codigo: aviso.codigo, mensaje: `Listo. El aviso ${aviso.codigo} es ${cual}. Desde ahora Rafael lo reconoce.${disponible(p) ? "" : " Ojo: en KYRELO no está disponible, así que Rafael dirá que ya no lo está."}` };
}

/** Lo que Laura le contestó a un comprador queda en la ficha, para que Rafael lo sepa con los demás. */
export async function guardarRespuesta(admin: SupabaseClient, ref: string, pregunta: string, respuesta: string): Promise<boolean> {
  const p = (await inmueblesKyrelo(admin)).find((x) => x.ref === ref);
  if (!p) return false;
  const { data: ficha, error } = await admin.from("inmueble_ficha").select("datos").eq("propiedad_id", p.id).maybeSingle();
  if (error) return false; // sin leerla, guardar borraría lo que tiene
  const datos = (ficha?.datos as Record<string, unknown>) ?? {};
  const linea = `${pregunta}: ${respuesta}`.replace(/\s+/g, " ").slice(0, 500);
  const respuestas = [typeof datos.respuestas === "string" ? datos.respuestas.trim() : "", linea].filter(Boolean).join("\n");
  const { data } = await admin.from("inmueble_ficha").upsert({ propiedad_id: p.id, datos: { ...datos, respuestas }, actualizado_en: new Date().toISOString() }).select("propiedad_id");
  return !!data?.length;
}

/** Los que Laura puede escoger cuando manda un enlace sin decir de cuál es. */
export const paraEscoger = (todos: Inmueble[]) => todos.filter(disponible).slice(0, 8);

const disponible = (p: Inmueble) => p.estado === "disponible";
/** Los que se pueden nombrar sin que la persona traiga la referencia. */
export const enVitrina = (todos: Inmueble[]) => todos.filter((p) => p.publicada_web && disponible(p));

export const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Palabras de un título que no distinguen un inmueble de otro
const COMUNES = new Set(
  "casa casas apartamento apartaestudio apto lote finca campestre conjunto condominio cerrado cerrada club residencial reserva venta nueva nuevo hermosa amplia moderna jardin piscina estudio terraza vista garaje parqueadero chia cajica cota sopo tenjo tabio bogota norte sabana cundinamarca colombia centro vereda barrio sector para con del los las"
    .split(" ")
);

const limpia = (x: string) => sinTildes(x).replace(/[^a-z0-9]/g, "");

/**
 * El nombre propio del inmueble: «Casa en Pradera Reservado» → «pradera». Sale del conjunto, de las
 * palabras con mayúscula del título o, si el título va en minúscula, de las que también están en el barrio.
 */
function nombrePropio(p: Inmueble): string | null {
  const titulo = (p.titulo ?? "").split(/\s+/).slice(1);
  const barrio = new Set((p.barrio ?? "").split(/\s+/).map(limpia));
  const candidatas = [...(p.conjunto ?? "").split(/\s+/), ...titulo.filter((x) => /^[A-ZÁÉÍÓÚÑ]/.test(x) || barrio.has(limpia(x)))];
  return candidatas.map(limpia).find((x) => x.length >= 5 && !COMUNES.has(x)) ?? null;
}

/** Busca por nombre. Solo vale si apunta a un único inmueble. */
function porNombre(texto: string, vitrina: Inmueble[]): string | null {
  const palabras = new Set(sinTildes(texto).split(/[^a-z0-9]+/));
  const hallados = vitrina.filter((p) => {
    const n = nombrePropio(p);
    return !!n && palabras.has(n);
  });
  return hallados.length === 1 ? hallados[0].ref : null;
}

// ── Sin referencia: la gente escribe con sus palabras (19 dic 2026) ──
// «Hola, estoy interesada en el apartamento en Cajicá». Todo se compara sin tildes y en minúscula.
const APTO = "(?:apar\\w{0,2}t\\w{0,2}m\\w{3,}|apartaestudios?|aptos?)"; // también mal escrito: «aparatmento»
const COSA = `(?:casas?|${APTO}|inmuebles?|propiedad(?:es)?|viviendas?)`;
const ESE = "(?:el|la|los|las|ese|esa|este|esta|su|al|del)";
const PORTAL = "(?:finca ?raiz|metro ?cuadrado|cien ?cuadras)";
const r = (x: string) => new RegExp(x);

/** Le interesa uno en concreto. Vale aunque en el mismo mensaje cuente que vende el suyo. */
const QUIERE_ESE = r(`\\bintere[sz]\\w*(?:(?!vend|arrend|public|consign|video|reel).){0,40}\\b(?:${ESE}|tu) (?:\\w+ )?${COSA}\\b`);
/** Ofrece el suyo, o pide videos y publicidad: eso lo contesta Laura. */
const OFRECE = [
  r(`\\b(?:vend|arriend|arrend|public|ofre|consign|permut|avalu|promo)\\w* (?:\\w+ ){0,3}?(?:mi|mis|nuestr[oa]s?)\\b`),
  r(`\\b(?:vender|vendo|vendemos|arrendar|arriendo|publicar|ofrecer|ofrezco|consignar) (?:un|una|el|la)\\b.{0,15}${COSA}`),
  r(`\\b(?:tengo|tenemos|soy (?:el |la )?(?:duen|propietari)\\w*(?: de)?) (?:un|una|mi|nuestr\\w+|dos|varios|varias)? ?${COSA}`),
  /\b(?:videos?|reels?)\b.{0,30}\b(?:mi|mis|nuestr\w+|inmuebles|propiedades)\b|\b(?:publicidad|marketing|pauta|reels?)\b/,
  r(`\\b(?:soy|somos|habla|hablas con|te saluda|asesor\\w*)\\b.{0,40}${PORTAL}|${PORTAL}.{0,60}\\b(?:plan|paquete|factura|renova\\w*)\\b`),
];
const PREGUNTA = [
  r(`\\bintere[sz]\\w*.{0,50}\\b${COSA}\\b`),
  r(`\\b(?:informacion|info|detalles|datos|fotos|precio|valor|costo|ubicacion)\\b.{0,12}\\b(?:de|del|sobre|por)\\b.{0,12}\\b${COSA}\\b(?! de (?:mi|tu))`),
  r(`\\b${COSA}\\b.{0,60}(?:\\bdisponibles?\\b|\\b(?:en|a la) venta\\b|\\bcuanto (?:vale|cuesta|piden|es|sale)|\\bque (?:(?:esta\\w*|tienen?|tienes) (?:en venta|a la venta|vendiendo|publicad\\w+)|public\\w+|anunci\\w+|ofrecen?|venden?|vi|vimos)\\b)`),
  r(`\\b(?:ver|visitar|conocer) (?:${ESE}|un|una) (?:\\w+ )?${COSA}\\b`),
  r(`\\b(?:visita|cita)\\b.{0,25}\\b${COSA}\\b`),
  r(`\\b(?:busc\\w+|necesit\\w+|comprar\\w*) (?:comprar )?(?:${ESE} |un |una )?(?:\\w+ )?${COSA}\\b`),
  r(`\\bcuanto (?:vale|cuesta|piden|es|sale|esta)\\w*\\b.{0,25}\\b${COSA}\\b`),
  r(`\\b(?:escribo|pregunto|preguntar|averiguar|contacto|comunico|consulto)\\b.{0,15}\\b(?:por|sobre|acerca)\\b.{0,12}\\b${COSA}\\b`),
  r(`(?:^|[^a-z ] ?|\\b(?:hola|buenas|dias|tardes|noches) )(?:ustedes )?venden (?:un|una|el|la) ${COSA}\\b`),
  // «¿Tienen casas en Chía?», «hay apartamentos de 700 millones» (27 dic 2026). «Quiero más información» no: es el botón
  // general de la página, por donde también escriben propietarios y agentes. Le llega a Laura (avisarNuevo)
  r(`\\b(?:tienen|hay|manejan|ofrecen|venden|tendran|habra) (?:\\w+ ){0,2}?(?:casas|apartamentos|aptos|inmuebles|propiedades|viviendas)\\b`),
  /\b(?:looking for|interested in|want to buy|buy)\b.{0,40}\b(?:house|home|apartment|flat|property)\b|\b(?:house|home|apartment|flat|property)\b.{0,30}\b(?:for sale|available)\b/,
  r(`\\bcliente\\w*\\b.{0,30}\\b${ESE} ${COSA}\\b`),
  /\b(?:sigue|siguen|todavia esta|aun esta|esta|estan) (?:disponibles?|en venta|a la venta)\b|\b(?:todavia|aun) (?:lo|la) (?:tienen?|tienes|venden?)\b/,
  r(`\\b(?:vi|vimos|encontre|contacto|escribo|por|desde|aviso|anuncio|publicad\\w+)\\b.{0,50}\\b${PORTAL}|${PORTAL}\\.com`),
];
const enLimpio = (texto: string) => sinTildes(texto).replace(/\s+/g, " ");
const ofreceElSuyo = (t: string) => OFRECE.some((x) => x.test(t));

/** ¿Pregunta por un inmueble o busca uno, dicho con sus palabras? */
export function preguntaPorInmueble(texto: string): boolean {
  const t = enLimpio(texto);
  return QUIERE_ESE.test(t) || (!ofreceElSuyo(t) && PREGUNTA.some((x) => x.test(t)));
}

/** Nombra un inmueble de la página («info de El Molino») sin ofrecer el suyo. */
export const nombraUno = (texto: string, todos: Inmueble[]) => !ofreceElSuyo(enLimpio(texto)) && !!porNombre(texto, enVitrina(todos));

const MUNICIPIOS = "chia cajica cota sopo bogota tenjo tabio zipaquira calera gachancipa tocancipa".split(" ");
const claseDe = (t: string) => [/\bcasas?\b/.test(t) ? "casa" : "", r(`\\b${APTO}\\b`).test(t) ? "apartamento" : ""].filter(Boolean);

/**
 * «El apartamento en Cajicá»: si en la página solo hay uno que sea eso, es ese. Con «un apartamento
 * en Cajicá» solo vale en el primer mensaje, y nunca si está buscando («busco apartamento»).
 */
function porSenas(texto: string, vitrina: Inmueble[], primera: boolean): string | null {
  const t = enLimpio(texto);
  if (!preguntaPorInmueble(texto) || /\b(?:busc|necesit)\w+|\b(?:tienen|hay|manejan|ofrecen|venden|tendran|habra) (?:\w+ ){0,2}?\w+s\b/.test(t)) return null;
  if (!primera && !r(`\\b(?:${ESE}|tu) (?:\\w+ )?${COSA}\\b`).test(t)) return null;
  const clase = claseDe(t);
  const lugares = MUNICIPIOS.filter((x) => r(`\\b${x}\\b`).test(t));
  if (clase.length > 1 || (!clase.length && !lugares.length)) return null;
  const hallados = vitrina.filter((p) => {
    const suya = claseDe(sinTildes(p.tipo || p.titulo || ""));
    return (!clase.length || suya.includes(clase[0])) && (!lugares.length || lugares.some((x) => sinTildes(p.ciudad ?? "").includes(x)));
  });
  return hallados.length === 1 ? hallados[0].ref : null;
}

/**
 * De cuáles se puede hablar con esta persona: los publicados, el del anuncio o el aviso que la trajo y el que ya venían
 * hablando. Adivinar la referencia de uno sin publicar no sirve.
 */
export function conversables(todos: Inmueble[], texto: string, anuncio: Anuncio | null, yaHablan: string | null | undefined): Inmueble[] {
  const ref = anuncio ? referenciaEn(texto) ?? referenciaEn(textoDelAnuncio(anuncio)) : null;
  const delPortal = porAviso(texto, todos);
  return todos.filter((p) => p.publicada_web || p.ref === ref || p.ref === delPortal || p.ref === yaHablan);
}

const textoDelAnuncio = (a: Anuncio | null) => [a?.headline, a?.body, a?.welcome_message?.text, a?.source_url].filter(Boolean).join("\n");

/** Por cuál inmueble escribe: manda la referencia del mensaje, luego la del anuncio, el aviso del portal, el nombre y al final las señas. */
export function reconocer(texto: string, anuncio: Anuncio | null, todos: Inmueble[], primera = false): string | null {
  const delAnuncio = textoDelAnuncio(anuncio);
  for (const ref of [referenciaEn(texto), referenciaEn(delAnuncio)]) if (ref && todos.some((p) => p.ref === ref)) return ref;
  const delPortal = porAviso(texto, todos); // aunque ya no esté disponible: así Rafael lo puede decir
  if (delPortal) return delPortal;
  const vitrina = enVitrina(todos);
  return porNombre(texto, vitrina) ?? porNombre(delAnuncio, vitrina) ?? porSenas(texto, vitrina, primera);
}

/** Todo lo que el asistente puede contar de un inmueble. Lo que no está en la ficha no viaja. */
export async function fichaPublica(admin: SupabaseClient, p: Inmueble) {
  if (!disponible(p)) return { ref: p.ref, titulo: p.titulo, municipio: p.ciudad, disponible: false };
  const [{ data: fotos }, { data: captacion }] = await Promise.all([
    admin.from("propiedad_imagenes").select("id").eq("propiedad_id", p.id).limit(1),
    // Solo «datos»: «privado» es de Laura y no se pide. Si la tabla no existe, se atiende con lo público.
    admin.from("inmueble_ficha").select("datos").eq("propiedad_id", p.id).maybeSingle(),
  ]);
  const conPagina = p.publicada_web && p.slug;
  return {
    ref: p.ref,
    disponible: true,
    titulo: p.titulo,
    tipo: p.tipo || undefined,
    municipio: p.ciudad || undefined,
    barrio: p.barrio || undefined,
    precio: p.precio || undefined,
    area_m2: p.area || undefined,
    area_lote_m2: p.area_lote || undefined,
    habitaciones: p.habitaciones || undefined,
    banos: p.banos || undefined,
    parqueaderos: p.parqueaderos || undefined,
    administracion_mensual: p.administracion || undefined,
    estrato: p.estrato || undefined,
    construida_en: p.anio_construccion || undefined,
    comodidades: p.amenidades?.length ? p.amenidades : undefined,
    quien_vive_hoy: p.ocupacion || undefined,
    entrega: p.entrega || undefined,
    ...paraRafael(captacion?.datos),
    // La descripción de trabajo solo se usa si ya está en la página pública
    descripcion: (p.descripcion_publica || (p.publicada_web ? p.descripcion : null) || undefined)?.slice(0, 1500),
    enlace_con_fotos: conPagina && fotos?.length ? `${SITIO}/inmuebles/${p.slug}` : undefined,
  };
}
export type Ficha = Awaited<ReturnType<typeof fichaPublica>>;

/** Los demás inmuebles en venta, en corto: para saber de cuál habla o proponer otro. */
export function enCorto(todos: Inmueble[], menos: string | null) {
  return enVitrina(todos)
    .filter((p) => p.ref !== menos)
    .slice(0, 12)
    .map((p) => ({ ref: p.ref, titulo: p.titulo, municipio: p.ciudad, precio: p.precio, habitaciones: p.habitaciones, area_m2: p.area }));
}
