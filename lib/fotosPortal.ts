// Las fotos de un inmueble que el buscador encontró en un portal. Se traen solo cuando Laura lo
// pone en un portafolio, para no llenar el espacio con inmuebles descartados. Quedan en la galería
// del inmueble, como si las hubiera subido ella: ahí las puede borrar o cambiar.
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_FOTOS = 20; // hay avisos que ponen primero las zonas comunes y de últimas el apartamento
const MAX_PESO = 1_500_000;
// Fincaraíz guarda sus fotos en estos sitios. Lo que no venga de ahí no se descarga.
const FOTO = /^https:\/\/cdn\d+\.(?:infocasas\.com\.uy|fincaraiz\.com\.co)\/repo\/img\/([\w-]+\.(?:jpe?g|png|webp))$/i;
const EXTENSION: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp" };

export type Fotos = { cuantas: number; motivo?: string };

/** Los enlaces de las fotos de un aviso, en su orden y en tamaño liviano (unos 60 KB cada una). */
export function fotosDelAviso(url: string, html: string): string[] {
  return portalDe(url) === "metrocuadrado" ? deMetrocuadrado(url, html) : deFincaraiz(html);
}

/** Metrocuadrado nombra cada foto con el código del aviso, que es lo último del enlace. Traen su
 *  marca de agua y así se muestran: no se les quita. */
function deMetrocuadrado(url: string, html: string): string[] {
  const codigo = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
  if (!/^[A-Za-z0-9-]+$/.test(codigo)) return [];
  const nombres = [...html.matchAll(new RegExp(`/${codigo}/(${codigo}_\\d+)_x\\.jpg`, "g"))].map((m) => m[1]);
  return [...new Set(nombres)].slice(0, MAX_FOTOS).map((n) => `https://multimedia.metrocuadrado.com/${codigo}/${n}_x.jpg`);
}

function deFincaraiz(html: string): string[] {
  const bloque = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!bloque) return [];
  try {
    const lista = JSON.parse(bloque)?.props?.pageProps?.data?.images;
    if (!Array.isArray(lista)) return [];
    const nombres = lista.map((x) => String(x?.image ?? "").match(FOTO)?.[1]).filter((n): n is string => !!n);
    return [...new Set(nombres)].slice(0, MAX_FOTOS).map((n) => `https://cdn4.fincaraiz.com.co/repo/img/th.outside800x600.${n}`);
  } catch {
    return [];
  }
}

const PORTALES: Record<string, "fincaraiz" | "metrocuadrado"> = { "www.fincaraiz.com.co": "fincaraiz", "www.metrocuadrado.com": "metrocuadrado" };

function portalDe(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? PORTALES[u.host] ?? null : null;
  } catch {
    return null;
  }
}

// Las fotos pesadas las entrega desde aquí: es el único salto que se sigue
const ALMACEN = "https://s3.us-west-2.amazonaws.com/infocasas.s3.oregon/repo/img/";

export async function pedirFoto(enlace: string, signal: AbortSignal): Promise<Response> {
  const r = await fetch(enlace, { redirect: "manual", signal });
  const salto = r.status >= 300 && r.status < 400 ? r.headers.get("location") ?? "" : "";
  return salto.startsWith(ALMACEN) ? fetch(salto, { redirect: "error", signal }) : r;
}

/** Trae las fotos del aviso a la galería del inmueble. Si ya tiene fotos, no toca nada. */
export async function traerFotos(admin: SupabaseClient, propiedadId: string, { maximo = MAX_FOTOS, espera = 12_000, primera = "" } = {}): Promise<Fotos> {
  try {
    const { data: p } = await admin.from("propiedades").select("id, organization_id, fuente, url_original").eq("id", propiedadId).maybeSingle();
    if (!p || p.fuente !== "portal") return { cuantas: 0 };
    const { count, error } = await admin.from("propiedad_imagenes").select("id", { count: "exact", head: true }).eq("propiedad_id", propiedadId);
    if (error) return { cuantas: 0, motivo: "no pude revisar la galería" };
    if (count) return { cuantas: count };
    if (!portalDe(p.url_original ?? "")) return { cuantas: 0, motivo: "todavía no sé traerlas de ese portal" };

    const r = await fetch(p.url_original, { redirect: "error", signal: AbortSignal.timeout(espera) });
    if (!r.ok) return { cuantas: 0, motivo: r.status === 404 || r.status === 410 ? "el aviso ya no está publicado" : `el portal no abrió el aviso (${r.status})` };
    const todas = fotosDelAviso(p.url_original, await r.text());
    const enlaces = (todas.includes(primera) ? [primera, ...todas.filter((x) => x !== primera)] : todas).slice(0, maximo);
    if (enlaces.length === 0) return { cuantas: 0, motivo: "el aviso no muestra fotos" };

    const subidas = await Promise.all(
      enlaces.map(async (enlace, orden) => {
        try {
          const f = await pedirFoto(enlace, AbortSignal.timeout(espera));
          const tipo = (f.headers.get("content-type") ?? "").split(";")[0].trim();
          if (!f.ok || !EXTENSION[tipo]) return null;
          const contenido = await f.arrayBuffer();
          if (contenido.byteLength === 0 || contenido.byteLength > MAX_PESO) return null;
          const ruta = `${propiedadId}/${randomUUID()}.${EXTENSION[tipo]}`;
          const { error: es } = await admin.storage.from("propiedades").upload(ruta, contenido, { contentType: tipo === "image/jpg" ? "image/jpeg" : tipo });
          if (es) {
            console.error("fotos del portal: no se pudo guardar", es.message);
            return null;
          }
          return { organization_id: p.organization_id, propiedad_id: propiedadId, ruta_storage: ruta, orden };
        } catch {
          return null;
        }
      })
    );
    const filas = subidas.filter((x) => x !== null);
    if (filas.length === 0) return { cuantas: 0, motivo: "no se pudieron guardar" };
    const { data: puestas, error: ei } = await admin.from("propiedad_imagenes").insert(filas).select("id");
    if (ei || !puestas?.length) {
      console.error("fotos del portal: no se registraron", ei?.message);
      // Sin registro no se verían: se borran para no ocupar espacio
      await admin.storage.from("propiedades").remove(filas.map((x) => x.ruta_storage));
      return { cuantas: 0, motivo: "no se pudieron guardar" };
    }
    return { cuantas: puestas.length };
  } catch (e) {
    console.error("fotos del portal:", e);
    return { cuantas: 0, motivo: "el portal no respondió" };
  }
}
