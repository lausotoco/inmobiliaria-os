// /api/videos/[id] · lo que hace el agente con un video.
//  GET   → el video, sus tomas, el precio y la hora de entrega
//  PATCH → guarda la ficha, el estilo y la voz en off (solo sin enviar o por regrabar)
//  POST  → { accion }: firmar_subida · registrar_toma · borrar_toma ·
//          firmar_logo · registrar_logo · enviar · descartar
// Sin cuenta (navegador que empezó el borrador, o con el enlace de WhatsApp) se
// puede todo, menos descartar con solo el enlace: al pedir la vista previa deja su nombre y su WhatsApp, y el pago va
// por WhatsApp. No se pide registro (8 oct 2026).

import { NextRequest } from "next/server";
import {
  BUCKET_ENTREGAS,
  BUCKET_TOMAS,
  archivosDeToma,
  borrarArchivos,
  cambiarVideo,
  cargarVideo,
  carpetasDe,
  fallo,
  enlaceAgente,
  huellaRed,
  nombreAgente,
  origenDe,
  pesoArchivo,
  recalcularPesoTomas,
  sinCache,
  soloPorEnlace,
  visitante,
  type Visitante,
} from "@/lib/videos/servidor";
import { configWompi, precioDesbloqueo } from "@/lib/videos/wompi";
import { avisarLaura, escaparHtml } from "@/lib/telegram";
import { lanzarMotor } from "@/lib/videos/motor";
import { TOPES, avisarUnaVez, claveDe, hayEspacio, seExcede } from "@/lib/limites";
import {
  CASILLAS,
  CASILLA_RECORRIDO,
  ESTADOS_SIN_PAGAR,
  MAX_BYTES_RECORRIDO,
  MAX_MB_RECORRIDO,
  partesDe,
  rutaParte,
  ESTILOS,
  PREVIAS_PORTADA,
  MAX_BYTES_ARCHIVO,
  MAX_BYTES_LOGO,
  MAX_PREVIAS_SIN_PAGAR,
  MIMES_IMAGEN,
  MIMES_VIDEO,
  MINIMO_TOMAS,
  MAX_MB_ARCHIVO,
  MAX_BYTES_FOTO,
  MIN_FOTOS,
  esCasillaFoto,
  TIPOS_INMUEBLE,
  casillasDe,
  codigoVideo,
  dentroDelHorario,
  entregaEstimada,
  esCasillaValida,
  MAX_DESCRIPCION,
  CASILLAS_APOYO,
  extensionSegura,
  faltantesFicha,
  formatoEntrega,
  obligatoriasDe,
  tituloVideo,
  type Ficha,
} from "@/lib/videos/config";

export const dynamic = "force-dynamic";

const EDITABLE = ["borrador", "rechazado"];

type Ctx = { params: Promise<{ id: string }> };

// ── Ficha: solo se guardan los campos conocidos, con su tipo ──
const num = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const txt = (v: unknown, max = 120) => (typeof v === "string" ? v.slice(0, max) : "");
const color = (v: unknown, defecto: string) =>
  typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : defecto;

function limpiarFicha(entrada: any, anterior: Ficha): Ficha {
  const f = entrada ?? {};
  const tipo = TIPOS_INMUEBLE.some((t) => t.v === f.tipo) ? f.tipo : undefined;
  return {
    tipo,
    operacion: f.operacion === "venta" || f.operacion === "arriendo" ? f.operacion : undefined,
    precio: num(f.precio),
    area_construida: num(f.area_construida),
    area_privada: num(f.area_privada),
    habitaciones: num(f.habitaciones),
    banos: num(f.banos),
    parqueaderos: num(f.parqueaderos),
    deposito: !!f.deposito,
    piso: num(f.piso),
    ascensor: !!f.ascensor,
    estrato: num(f.estrato),
    administracion: num(f.administracion),
    municipio: txt(f.municipio, 60),
    barrio: txt(f.barrio, 80),
    diferenciales: Array.isArray(f.diferenciales)
      ? f.diferenciales.slice(0, 3).map((d: unknown) => txt(d, 90))
      : ["", "", ""],
    descripcion: txt(f.descripcion, MAX_DESCRIPCION),
    nombre_marca: txt(f.nombre_marca, 80),
    whatsapp: txt(f.whatsapp, 20),
    // Contacto del agente sin cuenta: solo cambia al enviar
    aviso_nombre: anterior.aviso_nombre,
    aviso_whatsapp: anterior.aviso_whatsapp,
    aviso_acepto_at: anterior.aviso_acepto_at,
    // El logo solo cambia con registrar_logo (se revisa que el archivo exista)
    logo_ruta: anterior.logo_ruta ?? null,
    color_principal: color(f.color_principal, "#1A1A18"),
    color_secundario: color(f.color_secundario, "#B87333"),
    permiso_propietario: !!f.permiso_propietario,
  };
}

