// Copia de los datos de KYRELO. Solo para el servidor; la usa app/api/respaldo.

import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Tablas y su clave. Las nuevas se agregan solas (ver tablasDeLaCopia); esta lista es la mínima. */
const CONOCIDAS: Record<string, string[]> = Object.fromEntries(
  ("organizations profiles clientes requerimientos propiedades propiedad_imagenes leads_compradores calificaciones calificacion_historial " +
    "conversaciones tareas matches portafolios portafolio_items visitas ofertas negocios comisiones pagos asociaciones acuerdos " +
    "marketplace_postulaciones marketplace_eventos requerimiento_shares score_config centro_mando autorizaciones videos_inmueble tomas_inmueble whatsapp_mensajes")
    .split(" ")
    .map((t) => [t, ["id"]])
);
CONOCIDAS.inmueble_ficha = ["propiedad_id"];
CONOCIDAS.wa_conversaciones = ["numero"];
const SIN_COPIA = ["limites_uso"]; // contadores del día

export const FILAS_POR_VEZ = 200;

/** Todas las tablas que hay hoy en la base. Si la base no las quiere decir, van las conocidas. */
export async function tablasDeLaCopia(): Promise<Record<string, string[]>> {
  const todas = { ...CONOCIDAS };
  try {
    const llave = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`, { headers: { apikey: llave, Authorization: `Bearer ${llave}` }, cache: "no-store" });
    const { definitions } = await r.json();
    for (const [tabla, d] of Object.entries<{ properties?: Record<string, { description?: string }> }>(definitions ?? {})) {
      const clave = Object.entries(d.properties ?? {}).filter(([, c]) => c.description?.includes("<pk/>")).map(([n]) => n);
      if (clave.length) todas[tabla] = clave; // sin clave son vistas: repiten lo de las tablas
    }
  } catch (e) {
    console.error("tablas de la copia:", (e as Error)?.message);
  }
  for (const t of SIN_COPIA) delete todas[t];
  return todas;
}

export async function claveDeTabla(tabla: string): Promise<string[] | undefined> {
  return new Map(Object.entries(CONOCIDAS)).get(tabla) ?? new Map(Object.entries(await tablasDeLaCopia())).get(tabla);
}

/** Un tramo de una tabla. null si la tabla ya no existe. */
export async function filasDe(admin: SupabaseClient, tabla: string, clave: string[], desde: number) {
  const leer = (orden: string[]) => {
    let q = admin.from(tabla).select("*", { count: "exact" });
    for (const c of orden) q = q.order(c);
    return q.range(desde, desde + FILAS_POR_VEZ - 1);
  };
  const otroNombre = "42703"; // la columna no existe: la clave de esta tabla se llama distinto
  let r = await leer(clave);
  if (r.error?.code === otroNombre) r = await leer((await tablasDeLaCopia())[tabla] ?? []);
  if (r.error?.code === otroNombre) {
    r = await leer([]);
    // Sin orden no se puede leer por tramos sin repetir ni saltarse filas
    if ((r.count ?? 0) > FILAS_POR_VEZ) throw new Error("sin clave para leerla por tramos");
  }
  const { data, count, error } = r;
  if (error && ["42P01", "PGRST205"].includes(error.code)) return null;
  if (error) throw new Error(error.code || error.message);
  return { filas: data ?? [], total: count ?? 0 };
}

// El permiso sale al empezar, junto con el aviso a Laura: nadie baja datos sin que ella se entere
const firma = (quien: string, hasta: number) =>
  createHmac("sha256", `respaldo|${process.env.SUPABASE_SERVICE_ROLE_KEY}`).update(`${quien}|${hasta}`).digest("hex");
export function darPermiso(quien: string): string {
  const hasta = Date.now() + 60 * 60 * 1000;
  return `${hasta}.${firma(quien, hasta)}`;
}
export function permisoValido(quien: string, permiso: unknown): boolean {
  const [hasta, f] = String(permiso ?? "").split(".");
  if (!f || !(Number(hasta) > Date.now())) return false;
  const buena = firma(quien, Number(hasta));
  return f.length === buena.length && timingSafeEqual(Buffer.from(f), Buffer.from(buena));
}
