// Dos casas de ejemplo en el chat (29 dic 2026). Cuando la persona ya dijo zona y precio, la plataforma busca
// sola en el portal, arma su portafolio privado y Rafael le manda el enlace antes de preguntarle cómo paga.
// Claude solo pone la marca [EJEMPLOS]: qué casas van y qué dicen sale de los avisos, no se lo puede inventar.
// Si el portal no responde o no hay nada que cumpla, la conversación sigue sin ejemplos.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Datos } from "@/lib/asistente/whatsapp";
import { sinTildes } from "@/lib/asistente/inmuebles";
import { traerFotos } from "@/lib/fotosPortal";

const ORG_ID = "00000000-0000-0000-0000-000000000001";
const PORTAL = "https://www.fincaraiz.com.co";
const FOTOS = 8; // por inmueble: suficientes para darse una idea sin llenar el espacio
const ESPERA = 6000;
const MARCA = /[ \t]*\n*[ \t]*\[EJEMPLOS\][ \t]*\n*[ \t]*/gi;
const LUGARES: Record<string, string> = { chia: "chia/cundinamarca", cajica: "cajica/cundinamarca", cota: "cota/cundinamarca", sopo: "sopo/cundinamarca", bogota: "zona-norte/bogota" };

/** Se cambia por el mensaje de siempre cuando Laura agrega la primera opción de verdad (app/api/telegram). */
export const MENSAJE_EJEMPLOS = "Son inmuebles de ejemplo, publicados en el rango que nos dijiste. Marca cuál se parece más a lo que buscas y con eso afinamos tu búsqueda.";

export type Aviso = { codigo: string; url: string; tipo: string; ciudad: string; barrio: string | null; precio: number; area: number; habitaciones: number | null; banos: number | null; parqueaderos: number | null; estrato: number | null; administracion: number | null; publica: string | null; directo: boolean; fecha: string };