/** Comienzo de un texto (cortado en una palabra) para mostrarlo antes de pagar. */
function adelanto(texto: string | null | undefined, largo = 110): string | null {
  const t = (texto ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length <= largo) return t;
  const corte = t.lastIndexOf(" ", largo);
  return t.slice(0, corte > 40 ? corte : largo).replace(/[,.;:·\-]+$/, "") + "…";
}

/**
 * Lo que el agente ve del paquete antes de pagar: las copias pequeñas y con marca
 * de las portadas, y el comienzo de cada texto (el resto nunca sale del servidor).
 */
async function paqueteEnVistaPrevia(s: Visitante, video: Record<string, any>) {
  if (video.estado !== "vista_previa") return null;
  const entregas = (video.entregas ?? {}) as Record<string, { ruta?: string }>;
  const portadas: { tipo: string; url: string }[] = [];
  for (const [tipo, previa] of Object.entries(PREVIAS_PORTADA)) {
    const ruta = entregas[previa]?.ruta;
    if (!ruta) continue;
    const { data } = await s.admin.storage.from(BUCKET_ENTREGAS).createSignedUrl(ruta, 600);
    if (data?.signedUrl) portadas.push({ tipo, url: data.signedUrl });
  }
  return {
    portadas,
    textos: { corto: adelanto(video.texto_corto), largo: adelanto(video.texto_largo) },
    con_anuncio: !!entregas.final_anuncio?.ruta,
  };
}

async function enlaceLogo(s: Visitante, ruta?: string | null) {
  if (!ruta) return null;
  const { data } = await s.admin.storage.from(BUCKET_TOMAS).createSignedUrl(ruta, 600);
  return data?.signedUrl ?? null;
}

/** La ficha, sin el contacto del agente para quien solo tiene el enlace. */
function fichaVisible(s: Visitante, video: Record<string, any>) {
  const ficha = { ...((video.ficha ?? {}) as Ficha & { nota_desbloqueo?: string }) };
  if (!s.esInterno) delete ficha.nota_desbloqueo;
  if (soloPorEnlace(s, video)) for (const k of ["aviso_nombre", "aviso_whatsapp", "aviso_acepto_at"] as const) delete ficha[k];
  return ficha;
}

/** Sin cuenta, un video ajeno pide entrar (puede ser el de un agente que no ha iniciado sesión). */
const noEncontrado = (s: Visitante) =>
  s.userId ? fallo(404, "No encontramos este video.") : fallo(401, "Inicia sesión para ver este video.", { entrar: true });

