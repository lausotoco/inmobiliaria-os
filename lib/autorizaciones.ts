// La prueba de que cada persona autorizó el uso de sus datos (Ley 1581): qué frase vio, cuándo y por dónde.
// Vive en la tabla «autorizaciones» (SQL 30). Si se cambia una frase, se cambia también su versión:
// lo que ya se guardó conserva la frase que esa persona vio.

import type { SupabaseClient } from "@supabase/supabase-js";

/** La línea que cierra el primer mensaje del asistente de WhatsApp. Sin pregunta: la única pregunta del mensaje es la suya. */
export const AVISO_WHATSAPP = {
  version: "whatsapp-1",
  texto: "Soy un asistente virtual. Si sigues, autorizas usar tus datos para atenderte. Más info: escribe DATOS.",
};

/** Lo que contesta el asistente a quien escribe DATOS. Va fijo: no pasa por la inteligencia artificial. */
export const RESPUESTA_DATOS =
  "KYRELO usa tus datos para atender tu solicitud, confirmar lo que nos cuentas y contactarte. Puedes pedirnos por aquí que te los mostremos, los corrijamos o los borremos cuando quieras. La política completa: kyrelocorp.com/politica-de-datos";

/** La casilla del registro de agentes, tal como se lee en la página. */
export const CASILLA_AGENTES = {
  version: "agentes-1",
  texto: "Autorizo el tratamiento de mis datos personales conforme a la Política de tratamiento de datos y acepto los Términos y condiciones de KYRELO.",
};

/** Cómo autorizó un cliente que Laura registra a mano. */
export const FORMAS = {
  mensaje: "Me lo dijo por mensaje",
  llamada: "Me lo dijo en una llamada",
  "en persona": "Me lo dijo en persona",
  formulario: "Marcó la casilla de un formulario",
} as const;
export type Forma = keyof typeof FORMAS;

export const PREGUNTA_LAURA = {
  version: "laura-1",
  texto: "Voy a guardar tus datos para ayudarte a buscar tu inmueble. ¿Me autorizas?",
};

/** De palabra no queda rastro: este mensaje se lo deja por escrito. */
export function constancia(nombre: string): string {
  const primero = nombre.trim().split(/\s+/)[0];
  return `Hola${primero ? `, ${primero}` : ""}. Gracias por autorizarnos a usar tus datos para buscar tu inmueble. Si quieres cambiarlos o borrarlos, dime por aquí. Nuestra política: https://kyrelocorp.com/politica-de-datos`;
}

export type Autorizacion = {
  canal: "whatsapp" | "registro_agente" | "laura";
  como?: Forma | null;
  telefono?: string | null;
  cliente_id?: string | null;
  version: string;
  texto: string;
  mostrado_en?: string | null;
  autorizado_en: string;
  referencia?: string | null; // el mensaje de WhatsApp con el que siguió la conversación
};

/** true si la prueba quedó guardada. Nunca lanza error: quien llama decide si lo vuelve a intentar. */
export async function guardarAutorizacion(db: SupabaseClient, a: Autorizacion): Promise<boolean> {
  try {
    const { error } = await db.from("autorizaciones").insert(a);
    if (!error || error.code === "23505") return true; // repetida: ya estaba
    console.error("autorización:", error.code, error.message);
  } catch (e) {
    console.error("autorización:", (e as Error)?.message);
  }
  return false;
}
