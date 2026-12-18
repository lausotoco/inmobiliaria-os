// La revisión de cada hora (netlify/functions/recordatorios.mts) entra por aquí.
// Solo la deja pasar una clave sacada de la llave de Telegram, que vive en Netlify.
import { NextRequest, NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { revisarSilencios } from "@/lib/asistente/whatsapp";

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
  const avisos = await revisarSilencios(admin);
  return NextResponse.json({ ok: true, avisos });
}