export async function GET(_req: NextRequest, { params: ruta }: Ctx) {
  const params = await ruta;
  const s = await visitante();
  if (s instanceof Response) return s;
  const video = await cargarVideo(s, params.id);
  if (!video) return noEncontrado(s);

  const { data: tomas } = await s.admin
    .from("tomas_inmueble")
    .select("id, casilla, nombre_archivo, tamano, duracion, ancho, alto, revision, observaciones, miniatura, partes, created_at")
    .eq("video_id", video.id);
  const { data: perfil } = video.agente_id
    ? await s.admin.from("profiles").select("nombre, empresa, email").eq("id", video.agente_id).maybeSingle()
    : { data: null };
  const { data: pagos } = await s.admin
    .from("pagos")
    .select("id, estado, monto, creado_en, aprobado_en")
    .eq("video_id", video.id)
    .order("creado_en", { ascending: false })
    .limit(5);

  const entregas = (video.entregas ?? {}) as Record<string, unknown>;
  const enviado = video.enviado_at ? new Date(video.enviado_at) : null;
  return sinCache({
    video: {
      id: video.id,
      codigo: codigoVideo(video.id),
      ficha: fichaVisible(s, video),
      estilo: video.estilo,
      voz_en_off: video.voz_en_off,
      estado: video.estado,
      motivo_rechazo: video.motivo_rechazo,
      enviado_at: video.enviado_at,
      edicion_at: video.edicion_at,
      vista_previa_at: video.vista_previa_at,
      desbloqueado_en: video.desbloqueado_en,
      metodo: video.metodo,
      texto_corto: video.estado === "desbloqueado" ? video.texto_corto : null,
      texto_largo: video.estado === "desbloqueado" ? video.texto_largo : null,
      tiene_vista_previa: !!video.ruta_vista_previa,
      entregas_listas: Object.keys(entregas).filter((k) => k !== "vista_previa"),
      paquete: await paqueteEnVistaPrevia(s, video),
      tomas_borradas: !!video.tomas_borradas_at,
    },
    tomas: tomas ?? [],
    logo_url: await enlaceLogo(s, (video.ficha as Ficha)?.logo_ruta),
    nombre_agente: nombreAgente(perfil, perfil?.email ?? undefined),
    // Sin cuenta: el aviso y el pago van por WhatsApp. El precio se muestra
    // desde que pide la vista previa (no hay precios en la página pública).
    sin_cuenta: !video.agente_id,
    puede_descartar: !soloPorEnlace(s, video),
    precio: video.agente_id || video.estado !== "borrador" ? precioDesbloqueo() : null,
    pago_en_linea: !!configWompi() && !!video.agente_id,
    pagos: pagos ?? [],
    entrega: enviado ? formatoEntrega(entregaEstimada(enviado)) : null,
    entrega_si_envia_ahora: formatoEntrega(entregaEstimada(new Date())),
    dentro_horario: dentroDelHorario(),
  });
}

export async function PATCH(req: NextRequest, { params: ruta }: Ctx) {
  const params = await ruta;
  const s = await visitante();
  if (s instanceof Response) return s;
  const video = await cargarVideo(s, params.id);
  if (!video) return noEncontrado(s);
  if (!EDITABLE.includes(video.estado)) return fallo(409, "Este video ya se envió: no se puede cambiar la ficha.");

  const cuerpo = await req.json().catch(() => ({}));
  const cambios: Record<string, unknown> = {};
  if (cuerpo.ficha) cambios.ficha = limpiarFicha(cuerpo.ficha, (video.ficha ?? {}) as Ficha);
  if (typeof cuerpo.estilo === "string" && ESTILOS.some((e) => e.v === cuerpo.estilo)) cambios.estilo = cuerpo.estilo;
  if (typeof cuerpo.voz_en_off === "boolean") cambios.voz_en_off = cuerpo.voz_en_off;
  if (Object.keys(cambios).length === 0) return sinCache({ ok: true });

  const r = await cambiarVideo(s.admin, video.id, EDITABLE, cambios);
  if (!r.ok) return fallo(409, r.mensaje);
  return sinCache({ ok: true, ficha: fichaVisible(s, r.video) });
}

/** Freno antes de dar permisos de subida: cuánto cabe y cuánto lleva hoy este pedido, esta conexión o esta cuenta. */
async function frenoSubida(s: Visitante, req: NextRequest, videoId: string, bytes: number, archivos = 1) {
  if (!(await hayEspacio(s.admin, bytes)))
    return fallo(503, "En este momento no podemos recibir más material por aquí. Escríbenos por WhatsApp y te ayudamos.");
  if (s.esInterno) return null;
  const red = s.userId ? null : huellaRed(req);
  const par = (que: string, quien: string, maxArchivos: number, maxBytes: number) => [
    { clave: claveDe(`archivos-${que}`, quien), cuanto: archivos, maximo: maxArchivos },
    { clave: claveDe(`bytes-${que}`, quien), cuanto: bytes, maximo: maxBytes },
  ];
  const pasado = await seExcede(s.admin, [
    ...par("pedido", videoId, TOPES.archivosPedido, TOPES.bytesPedido),
    ...(s.userId ? par("cuenta", s.userId, TOPES.archivosCuenta, TOPES.bytesCuenta) : []),
    ...(red ? par("conexion", red, TOPES.archivosConexion, TOPES.bytesConexion) : []),
    ...(red ? [{ clave: claveDe("archivos-conexion-2h", red), cuanto: archivos, maximo: TOPES.archivosConexion2h, horas: 2 }] : []),
  ]);
  if (!pasado && (await seExcede(s.admin, [{ clave: s.userId ? "bytes-total-cuentas" : "bytes-total", cuanto: archivos * MAX_BYTES_ARCHIVO, maximo: TOPES.bytesTotal, horas: 2 }]))) {
    await avisarUnaVez(s.admin, "bytes-total", 6, "<b>Están pidiendo subir demasiado material de video</b>\nPor ahora dejé de recibir más; se abre solo en un par de horas. Puede ser un robot. Si te escribe un agente, recíbele el material por WhatsApp.");
    return fallo(503, "En este momento no podemos recibir más material por aquí. Escríbenos por WhatsApp y te ayudamos.");
  }
  return pasado ? fallo(429, "Hoy ya se subió mucho material para este video. Escríbenos por WhatsApp y te ayudamos a terminarlo.") : null;
}