/** Qué buscar. Sin zona o sin precio, en arriendo o si busca otra cosa (lote, finca), no hay ejemplos. */
export function queBuscar(d: Datos): { lugares: string[]; tipo: string; min: number; max: number } | null {
  if (d.operacion === "arriendo") return null;
  const max = d.presupuesto_max || (d.presupuesto_min ? d.presupuesto_min * 1.25 : 0);
  const min = d.presupuesto_min && d.presupuesto_min < max ? d.presupuesto_min * 0.95 : max * 0.75;
  const dicho = sinTildes([d.ciudad, ...(d.zonas ?? [])].filter(Boolean).join(" "));
  const lugares = Object.keys(LUGARES).filter((m) => dicho.includes(m)).slice(0, 3);
  const tipos = (d.tipos ?? []).map(sinTildes);
  const casa = !tipos.length || tipos.some((t) => t.startsWith("casa"));
  const apto = !tipos.length || tipos.some((t) => /^(apartamento|apto)/.test(t));
  if (!max || !lugares.length || (!casa && !apto)) return null;
  return { lugares, tipo: casa && apto ? "casas-y-apartamentos" : casa ? "casas" : "apartamentos", min: Math.round(min), max: Math.round(max) };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Los avisos de una página de resultados. Se saltan proyectos (su precio es «desde»), vendidos, sin fotos y datos que no cuadran. */
export function avisosDe(html: string): Aviso[] {
  const bloque = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!bloque) return [];
  let lista: any;
  try {
    lista = JSON.parse(bloque)?.props?.pageProps?.fetchResult?.searchFast?.data;
  } catch {
    return [];
  }
  if (!Array.isArray(lista)) return [];
  const salen: Aviso[] = [];
  for (const x of lista) {
    const ficha = (campo: string) => {
      const n = parseInt(String((x?.technicalSheet ?? []).find?.((f: any) => f?.field === campo)?.value ?? ""), 10);
      return n > 0 ? n : null;
    };
    const precio = Number(x?.price?.amount), area = Number(x?.m2), tipo = sinTildes(String(x?.property_type?.name ?? ""));
    const ciudad = String(x?.locations?.city?.[0]?.name ?? "");
    const link = String(x?.link ?? "");
    if (!/^\/[\w%.-]+\/\d+$/.test(link) || !ciudad || !/^(casa|apartamento)$/.test(tipo)) continue;
    if (x.sold || x.deleted || x.active === false || x.price?.hidePrice || x.project?.length || Number(x.image_count) < 4) continue;
    if (!(area >= 40 && area <= 1000) || !(precio / area >= 2e6 && precio / area <= 25e6)) continue;
    // El nombre del conjunto no va: con él cualquiera encuentra el aviso
    const sector = String(x?.locations?.location_main?.name ?? "").trim();
    const barrio = sector && sinTildes(sector) !== sinTildes(ciudad) && !/^(cr|cj|cjto|conj|conjunto|condominio|urb|ed|edificio|et|agrupacion)\b/i.test(sinTildes(sector)) ? sector : null;
    salen.push({ codigo: String(x.id), url: PORTAL + link, tipo, ciudad, barrio, precio: Math.round(precio), area, habitaciones: ficha("bedrooms"), banos: ficha("bathrooms"), parqueaderos: ficha("garage"), estrato: ficha("stratum"), administracion: Number(x?.commonExpenses?.amount) || null, publica: x?.owner?.name ?? null, directo: x?.owner?.particular === true, fecha: String(x?.created_at ?? "") });
  }
  return salen;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Primero los de su barrio, después los que publica el dueño y los más nuevos. Si nombró varios municipios, uno de cada uno. */
export function escoger(avisos: Aviso[], d: Datos): Aviso[] {
  const q = queBuscar(d);
  if (!q) return [];
  const zonas = (d.zonas ?? []).map(sinTildes).filter((z) => z && !LUGARES[z]);
  const suBarrio = (a: Aviso) => Number(!!a.barrio && zonas.some((z) => sinTildes(a.barrio!).includes(z) || z.includes(sinTildes(a.barrio!))));
  const buenos = avisos
    .filter((a) => a.precio >= q.min && a.precio <= q.max && q.lugares.some((l) => sinTildes(a.ciudad).includes(l)))
    .filter((a) => (!d.habitaciones || (a.habitaciones ?? 0) >= d.habitaciones) && (!d.parqueaderos || (a.parqueaderos ?? 0) >= d.parqueaderos))
    .sort((a, b) => suBarrio(b) - suBarrio(a) || Number(b.directo) - Number(a.directo) || b.fecha.localeCompare(a.fecha))
    // La misma casa la publican varias inmobiliarias
    .filter((a, i, todos) => todos.findIndex((o) => o.ciudad === a.ciudad && o.precio === a.precio && Math.abs(o.area - a.area) < 5) === i);
  const primero = buenos[0];
  if (!primero) return [];
  const resto = buenos.slice(1);
  const otroLugar = q.lugares.length > 1 ? resto.find((a) => a.ciudad !== primero.ciudad) : undefined;
  return [primero, ...(otroLugar ? [otroLugar] : []), ...resto.filter((a) => a !== otroLugar)];
}

async function buscar(d: Datos): Promise<Aviso[]> {
  const q = queBuscar(d);
  if (!q) return [];
  const pagina = async (lugar: string, fecha: string) => {
    try {
      const r = await fetch(`${PORTAL}/venta/${q.tipo}/${LUGARES[lugar]}/desde-${q.min}/hasta-${q.max}/pesos${fecha}`, { signal: AbortSignal.timeout(ESPERA) });
      return r.ok && new URL(r.url || PORTAL).origin === PORTAL ? avisosDe(await r.text()) : [];
    } catch {
      return [];
    }
  };
  const todas = async (fecha: string) => escoger((await Promise.all(q.lugares.map((l) => pagina(l, fecha)))).flat(), d);
  const nuevas = await todas("/publicado-ultimos-30-dias");
  return nuevas.length >= 2 ? nuevas : todas("");
}

/** Guarda el inmueble (o usa el que ya estaba) y le trae las fotos. Con menos de tres fotos no sirve de ejemplo. */
async function guardar(admin: SupabaseClient, a: Aviso): Promise<string | null> {
  const { data: ya } = await admin.from("propiedades").select("id").eq("url_original", a.url).eq("fuente", "portal").limit(1).maybeSingle();
  let id = ya?.id as string | undefined;
  if (id) await admin.from("propiedades").update({ precio: a.precio, updated_at: new Date().toISOString() }).eq("id", id).select("id");
  else {
    const { data: p } = await admin
      .from("propiedades")
      .insert({ organization_id: ORG_ID, fuente: "portal", codigo: a.codigo, titulo: `${a.tipo === "casa" ? "Casa" : "Apartamento"} en ${a.ciudad}`, tipo: a.tipo, ciudad: a.ciudad, barrio: a.barrio, precio: a.precio, area: a.area, habitaciones: a.habitaciones, banos: a.banos, parqueaderos: a.parqueaderos, estrato: a.estrato, administracion: a.administracion, inmobiliaria: a.publica, url_original: a.url, estado: "disponible" })
      .select("id")
      .single();
    id = p?.id;
  }
  return id && (await traerFotos(admin, id, { maximo: FOTOS, espera: ESPERA })).cuantas >= 3 ? id : null;
}

export type Ejemplos = { ids: string[]; token: string; cliente_id: string };

/** Busca, arma el portafolio y devuelve su enlace. `cliente` crea la ficha de la persona solo si hay algo que mostrarle. */
export async function prepararEjemplos(admin: SupabaseClient, d: Datos, cliente: () => Promise<string | null>): Promise<Ejemplos | null> {
  try {
    const avisos = await buscar(d);
    const ids = (await Promise.all(avisos.slice(0, 2).map((a) => guardar(admin, a)))).filter((x): x is string => !!x);
    if (ids.length < 2 && avisos[2]) {
      const otro = await guardar(admin, avisos[2]);
      if (otro) ids.push(otro);
    }
    const clienteId = ids.length ? await cliente() : null;
    if (!clienteId) return null;
    const { data: pf } = await admin
      .from("portafolios")
      .insert({ organization_id: ORG_ID, cliente_id: clienteId, titulo: "Tu portafolio KYRELO", mensaje_personal: MENSAJE_EJEMPLOS, estado: "enviado", fecha_envio: new Date().toISOString() })
      .select("id, token")
      .single();
    if (!pf) return null;
    const { data: puestos } = await admin.from("portafolio_items").insert(ids.map((propiedad_id, orden) => ({ organization_id: ORG_ID, portafolio_id: pf.id, propiedad_id, orden }))).select("id");
    if (!puestos?.length) {
      await admin.from("portafolios").delete().eq("id", pf.id).select("id"); // un enlace vacío no se manda
      return null;
    }
    return { ids, token: pf.token, cliente_id: clienteId };
  } catch (e) {
    console.error("ejemplos:", (e as Error)?.message);
    return null;
  }
}

/** Cambia la marca por el enlace. Sin ejemplos, la quita y el mensaje queda seguido. */
export function ponerEjemplos(respuesta: string, van: { cuantos: number; enlace: string } | null): string {
  if (!van) return respuesta.replace(MARCA, " ").trim();
  const bloque = van.cuantos === 1 ? `Mira esta de ejemplo, con fotos y datos, y dinos qué tanto se parece a lo que buscas: ${van.enlace}` : `Mira estas dos de ejemplo, con fotos y datos, y dinos cuál se parece más a lo que buscas: ${van.enlace}`;
  let puesta = false;
  return respuesta.replace(MARCA, () => (puesta ? "\n" : ((puesta = true), `\n${bloque}\n`))).trim();
}

export const pideEjemplos = (respuesta: string) => /\[EJEMPLOS\]/i.test(respuesta);
