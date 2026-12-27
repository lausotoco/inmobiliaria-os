// WhatsApp Business (API de la nube de Meta) · el número de KYRELO.
// Llaves en Netlify, JAMÁS en este archivo (el repositorio es público):
//   WHATSAPP_TOKEN          token permanente del usuario del sistema (Meta Business)
//   WHATSAPP_PHONE_ID       identificador del número en la API (no es el número)
//   WHATSAPP_APP_SECRET     clave secreta de la app de Meta (firma de los avisos)
//   WHATSAPP_VERIFY_TOKEN   palabra que se escribe en Meta al conectar el webhook
//   WHATSAPP_PLANTILLA_LISTO (opcional) plantilla aprobada para avisar después de 24 h
// Con Kapso (conecta el mismo número de la app WhatsApp Business, dic 2026) van en cambio:
//   KAPSO_API_KEY           llave del proyecto en Kapso (reemplaza a WHATSAPP_TOKEN)
//   KAPSO_WEBHOOK_SECRET    secreto con el que Kapso firma los avisos
//   WHATSAPP_PHONE_ID       el mismo dato: el identificador que muestra Kapso
// Solo para el servidor.

import { createHmac, timingSafeEqual } from "crypto";

const VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v25.0";
const GRAPH = `https://graph.facebook.com/${VERSION}`;

const KAPSO = "https://api.kapso.ai/meta/whatsapp/v24.0"; // mismo formato de Meta, otra llave

/** Identificador del número, solo dígitos: un punto o un espacio al pegarlo en Netlify lo dañaría todo. */
export function idDelTelefono(): string {
  return (process.env.WHATSAPP_PHONE_ID ?? "").replace(/\D/g, "");
}

/** Por dónde salen los mensajes: Kapso si hay llave de Kapso; si no, Meta directo. */
function via(): { base: string; llave: Record<string, string> } | null {
  const kapso = process.env.KAPSO_API_KEY?.trim();
  if (kapso) return { base: KAPSO, llave: { "X-API-Key": kapso } };
  const token = process.env.WHATSAPP_TOKEN;
  return token ? { base: GRAPH, llave: { Authorization: `Bearer ${token}` } } : null;
}

export function whatsappConfigurado(): boolean {
  return !!via() && !!idDelTelefono();
}

const iguales = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Meta firma cada aviso con la clave secreta de la app (cabecera X-Hub-Signature-256). */
export function firmaValida(cuerpo: string, cabecera: string | null): boolean {
  const secreto = process.env.WHATSAPP_APP_SECRET;
  if (!secreto || !cabecera?.startsWith("sha256=")) return false;
  const esperada = createHmac("sha256", secreto).update(cuerpo, "utf8").digest("hex");
  const dada = cabecera.slice(7);
  return iguales(dada, esperada);
}

/** Kapso firma cada aviso con el secreto del webhook (cabecera X-Webhook-Signature, sin prefijo). */
export function firmaKapsoValida(cuerpo: string, cabecera: string | null): boolean {
  const secreto = process.env.KAPSO_WEBHOOK_SECRET?.trim();
  if (!secreto || !cabecera) return false;
  const esperada = createHmac("sha256", secreto).update(cuerpo, "utf8").digest("hex");
  return iguales(cabecera, esperada);
}

/** "573001234567" → "3001234567" (celular colombiano). Otro país: se deja igual. */
export function numeroLocal(waId: string): string {
  const d = String(waId ?? "").replace(/\D/g, "");
  return d.length === 12 && d.startsWith("57") ? d.slice(2) : d;
}

/** "3001234567" → "573001234567" (lo que pide la API). */
export function numeroInternacional(numero: string): string | null {
  const d = String(numero ?? "").replace(/\D/g, "");
  if (d.length === 10 && d.startsWith("3")) return `57${d}`;
  if (d.length >= 11 && d.length <= 15) return d;
  return null;
}