export async function POST(req: NextRequest, { params: ruta }: Ctx) {
  const params = await ruta;
  const s = await visitante();
  if (s instanceof Response) return s;
  const video = await cargarVideo(s, params.id);
  if (!video) return noEncontrado(s);
  const cuerpo = await req.json().catch(() => ({}));
  const accion = String(cuerpo.accion ?? "");
  const ficha = (video.ficha ?? {}) as Ficha;
  const carpetas = carpetasDe({ id: video.id, agente_id: video.agente_id });
  const carpeta = carpetas.tomas;
  // Lo que se subió antes de crear la cuenta sigue en la carpeta de invitados
  const carpetasValidas = [carpeta, carpetasDe({ id: video.id, agente_id: null }).tomas];

  switch (accion) {
    // ── 1. Pedir permiso para subir una toma (enlace firmado de un solo uso) ──
    case "firmar_subida": {
      if (!EDITABLE.includes(video.estado)) return fallo(409, "Este video ya se envió.");
      const casilla = String(cuerpo.casilla ?? "");
      if (!esCasillaValida(casilla)) return fallo(400, "Casilla desconocida.");
      const mime = String(cuerpo.mime ?? "");
      const tamano = Number(cuerpo.tamano ?? 0);
      // Solo fotos: cada foto llega ya comprimida desde el navegador
      if (esCasillaFoto(casilla)) {
        if (!MIMES_IMAGEN.includes(mime)) return fallo(400, "Esa foto no se puede usar. Sube fotos JPG o PNG.");
        if (!(tamano > 0) || tamano > MAX_BYTES_FOTO) return fallo(400, "La foto pesa demasiado. Inténtalo con otra.");
        const freno = await frenoSubida(s, req, video.id, tamano);
        if (freno) return freno;
        const rutaFoto = `${carpeta}/${casilla}-${Date.now()}.${extensionSegura(mime)}`;
        const { data, error } = await s.admin.storage.from(BUCKET_TOMAS).createSignedUploadUrl(rutaFoto);
        if (error || !data) return fallo(500, "No se pudo preparar la subida. Inténtalo de nuevo.");
        return sinCache({ url: data.signedUrl, ruta: rutaFoto });
      }
      // Material de apoyo (11 oct 2026): foto o video, sin requisitos de calidad ni duración
      const apoyo = CASILLAS_APOYO.includes(casilla);
      if (apoyo && MIMES_IMAGEN.includes(mime)) {
        if (!(tamano > 0) || tamano > MAX_BYTES_FOTO) return fallo(400, "La foto pesa demasiado. Inténtalo con otra.");
        const freno = await frenoSubida(s, req, video.id, tamano);
        if (freno) return freno;
        const rutaFoto = `${carpeta}/${casilla}-${Date.now()}.${extensionSegura(mime)}`;
        const { data, error } = await s.admin.storage.from(BUCKET_TOMAS).createSignedUploadUrl(rutaFoto);
        if (error || !data) return fallo(500, "No se pudo preparar la subida. Inténtalo de nuevo.");
        return sinCache({ url: data.signedUrl, ruta: rutaFoto });
      }
      if (!MIMES_VIDEO.includes(mime)) return fallo(400, apoyo ? "Sube una foto o un video." : "Ese archivo no es un video que podamos usar. Sube un MP4 o MOV.");
      const ruta = `${carpeta}/${casilla}-${Date.now()}.${extensionSegura(mime)}`;
      // Recorrido completo (y videos de apoyo): un video grande que se sube en partes de 45 MB
      if (casilla === CASILLA_RECORRIDO || apoyo) {
        if (!(tamano > 0) || tamano > MAX_BYTES_RECORRIDO)
          return fallo(400, `El video pesa más de ${MAX_MB_RECORRIDO} MB. Grábalo en 1080p (no en 4K) y en 1 a 3 minutos.`);
        const partes = partesDe(tamano);
        const freno = await frenoSubida(s, req, video.id, tamano, partes);
        if (freno) return freno;
        const urls: string[] = [];
        for (let i = 0; i < partes; i++) {
          const { data, error } = await s.admin.storage.from(BUCKET_TOMAS).createSignedUploadUrl(rutaParte(ruta, i));
          if (error || !data) return fallo(500, "No se pudo preparar la subida. Inténtalo de nuevo.");
          urls.push(data.signedUrl);
        }
        return sinCache({ urls, ruta, partes });
      }
      if (!(tamano > 0) || tamano > MAX_BYTES_ARCHIVO)
        return fallo(400, `La toma pesa más de ${MAX_MB_ARCHIVO} MB. Graba en 1080p y de 6 a 10 segundos.`);
      const freno = await frenoSubida(s, req, video.id, tamano);
      if (freno) return freno;
      const { data, error } = await s.admin.storage.from(BUCKET_TOMAS).createSignedUploadUrl(ruta);
      if (error || !data) return fallo(500, "No se pudo preparar la subida. Inténtalo de nuevo.");
      return sinCache({ url: data.signedUrl, ruta });
    }

    // ── 2. Registrar la toma ya subida, con lo que encontró la revisión ──
    case "registrar_toma": {
      if (!EDITABLE.includes(video.estado)) return fallo(409, "Este video ya se envió.");
      const casilla = String(cuerpo.casilla ?? "");
      const ruta = String(cuerpo.ruta ?? "");
      if (!esCasillaValida(casilla) || !carpetasValidas.some((c) => ruta.startsWith(`${c}/${casilla}-`)) || ruta.includes(".."))
        return fallo(400, "Ruta de la toma no válida.");
      const enPartes = casilla === CASILLA_RECORRIDO || (CASILLAS_APOYO.includes(casilla) && Number(cuerpo.partes ?? 0) > 0);
      const partes = enPartes ? Math.min(20, Math.max(1, Math.floor(Number(cuerpo.partes ?? 1)))) : 0;
      let peso = 0;
      for (const archivo of archivosDeToma({ ruta, partes })) {
        const p = await pesoArchivo(s.admin, BUCKET_TOMAS, archivo);
        if (p === null) return fallo(400, "No encontramos el archivo completo. Vuelve a subir el video.");
        peso += p;
      }

      const revision = ["ok", "advertencia", "sin_revisar"].includes(cuerpo.revision) ? cuerpo.revision : "sin_revisar";
      const observaciones = Array.isArray(cuerpo.observaciones)
        ? cuerpo.observaciones.slice(0, 6).map((o: unknown) => txt(o, 200))
        : [];
      const { data: guardadas } = await s.admin.from("tomas_inmueble").select("id, casilla, ruta, partes, tamano").eq("video_id", video.id);
      const anterior = (guardadas ?? []).find((t) => t.casilla === casilla);
      const otras = (guardadas ?? []).filter((t) => t.casilla !== casilla).reduce((n, t) => n + Number(t.tamano ?? 0), 0);
      if (otras + peso > TOPES.materialPedido) {
        if (anterior?.ruta !== ruta) await borrarArchivos(s.admin, BUCKET_TOMAS, archivosDeToma({ ruta, partes }));
        return fallo(400, "El material de este video ya pesa demasiado. Quita algo que no necesites o sube un video más corto.");
      }
      const fila = {
        partes,
        video_id: video.id,
        casilla,
        ruta,
        nombre_archivo: txt(cuerpo.nombre, 160),
        tamano: peso,
        duracion: num(cuerpo.duracion),
        ancho: num(cuerpo.ancho),
        alto: num(cuerpo.alto),
        revision,
        observaciones,
        miniatura:
          typeof cuerpo.miniatura === "string" &&
          cuerpo.miniatura.startsWith("data:image/jpeg;base64,") &&
          cuerpo.miniatura.length < 40000
            ? cuerpo.miniatura
            : null,
      };
      const { data: guardada, error } = await s.admin
        .from("tomas_inmueble")
        .upsert(fila, { onConflict: "video_id,casilla" })
        .select("id, casilla, nombre_archivo, tamano, duracion, ancho, alto, revision, observaciones, miniatura, created_at");
      if (error || !guardada || guardada.length === 0) return fallo(500, "No se pudo guardar la toma.");
      if (anterior?.ruta && anterior.ruta !== ruta) await borrarArchivos(s.admin, BUCKET_TOMAS, archivosDeToma(anterior));
      await recalcularPesoTomas(s.admin, video.id);
      return sinCache({ toma: guardada[0] });
    }

    case "borrar_toma": {
      if (!EDITABLE.includes(video.estado)) return fallo(409, "Este video ya se envió.");
      const casilla = String(cuerpo.casilla ?? "");
      const { data: toma } = await s.admin
        .from("tomas_inmueble")
        .select("id, ruta, partes")
        .eq("video_id", video.id)
        .eq("casilla", casilla)
        .maybeSingle();
      if (!toma) return sinCache({ ok: true });
      await s.admin.from("tomas_inmueble").delete().eq("id", toma.id).select("id");
      await borrarArchivos(s.admin, BUCKET_TOMAS, archivosDeToma(toma));
      await recalcularPesoTomas(s.admin, video.id);
      return sinCache({ ok: true });
    }

    // ── Logo del agente u oficina (para el cierre del video) ──
    case "firmar_logo": {
      if (!EDITABLE.includes(video.estado)) return fallo(409, "Este video ya se envió.");
      const mime = String(cuerpo.mime ?? "");
      if (!MIMES_IMAGEN.includes(mime)) return fallo(400, "El logo debe ser PNG, JPG o WEBP.");
      const tamano = Number(cuerpo.tamano ?? 0);
      if (!(tamano > 0) || tamano > MAX_BYTES_LOGO) return fallo(400, "El logo pesa más de 5 MB.");
      const freno = await frenoSubida(s, req, video.id, tamano);
      if (freno) return freno;
      const ruta = `${carpetas.marca}/logo-${Date.now()}.${extensionSegura(mime)}`;
      const { data, error } = await s.admin.storage.from(BUCKET_TOMAS).createSignedUploadUrl(ruta);
      if (error || !data) return fallo(500, "No se pudo preparar la subida del logo.");
      return sinCache({ url: data.signedUrl, ruta });
    }

    case "registrar_logo": {
      if (!EDITABLE.includes(video.estado)) return fallo(409, "Este video ya se envió.");
      const ruta = String(cuerpo.ruta ?? "");
      if (!ruta.startsWith(`${carpetas.marca}/logo-`) || ruta.includes(".."))
        return fallo(400, "Ruta del logo no válida.");
      const pesoLogo = await pesoArchivo(s.admin, BUCKET_TOMAS, ruta);
      if (pesoLogo === null) return fallo(400, "No encontramos el logo. Súbelo de nuevo.");
      if (pesoLogo > MAX_BYTES_LOGO) {
        await borrarArchivos(s.admin, BUCKET_TOMAS, [ruta]);
        return fallo(400, "El logo pesa más de 5 MB.");
      }
      const r = await cambiarVideo(s.admin, video.id, EDITABLE, { ficha: { ...ficha, logo_ruta: ruta } });
      if (!r.ok) return fallo(409, r.mensaje);
      return sinCache({ ok: true, logo_url: await enlaceLogo(s, ruta) });
    }

    // ── 3. Enviar a edición: revisa todo y avisa a Laura por Telegram ──
    case "enviar": {
      if (!EDITABLE.includes(video.estado)) return fallo(409, "Este video ya se envió.");
      // Sin cuenta: nombre y WhatsApp para avisarle, con su autorización (Ley 1581)
      let contacto: { aviso_nombre: string; aviso_whatsapp: string; aviso_acepto_at: string } | null = null;
      if (!video.agente_id) {
        const c = cuerpo.contacto ?? {};
        const nombre = txt(c.nombre, 80).trim();
        const digitos = String(c.whatsapp ?? "").replace(/\D/g, "");
        const celular = digitos.length === 12 && digitos.startsWith("57") ? digitos.slice(2) : digitos;
        if (nombre.length < 2) return fallo(400, "Escribe tu nombre.", { contacto: true });
        if (!/^3\d{9}$/.test(celular)) return fallo(400, "Escribe tu WhatsApp de 10 dígitos (ej. 300 123 4567).", { contacto: true });
        if (c.acepto !== true) return fallo(400, "Autoriza el uso de tus datos para avisarte.", { contacto: true });
        contacto = { aviso_nombre: nombre, aviso_whatsapp: celular, aviso_acepto_at: new Date().toISOString() };
      }
      const faltan = faltantesFicha(ficha);
      if (faltan.length) return fallo(400, `Falta en la ficha: ${faltan.join(", ")}.`, { faltan });

      const { data: tomas } = await s.admin
        .from("tomas_inmueble")
        .select("casilla, revision, observaciones, duracion, tamano")
        .eq("video_id", video.id);
      const subidas = new Set((tomas ?? []).map((t) => t.casilla));
      const recorrido = (tomas ?? []).find((t) => t.casilla === CASILLA_RECORRIDO);
      const fotos = (tomas ?? []).filter((t) => esCasillaFoto(t.casilla));
      const conFotos = !recorrido && fotos.length >= MIN_FOTOS;
      if (!recorrido && fotos.length > 0 && !conFotos) return fallo(400, `Sube al menos ${MIN_FOTOS} fotos.`);
      if (!recorrido && !conFotos) {
        const propias = Array.from(subidas).filter((c) => !CASILLAS_APOYO.includes(c));
        if (propias.length < MINIMO_TOMAS) return fallo(400, `Sube tu video del recorrido, ${MIN_FOTOS} fotos o al menos ${MINIMO_TOMAS} tomas.`);
      }

      const pendientes = s.admin
        .from("videos_inmueble")
        .select("id", { count: "exact", head: true })
        .in("estado", ESTADOS_SIN_PAGAR)
        .neq("id", video.id);
      const { count } = video.agente_id
        ? await pendientes.eq("agente_id", video.agente_id)
        : video.invitado_hash
          ? await pendientes.eq("invitado_hash", video.invitado_hash)
          : { count: 0 };
      if ((count ?? 0) >= MAX_PREVIAS_SIN_PAGAR)
        return fallo(
          409,
          `Tienes ${count} videos sin desbloquear. Para enviar este, desbloquea o descarta uno de ellos.`,
          { limite: true }
        );

      const red = huellaRed(req);
      if (!video.agente_id && red && (await seExcede(s.admin, [{ clave: claveDe("pedidos", red), maximo: TOPES.pedidos }])))
        return fallo(429, "Hoy recibimos varios pedidos desde tu conexión. Escríbenos por WhatsApp y te ayudamos con este.");

      const ahora = new Date();
      const reenvio = video.estado === "rechazado";
      const r = await cambiarVideo(s.admin, video.id, EDITABLE, {
        estado: "recibido",
        enviado_at: ahora.toISOString(),
        motivo_rechazo: null,
        ...(contacto ? { ficha: { ...ficha, ...contacto } } : {}),
      });
      if (!r.ok) return fallo(409, r.mensaje);

      const entrega = entregaEstimada(ahora);
      const conAvisos = (tomas ?? []).filter((t) => t.revision !== "ok").length;
      const orden = casillasDe(ficha.tipo);
      const agente = contacto ? contacto.aviso_nombre : nombreAgente(s.perfil, s.email);
      const estilo = ESTILOS.find((e) => e.v === video.estilo)?.l ?? "Directo";
      const minutosCuenta = s.creadoEn ? Math.round((ahora.getTime() - Date.parse(s.creadoEn)) / 60000) : null;
      const cuentaNueva = minutosCuenta !== null && minutosCuenta >= 0 && minutosCuenta < 180;
      const enlace = `${origenDe(req)}/videos/${video.id}`;
      // Motor automático: edita solo (menos los pedidos con voz en off, que siguen a mano)
      const motor = video.voz_en_off ? null : await lanzarMotor(s.admin, video.id, red);
      await avisarLaura(
        [
          `<b>${reenvio ? "Material corregido" : "Nuevo video por editar"} · ${codigoVideo(video.id)}</b>`,
          contacto
            ? `Agente (sin cuenta): ${escaparHtml(agente)} · WhatsApp ${escaparHtml(contacto.aviso_whatsapp)}`
            : `Agente: ${escaparHtml(agente)}${s.perfil?.empresa && s.perfil.empresa !== agente ? ` (${escaparHtml(s.perfil.empresa)})` : ""}`,
          cuentaNueva ? `Agente nuevo: creó su cuenta hace ${Math.max(1, minutosCuenta ?? 1)} min para pedir este video.` : "",
          cuentaNueva && s.perfil?.telefono ? `Su WhatsApp: ${escaparHtml(s.perfil.telefono)}` : "",
          contacto ? `Enlace para mandarle cuando esté lista: ${escaparHtml(enlaceAgente(origenDe(req), video as { id: string; agente_id: string | null }))}` : "",
          `Inmueble: ${escaparHtml(tituloVideo(ficha))}`,
          conFotos
            ? `Material: ${fotos.length} fotos, sin video. Hay que armar el video con las fotos.`
            : recorrido
            ? `Material: un solo video del recorrido${recorrido.duracion ? ` de ${Math.round(Number(recorrido.duracion))} s` : ""} (${Math.round(Number(recorrido.tamano ?? 0) / 1048576)} MB). Hay que sacar las tomas.${conAvisos ? " Tiene avisos para revisar." : ""}`
            : `Material completo: ${subidas.size} tomas${conAvisos ? ` (${conAvisos} para revisar)` : ""}`,
          recorrido || conFotos ? "" : `Tomas: ${orden.filter((c) => subidas.has(c)).map((c) => CASILLAS[c].nombre).join(" · ")}`,
          `Estilo: ${estilo} · Voz en off: ${video.voz_en_off ? "sí" : "no"}`,
          `Entregar: ${formatoEntrega(entrega, ahora)}`,
          video.voz_en_off
            ? "Motor: no lo edita, porque pidió voz narrada. Hazlo a mano."
            : motor?.ok
              ? "Motor: ya lo está editando (unos 12 min). Te aviso cuando esté listo para aprobar."
              : `Motor: NO arrancó (${escaparHtml(motor?.motivo ?? "")}). Toca «Editar con el motor» para intentarlo otra vez.`,
          `<a href="${enlace}">${enlace}</a>`,
        ]
          .filter(Boolean)
          .join("\n"),
        { texto: "Abrir en el panel", url: enlace },
        video.voz_en_off || motor?.ok ? undefined : { texto: "Editar con el motor", callback: `vid_motor:${video.id}` }
      );
      return sinCache({ ok: true, entrega: formatoEntrega(entrega, ahora) });
    }

    // ── Descartar: libera el cupo y borra los archivos ──
    case "descartar": {
      const desde = ["borrador", "rechazado", "vista_previa"];
      if (soloPorEnlace(s, video)) return fallo(403, "Para descartar este video, escríbenos por WhatsApp.");
      if (!desde.includes(video.estado)) return fallo(409, "Este video no se puede descartar ahora.");
      const r = await cambiarVideo(s.admin, video.id, desde, {
        estado: "descartado",
        descartado_at: new Date().toISOString(),
      });
      if (!r.ok) return fallo(409, r.mensaje);
      const { data: tomas } = await s.admin.from("tomas_inmueble").select("ruta, partes").eq("video_id", video.id);
      await borrarArchivos(s.admin, BUCKET_TOMAS, (tomas ?? []).flatMap((t) => archivosDeToma(t)));
      const entregas = (video.entregas ?? {}) as Record<string, { ruta?: string }>;
      await borrarArchivos(s.admin, BUCKET_ENTREGAS, Object.values(entregas).map((e) => e?.ruta));
      await s.admin
        .from("videos_inmueble")
        .update({ peso_tomas: 0, peso_entregas: 0, tomas_borradas_at: new Date().toISOString(), entregas: {}, ruta_vista_previa: null })
        .eq("id", video.id)
        .select("id");
      if (video.estado === "vista_previa") {
        await avisarLaura(
          `<b>Vista previa descartada · ${codigoVideo(video.id)}</b>\n${escaparHtml(
            video.agente_id ? nombreAgente(s.perfil, s.email) : `${ficha.aviso_nombre ?? "El agente"} (WhatsApp ${ficha.aviso_whatsapp ?? "—"})`
          )} descartó ${escaparHtml(tituloVideo(ficha))} sin pagar. Vale la pena preguntarle por qué.`
        );
      }
      return sinCache({ ok: true });
    }

    default:
      return fallo(400, "Acción desconocida.");
  }
}
