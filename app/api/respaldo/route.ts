// app/api/respaldo — la copia de los datos, por partes. Solo la dueña de KYRELO.

import { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { conCodigo } from "@/lib/supabase/codigo";
import { createAdminClient } from "@/lib/supabase/admin";
import { avisarLaura } from "@/lib/telegram";
import { fallo, sinCache } from "@/lib/videos/servidor";
import { claveDeTabla, darPermiso, filasDe, permisoValido, tablasDeLaCopia } from "@/lib/respaldo";

export const dynamic = "force-dynamic";

const ORG_ID = "00000000-0000-0000-0000-000000000001"; // Mi Inmobiliaria
const FOTOS = "propiedades";
const POR_CARPETA = 1000;

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fallo(401, "Inicia sesión para continuar.");
  const admin = createAdminClient();
  if (!admin) return fallo(500, "Falta configurar el servidor.");
  const { data: perfil } = await admin.from("profiles").select("rol, organization_id").eq("id", user.id).maybeSingle();
  if (perfil?.rol !== "owner" || perfil.organization_id !== ORG_ID) return fallo(403, "La copia solo la puede descargar la dueña de KYRELO.");
  if (!(await conCodigo(supabase))) return fallo(401, "Vuelve a entrar y escribe el código de tu celular.");

  const c = await req.json().catch(() => ({}));
  if (c.accion === "empezar") {
    // Sin aviso no hay copia: es la forma de saber si alguien más entró con tu cuenta
    const avisado = await avisarLaura("<b>Se está descargando una copia de los datos de KYRELO</b>\nDesde el panel, con tu cuenta. Si no fuiste tú, cambia ya la contraseña de la plataforma y avísale a Claude.");
    if (!avisado) return fallo(503, "No pude mandarte el aviso por Telegram, y sin aviso no se baja la copia. Inténtalo en unos minutos; si sigue igual, avísale a Claude.");
    return sinCache({ permiso: darPermiso(user.id), tablas: Object.keys(await tablasDeLaCopia()).sort() });
  }
  if (!permisoValido(user.id, c.permiso)) return fallo(403, "La descarga se venció. Empieza de nuevo.");

  const desde = Math.max(0, Math.floor(Number(c.desde) || 0));
  try {
    if (c.accion === "tabla") {
      const tabla = String(c.tabla);
      const clave = await claveDeTabla(tabla);
      if (!clave) return fallo(404, "Esa tabla no existe.");
      return sinCache((await filasDe(admin, tabla, clave, desde)) ?? { filas: [], total: 0, noExiste: true });
    }
    if (c.accion === "cuentas") {
      const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (error) throw new Error(error.message);
      return sinCache({
        filas: data.users.map((u) => ({ id: u.id, email: u.email, phone: u.phone, created_at: u.created_at, email_confirmed_at: u.email_confirmed_at, last_sign_in_at: u.last_sign_in_at, user_metadata: u.user_metadata })),
      });
    }
    if (c.accion === "carpeta") {
      const carpeta = String(c.carpeta ?? "");
      const { data, error } = await admin.storage.from(FOTOS).list(carpeta, { limit: POR_CARPETA, offset: desde, sortBy: { column: "name", order: "asc" } });
      if (error) throw new Error(error.message);
      const ruta = (n: string) => (carpeta ? `${carpeta}/${n}` : n);
      return sinCache({
        carpetas: data.filter((a) => !a.id).map((a) => ruta(a.name)),
        fotos: data.filter((a) => a.id).map((a) => ({ ruta: ruta(a.name), url: admin.storage.from(FOTOS).getPublicUrl(ruta(a.name)).data.publicUrl })),
        sigue: data.length === POR_CARPETA ? desde + POR_CARPETA : null,
      });
    }
  } catch (e) {
    const parte = c.accion === "tabla" ? String(c.tabla) : c.accion === "cuentas" ? "cuentas de acceso" : "fotos";
    console.error("respaldo:", parte, (e as Error)?.message);
    return fallo(500, `No se pudo leer «${parte}» (${String((e as Error)?.message).slice(0, 80)}). Mándale esta pantalla a Claude.`);
  }
  return fallo(400, "Acción no válida.");
}
