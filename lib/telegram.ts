// Avisos de la plataforma al Telegram de Laura (bot de KYRELO).
// El token vive en Netlify (TELEGRAM_BOT_TOKEN), nunca en este archivo.
// Solo para el servidor.

import { createHash, timingSafeEqual } from "node:crypto";

const LAURA_TELEGRAM_ID = 5233569330;

/** ¿El aviso viene de Telegram? Trae la clave con que se conectó el bot, que sale de su propia llave.
    Si cambia la llave del bot, hay que volver a conectarlo. */
export function vieneDeTelegram(dada: string | null): boolean {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || !dada) return false;
  const esperada = Buffer.from(createHash("sha256").update(`${token}|webhook`).digest("hex"));
  const recibida = Buffer.from(dada);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}

export function escaparHtml(texto: string): string {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Telegram no recibe más de 4.096 letras: un aviso larguísimo llega recortado y sin formato, en vez de perderse. */
const cuerpoDe = (texto: string) =>
  texto.length <= 4000 ? { text: texto, parse_mode: "HTML" } : { text: `${texto.replace(/<\/?(?:b|i|a|code)\b[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").slice(0, 3900)}…` };

/** Manda un aviso a Laura. Nunca lanza error: si falla, devuelve false. */
export async function avisarLaura(
  texto: string,
  boton?: { texto: string; url: string },
  accion?: { texto: string; callback: string }
): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;
  // Telegram solo acepta botones con enlaces https (no sirve en local).
  const conBoton = boton && boton.url.startsWith("https://");
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: LAURA_TELEGRAM_ID,
        ...cuerpoDe(texto),
        disable_web_page_preview: true,
        ...(conBoton || accion
          ? {
              reply_markup: {
                inline_keyboard: [
                  ...(conBoton ? [[{ text: boton!.texto, url: boton!.url }]] : []),
                  ...(accion ? [[{ text: accion.texto, callback_data: accion.callback }]] : []),
                ],
              },
            }
          : {}),
      }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

type Boton = { text: string; url?: string; callback_data?: string };

/** Aviso con varios botones (enlaces https o botones de acción). Nunca lanza error. */
export async function avisarLauraBotones(texto: string, filas: Boton[][]): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;
  const validas = filas
    .map((f) => f.filter((b) => b.callback_data || (b.url && b.url.startsWith("https://"))))
    .filter((f) => f.length > 0);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: LAURA_TELEGRAM_ID,
        ...cuerpoDe(texto),
        disable_web_page_preview: true,
        ...(validas.length ? { reply_markup: { inline_keyboard: validas } } : {}),
      }),
    });
    return r.ok;
  } catch {
    return false;
  }
}
