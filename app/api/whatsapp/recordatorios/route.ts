// La revisión de cada hora (netlify/functions/recordatorios.mts) entra por aquí.
// Solo la deja pasar una clave sacada de la llave de Telegram, que vive en Netlify.
import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { revisarSilencios } from "@/lib/asistente/whatsapp";
import { mandarParte, revisarIntereses, revisarPendientes } from "@/lib/asistente/pendientes";
import { limpiarInvitados } from "@/lib/videos/servidor";

export const dynamic = "force-dynamic";

function claveValida(dada: string | null): boolean {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || !dada) return false;
  const esperada = createHash("sha256").update(`${token}|recordatorios`).digest("hex");
  const a = Buffer.from(esperada);
  const b = Buffer.from(dada);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!claveValida(req.headers.get("x-kyrelo-clave"))) return NextResponse.json({ ok: false }, { status: 401 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ ok: false, mensaje: "falta Supabase" }, { status: 500 });
  // Una que falle no deja sin correr a las demás
  const avisos: Record<string, unknown> = {};
  for (const [que, revisar] of Object.entries({ parte: mandarParte, silencios: revisarSilencios, pendientes: revisarPendientes, intereses: revisarIntereses })) {
    avisos[que] = await revisar(admin).catch((e: unknown) => {
      console.error(`revisión de ${que}:`, (e as Error)?.message);
      return "falló";
    });
  }
  // De paso, se limpian los videos sin cuenta abandonados (cuida el espacio gratis)
  await limpiarInvitados(admin).catch((e) => console.error("limpieza de videos:", (e as Error)?.message));
  return NextResponse.json({ ok: true, avisos });
}
