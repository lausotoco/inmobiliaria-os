// Candado de las herramientas internas. Solo para el servidor.

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { conCodigo } from "@/lib/supabase/codigo";

const ORG_ID = "00000000-0000-0000-0000-000000000001"; // Mi Inmobiliaria

/** null si quien pide es del equipo de KYRELO; si no, la respuesta de rechazo. Lo que no se puede confirmar se rechaza. */
export async function soloEquipo(): Promise<NextResponse | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ mensaje: "Inicia sesión para continuar." }, { status: 401 });
  const { data: perfil } = await supabase.from("profiles").select("rol, organization_id").eq("id", user.id).maybeSingle();
  if (!perfil?.rol || perfil.rol === "broker" || perfil.organization_id !== ORG_ID)
    return NextResponse.json({ mensaje: "Esta herramienta es solo para el equipo de KYRELO." }, { status: 403 });
  if (!(await conCodigo(supabase))) return NextResponse.json({ mensaje: "Vuelve a entrar y escribe el código de tu celular." }, { status: 401 });
  return null;
}
