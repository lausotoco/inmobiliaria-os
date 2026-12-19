// Los inmuebles captados por KYRELO, para que el asistente de WhatsApp atienda a quien pregunta
// por uno en particular (18 dic 2026).
// Cada anuncio de Meta lleva la referencia del inmueble («SAB-076») en el mensaje con el que la
// persona escribe, en el título o en la pregunta del formulario. Con esa referencia el asistente
// abre la ficha de Captaciones y contesta con sus datos. Si no hay referencia, lo reconoce por el
// nombre del conjunto o pregunta cuál es.
// A Claude solo le llega lo que arma fichaPublica: los datos públicos y lo que Laura llenó en «Datos
// para Rafael» (inmueble_ficha.datos). Nunca la dirección, el propietario, el margen de negociación,
// las notas jurídicas, la matrícula ni la columna «privado».

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Propiedad } from "@/lib/types";
import { paraRafael } from "@/lib/captacion/ficha";
import { codigoSabana } from "@/lib/utils";

const SITIO = "https://kyrelocorp.com";

export type Inmueble = Propiedad & { ref: string };

/** Lo que Meta cuenta del anuncio que trajo a la persona. */
export type Anuncio = { headline?: string; body?: string; source_id?: string; source_url?: string; welcome_message?: { text?: string } };

/** «SAB-076», «sab 76» o «SAB076» en cualquier texto. Devuelve la referencia como se ve en la plataforma. */
export function referenciaEn(texto: string | null | undefined): string | null {
  const n = /\bSAB[\s\-–_.#]{0,3}(\d{1,4})(?!\d)/i.exec(texto ?? "")?.[1];
  return n ? codigoSabana(Number(n)) : null;
}

export async function inmueblesKyrelo(admin: SupabaseClient): Promise<Inmueble[]> {
  const { data } = await admin.from("propiedades").select("*").eq("es_captacion", true);
  return ((data ?? []) as Propiedad[]).filter((p) => p.consecutivo !== null).map((p) => ({ ...p, ref: codigoSabana(p.consecutivo) }));
}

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

/** Por cuál inmueble escribe: manda la referencia del mensaje, luego la del anuncio y al final el nombre. */
export function reconocer(texto: string, anuncio: Anuncio | null, todos: Inmueble[]): string | null {
  const delAnuncio = [anuncio?.headline, anuncio?.body, anuncio?.welcome_message?.text, anuncio?.source_url].filter(Boolean).join("\n");
  for (const ref of [referenciaEn(texto), referenciaEn(delAnuncio)]) if (ref && todos.some((p) => p.ref === ref)) return ref;
  const vitrina = enVitrina(todos);
  return porNombre(texto, vitrina) ?? porNombre(delAnuncio, vitrina);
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