/** Baja un archivo que llegó por WhatsApp (nota de voz, foto…) con su identificador de Meta. */
export async function descargarMedia(id: string): Promise<{ datos: ArrayBuffer; mime: string } | null> {
  const v = via();
  if (!v || !id) return null;
  try {
    const r = await fetch(`${v.base}/${id}?phone_number_id=${idDelTelefono()}`, { headers: v.llave });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j?.url) return null;
    const f = await fetch(j.url, { headers: v.llave });
    if (!f.ok) return null;
    return { datos: await f.arrayBuffer(), mime: String(j.mime_type ?? "") };
  } catch {
    return null;
  }
}

/** Un archivo que Kapso ya guardó (llega en kapso.media_url del aviso). */
export async function descargarDeKapso(url: string): Promise<{ datos: ArrayBuffer; mime: string } | null> {
  const v = via();
  if (!v || !/^https:\/\/(?:[a-z0-9-]+\.)*kapso\.ai\//i.test(url)) return null;
  try {
    const f = await fetch(url, { headers: v.llave, signal: AbortSignal.timeout(15000) });
    if (!f.ok) return null;
    return { datos: await f.arrayBuffer(), mime: f.headers.get("content-type") ?? "" };
  } catch {
    return null;
  }
}

export type Envio = { ok: boolean; codigo?: number; mensaje?: string };

async function enviar(cuerpo: Record<string, unknown>): Promise<Envio> {
  const v = via();
  const telefono = idDelTelefono();
  if (!v || !telefono) return { ok: false, mensaje: "faltan la llave de WhatsApp (KAPSO_API_KEY o WHATSAPP_TOKEN) o WHATSAPP_PHONE_ID en Netlify" };
  try {
    const r = await fetch(`${v.base}/${telefono}/messages`, {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: { ...v.llave, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...cuerpo }),
    });
    if (r.ok) return { ok: true };
    const j = await r.json().catch(() => ({}));
    return { ok: false, codigo: j?.error?.code, mensaje: j?.error?.message ?? `Meta respondió ${r.status}` };
  } catch {
    return { ok: false, mensaje: "no hubo conexión con Meta" };
  }
}

/** Texto normal. Solo llega si la persona escribió en las últimas 24 horas. */
export function enviarTexto(para: string, texto: string, vistaPrevia = true): Promise<Envio> {
  return enviar({ to: para, type: "text", text: { body: texto.slice(0, 4096), preview_url: vistaPrevia } });
}

/** Marca el mensaje como leído y muestra «escribiendo…» hasta que sale la respuesta (máximo 25 segundos). Si falla, no pasa nada. */
export async function mostrarEscribiendo(idMensaje: string): Promise<void> {
  const v = via();
  const telefono = idDelTelefono();
  if (!v || !telefono || !idMensaje) return;
  try {
    await fetch(`${v.base}/${telefono}/messages`, {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: { ...v.llave, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: idMensaje, typing_indicator: { type: "text" } }),
    });
  } catch {
    // es solo un detalle visual
  }
}

/** Mensaje con hasta 3 botones de respuesta (títulos de máximo 20 caracteres). */
export function enviarBotones(para: string, texto: string, botones: { id: string; titulo: string }[]): Promise<Envio> {
  return enviar({
    to: para,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: texto.slice(0, 1024) },
      action: {
        buttons: botones.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id.slice(0, 256), title: b.titulo.slice(0, 20) } })),
      },
    },
  });
}

/** Plantilla aprobada en WhatsApp Manager (la única forma de escribir después de 24 horas). */
export function enviarPlantilla(para: string, nombre: string, variables: string[], idioma = "es"): Promise<Envio> {
  return enviar({
    to: para,
    type: "template",
    template: {
      name: nombre,
      language: { code: idioma },
      components: [{ type: "body", parameters: variables.map((v) => ({ type: "text", text: v.slice(0, 900) })) }],
    },
  });
}

/** Código de Meta cuando ya pasaron las 24 horas desde el último mensaje de la persona. */
export const FUERA_DE_VENTANA = 131047;
