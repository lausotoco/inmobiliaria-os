// Topes de uso de lo que cualquiera puede usar sin cuenta. Solo para el servidor.
// La cuenta la lleva la base (contar_uso).

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { avisarLauraBotones } from "@/lib/telegram";

const MB = 1024 * 1024;
const numero = (v: string | undefined, defecto: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : defecto;
};

export const TOPES = {
  // Formulario de compradores, por día
  formularioConexion: 20, // alto a propósito: muchos celulares salen por la misma conexión
  formularioCelular: 3,
  formularioTotal: 200,
  // Pedidos de video sin cuenta, por conexión y por día
  borradores: 30,
  pedidos: 10,
  // Motor automático (GitHub da 2.000 minutos gratis al mes; cada video gasta unos 12)
  motorConexion: 6,
  motorDia: 12,
  motorMes: 140,
  // Subidas de material, por día
  archivosPedido: 100,
  bytesPedido: 1200 * MB,
  archivosConexion: 250,
  bytesConexion: 2000 * MB,
  archivosCuenta: 250,
  bytesCuenta: 3000 * MB,
  // Entre todos, cada dos horas (lo que dura un permiso), contando cada archivo por lo máximo que deja subir
  bytesTotal: 16000 * MB,
  archivosConexion2h: 120, // un pedido muy cargado usa unos 60
  // Videos nuevos de un agente con cuenta, por día
  borradoresCuenta: 30,
  // Material que puede quedar guardado en un pedido
  materialPedido: 800 * MB,
  // Respuestas de Rafael, por día
  rafaelPersona: 40,
  rafaelTotal: 200,
  rafaelSinTexto: 10,
  ejemplosDia: 60, // compradores a los que se les buscan casas de ejemplo
};

/** La red de una conexión. En IPv6 una sola casa tiene millones de direcciones: cuenta el bloque, no cada una. */
export function redDe(ip: string): string {
  const limpia = ip.trim().toLowerCase().replace(/^\[([^\]]*)\].*$/, "$1").split("%")[0];
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(limpia)?.[1];
  if (v4 || !limpia.includes(":")) return v4 ?? limpia;
  const [antes, despues] = limpia.split("::");
  const a = antes ? antes.split(":") : [];
  const b = despues ? despues.split(":") : [];
  const todo = despues === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  const red = todo.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(":");
  return red === "0:0:0:0" ? limpia : `${red}::/64`; // las que empiezan en ceros no son una red de verdad
}

export type Uso = { clave: string; cuanto?: number; maximo: number; horas?: number };

/** Clave del contador. Lo que identifica a alguien va como huella, nunca en claro. */
export const claveDe = (que: string, quien: string) =>
  `${que}:${createHash("sha256").update(`kv-tope:${que}:${quien}`).digest("hex").slice(0, 32)}`;

/** Suma los usos. Si alguno pasa de su máximo no suma ninguno y devuelve su clave; si todo va bien, null. */
export async function seExcede(admin: SupabaseClient, usos: Uso[]): Promise<string | null> {
  try {
    const { data, error } = await admin.rpc("contar_uso", {
      p_usos: usos.map((u) => ({ clave: u.clave, cuanto: Math.ceil(u.cuanto ?? 1), maximo: u.maximo, horas: u.horas ?? 24 })),
    });
    if (error) throw new Error(error.message);
    return typeof data === "string" && data ? data : null;
  } catch (e) {
    console.error("contador de topes:", (e as Error)?.message);
    return null;
  }
}

/** Vuelve a empezar la cuenta de algo. */
export async function olvidarUso(admin: SupabaseClient, clave: string) {
  await admin.from("limites_uso").delete().eq("clave", clave).select("clave");
}

/** Avisa a Laura de algo una sola vez en ese tiempo, aunque pase muchas veces. */
export async function avisarUnaVez(admin: SupabaseClient, que: string, horas: number, texto: string) {
  if (await seExcede(admin, [{ clave: `aviso:${que}`, maximo: 1, horas }])) return;
  await avisarLauraBotones(texto, []);
}

/**
 * ¿Cabe un archivo más? LIMITE_ESPACIO_MB cambia el tope si algún día cambia el plan de archivos.
 */
export async function hayEspacio(admin: SupabaseClient, bytes: number): Promise<boolean> {
  const { data, error } = await admin.rpc("espacio_archivos");
  const usado = Number(data);
  if (error || !Number.isFinite(usado)) return true;
  const tope = numero(process.env.LIMITE_ESPACIO_MB, 1000) * MB;
  const van = `${Math.round(usado / MB)} de ${Math.round(tope / MB)} MB`;
  if (usado + bytes > tope) {
    await avisarUnaVez(admin, "espacio-lleno", 6, `<b>No cabe más material de video</b>\nLos archivos van en ${van} y a un agente no le cabe el suyo. Borra en el panel el material de videos ya entregados.`);
    return false;
  }
  if (usado > tope * 0.7)
    await avisarUnaVez(admin, "espacio-alto", 24, `<b>El espacio de archivos se está llenando</b>\nVan ${van}. Borra en el panel el material de videos ya entregados.`);
  return true;
}
