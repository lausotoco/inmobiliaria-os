import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { conCodigo } from "@/lib/supabase/codigo";

// Páginas públicas que la gente escribe a mano
const ESCRITAS_A_MANO = [
  "/video-inmueble",
  "/inmuebles",
  "/inmobiliaria",
  "/marketing",
  "/plataforma",
  "/oportunidades",
  "/politica-de-datos",
];
/** La dirección sin mayúsculas, tildes, guiones, espacios, barra final ni «s» final. */
const enSimple = (ruta: string) =>
  ruta.toLowerCase().normalize("NFD").replace(/[^a-z0-9/]/g, "").replace(/\/+$/, "").replace(/s$/, "");

/** «/Video inmuebles/» → «/video-inmueble»: quien se equivoca por poco llega a la página, no a iniciar sesión. */
function paginaParecida(ruta: string): string | null {
  try {
    const simple = enSimple(decodeURIComponent(ruta));
    return ESCRITAS_A_MANO.find((p) => p !== ruta && enSimple(p) === simple) ?? null;
  } catch {
    return null; // dirección mal formada
  }
}

/**
 * Refresca la sesión en cada petición y protege las rutas privadas.
 * Rutas públicas: /login, /registro-broker, /recuperar, /nueva-clave
 * y los portafolios /p/[token].
 * Regla de roles:
 *  - rol 'broker' (o sin perfil) → SOLO puede estar en /broker
 *  - cualquier otro rol (owner, agente, etc.) → zona privada normal,
 *    después de escribir el código del celular en /codigo
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: { name: string; value: string; options: CookieOptions }[]
        ) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const esPublica =
    path === "/" ||
    path === "/brokers" ||
    // Páginas de las tres marcas del ecosistema y sus videos
    path === "/inmobiliaria" ||
    path === "/plataforma" ||
    path === "/marketing" ||
    path === "/video-inmueble" ||
    path.startsWith("/reels/") ||
    path.startsWith("/para/") ||
    path === "/login" ||
    path === "/registro-broker" ||
    path === "/recuperar" ||
    path === "/nueva-clave" ||
    path === "/oportunidades" ||
    path.startsWith("/api/telegram") ||
    // Webhook del WhatsApp de KYRELO (Meta lo firma; la ruta revisa la firma)
    path.startsWith("/api/whatsapp") ||
    // Buscador de portales (lo llama el Mac de Laura sin sesión; la ruta exige BUSCADOR_KEY)
    path.startsWith("/api/buscador") ||
    // Video por inmueble: cada ruta revisa la sesión y el dueño del video;
    // Wompi avisa los pagos sin sesión (con firma).
    path.startsWith("/api/videos") ||
    path.startsWith("/api/wompi") ||
    // El video se empieza sin cuenta: la cuenta se crea al pedir la vista
    // previa. Si el video es de otro, la página manda a iniciar sesión.
    path === "/broker/videos/nuevo" ||
    /^\/broker\/videos\/[0-9a-f-]{36}$/i.test(path) ||
    path.startsWith("/legal") ||
    // Landings de captación de compradores (tráfico pagado: nunca pueden pedir login)
    path.startsWith("/casas/") ||
    path.startsWith("/api/leads") ||
    path === "/gracias" ||
    path === "/politica-de-datos" ||
    path === "/verificacion" ||
    path.startsWith("/p/") ||
    path.startsWith("/acuerdo/") ||
    path === "/inmuebles" ||
    path.startsWith("/inmuebles/") ||
    path === "/sitemap.xml" ||
    path === "/robots.txt";

  const parecida = esPublica ? null : paginaParecida(path);
  if (parecida) {
    const url = request.nextUrl.clone(); // conserva los datos de la campaña (utm)
    url.pathname = parecida;
    return NextResponse.redirect(url);
  }

  if (!user && !esPublica) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Desde el portal del agente (ej. un enlace a su video) vuelve ahí después de entrar
    url.search = path.startsWith("/broker/") ? `?siguiente=${encodeURIComponent(path)}` : "";
    return NextResponse.redirect(url);
  }

  if (user) {
    // Lee el rol. Si no hay perfil legible, por seguridad se trata
    // como broker (acceso mínimo, nunca entra a la zona privada).
    const { data: perfil } = await supabase
      .from("profiles")
      .select("rol")
      .eq("id", user.id)
      .maybeSingle();
    const esInterno = !!perfil && perfil.rol !== "broker";
    const faltaCodigo = esInterno && !(await conCodigo(supabase));

    // Deja pasar /nueva-clave aunque haya sesión (viene del enlace de reset)
    if (path === "/nueva-clave") {
      return supabaseResponse;
    }

    // Con sesión iniciada, login/registro/recuperar redirigen a su casa
    if (path === "/login" || path === "/registro-broker" || path === "/recuperar") {
      const url = request.nextUrl.clone();
      url.pathname = faltaCodigo ? "/codigo" : esInterno ? "/dashboard" : "/broker";
      return NextResponse.redirect(url);
    }

    // El equipo entra con contraseña y código: sin el código solo ve lo público
    if (esInterno && !esPublica && faltaCodigo !== (path === "/codigo")) {
      const url = request.nextUrl.clone();
      url.pathname = faltaCodigo ? "/codigo" : "/dashboard";
      url.search = "";
      return NextResponse.redirect(url);
    }

    // Quien NO es interno solo puede estar en /broker
    if (!esInterno && !path.startsWith("/broker") && !esPublica) {
      const url = request.nextUrl.clone();
      url.pathname = "/broker";
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}
