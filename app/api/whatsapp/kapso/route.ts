// /api/whatsapp/kapso · los avisos de WhatsApp cuando el número está conectado con Kapso.
// Kapso conecta el mismo número de la app WhatsApp Business: Laura sigue escribiendo desde su
// celular y aquí llegan los mensajes, firmados con KAPSO_WEBHOOK_SECRET.
//  · mensaje de una persona → lo atiende el asistente, si le toca (lib/asistente/whatsapp.ts)
//  · mensaje que Laura escribió en su celular → el asistente se calla en ese chat
// Los pedidos de video por WhatsApp no pasan por aquí: necesitan la conexión directa con Meta.

import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { firmaKapsoValida, idDelTelefono, numeroLocal } from "@/lib/whatsapp";
import type { MensajeWa } from "@/lib/videos/whatsapp";
import { atenderPersona, avisarNuevo, lauraEscribio, leToca } from "@/lib/asistente/whatsapp";
import { seguirAparte } from "@/lib/aparte";
import { avisarLauraBotones, escaparHtml } from "@/lib/telegram";
import { claveDe, seExcede } from "@/lib/limites";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Kapso espera máximo 10 segundos: se le contesta de una vez y el asistente sigue trabajando aparte.

// Lo que espera antes de contestar, por si la persona escribe en varios mensajes seguidos
const ESPERA = 5000;

export async function POST(req: NextRequest) {
  const crudo = await req.text();
  if (!firmaKapsoValida(crudo, req.headers.get("x-webhook-signature"))) return new NextResponse("Firma no válida", { status: 401 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ ok: true });

  let aviso: any;
  try {
    aviso = JSON.parse(crudo);
  } catch {
    return NextResponse.json({ ok: true });
  }
  const telefono = idDelTelefono();
  if (telefono && aviso?.phone_number_id && String(aviso.phone_number_id) !== telefono) return NextResponse.json({ ok: true });

  const evento = req.headers.get("x-webhook-event") ?? "";
  const m = aviso?.message;
  const k = m?.kapso ?? {};
  if (!m?.id) return NextResponse.json({ ok: true });

  // Un mensaje de Rafael que WhatsApp aceptó y después no entregó. Va antes de lo que sale, porque también cuenta como salida
  if (evento === "whatsapp.message.failed") {
    const para = String(m.to ?? aviso?.conversation?.phone_number ?? "").replace(/\D/g, "");
    if (para && !(await seExcede(admin, [{ clave: claveDe("rafael-no-llego", para), maximo: 1, horas: 6 }])))
      await avisarLauraBotones(`<b>WhatsApp: un mensaje no le llegó a ${escaparHtml(String(aviso?.conversation?.contact_name || numeroLocal(para)))}</b>\n${escaparHtml(numeroLocal(para))}\nEscríbele tú desde tu celular.`, [[{ text: "Abrir el chat", url: `https://wa.me/${para}` }]]);
    return NextResponse.json({ ok: true });
  }
  // Lo que sale: solo importa lo que escribió Laura desde la app
  if (k.direction === "outbound" || evento === "whatsapp.message.sent") {
    const para = String(m.to ?? aviso?.conversation?.phone_number ?? "").replace(/\D/g, "");
    // Un 👍 suyo a un mensaje no es una respuesta: Rafael sigue
    if (k.origin === "business_app" && para && m.type !== "reaction") await lauraEscribio(admin, para, String(m.text?.body ?? k.content ?? "mensaje"));
    return NextResponse.json({ ok: true });
  }
  if (evento !== "whatsapp.message.received") return NextResponse.json({ ok: true });

  // Los chats viejos que Kapso importó al conectar el número no se contestan
  const hace = Date.now() - Number(m.timestamp ?? 0) * 1000;
  if (k.origin === "history_sync" || (m.timestamp && hace > 12 * 60 * 60 * 1000)) return NextResponse.json({ ok: true });

  // La nota de voz llega transcrita por Kapso; si no, se transcribe como siempre
  const mensaje: MensajeWa = { ...m, from: String(m.from ?? aviso?.conversation?.phone_number ?? "").replace(/\D/g, "") };
  const voz = String(k.transcript?.text ?? "").trim();
  if (m.type === "audio" && voz) {
    mensaje.type = "text";
    mensaje.text = { body: `[nota de voz] ${voz}` };
  }
  if (!voz && k.media_url) (mensaje as { kapso_media_url?: string }).kapso_media_url = String(k.media_url);
  if (!mensaje.from || !(await leToca(admin, mensaje, aviso?.conversation?.kapso?.last_outbound_at))) {
    await avisarNuevo(admin, mensaje, aviso?.conversation);
    return NextResponse.json({ ok: true });
  }

  // Si Kapso repite el aviso, el mensaje se atiende una sola vez
  const { error: repetido } = await admin.from("whatsapp_mensajes").insert({ id: mensaje.id, numero: mensaje.from, tipo: m.type, ...(m.type === "image" ? { media: { id: m.image?.id, mime: m.image?.mime_type, kapso: k.media_url } } : {}) }).select("id");
  // Solo «ya existe» es un repetido. Si la base no contestó, Kapso lo vuelve a mandar en vez de perderse
  if (repetido) return repetido.code === "23505" ? NextResponse.json({ ok: true }) : new NextResponse("La base no contestó", { status: 500 });

  const nombre = String(aviso?.conversation?.contact_name ?? "");
  const seguir = seguirAparte();
  if (seguir) seguir(atenderPersona(admin, mensaje, nombre, ESPERA));
  else await atenderPersona(admin, mensaje, nombre);
  return NextResponse.json({ ok: true });
}
