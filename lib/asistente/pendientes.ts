// Rafael como mano derecha de Laura (27 dic 2026): que nada de lo que él promete se quede sin dueño.
//  · te están esperando: cuando alguien espera algo de Laura, se lo recuerda dos veces y luego sale en el parte;
//  · el parte de las 7 a. m. (y /hoy): a quién contestarle, qué visitas hay, a quién se le cierra WhatsApp hoy;
//  · «me interesa» marcado en la página del portafolio: le llega con el mensaje para el bróker;
//  · contestarle a un comprador respondiendo al aviso en Telegram, y que Rafael lo aprenda.
// Nada de esto usa Claude: no gasta saldo. Lo corre cada hora /api/whatsapp/recordatorios.

import type { SupabaseClient } from "@supabase/supabase-js";
import { avisarLauraBotones, escaparHtml } from "@/lib/telegram";
import { FUERA_DE_VENTANA, enviarTexto, numeroLocal } from "@/lib/whatsapp";
import { seExcede } from "@/lib/limites";
import { guardarRespuesta } from "@/lib/asistente/inmuebles";
import { HORA, VENTANA, avisarInteres, conPlata, deDia, esCortesia, faltaCalificar, guardar, noEscribirle, nombreDe, opcionesDe, pendienteDe, resumenDatos, yaContestado, type Conversacion, type Espera } from "@/lib/asistente/whatsapp";

const DIA = 24 * HORA;
const zona = { timeZone: "America/Bogota" } as const;
const quienEs = (c: Conversacion) => (c.datos?.nombre || c.nombre_perfil || numeroLocal(c.numero)).replace(/\s+/g, " ").trim();
const diaDe = (t: number) => new Date(t).toLocaleDateString("en-CA", zona); // 2027-01-15
const horaDe = (t: number) => new Date(t).toLocaleTimeString("es-CO", { ...zona, hour: "numeric", minute: "2-digit" });
/** «hoy a las 9:10 a. m.», «ayer a las…», «el viernes 15 de enero a las…» */
function cuando(t: number, ahora: number): string {
  const dia = diaDe(t);
  const nombre = dia === diaDe(ahora) ? "hoy" : dia === diaDe(ahora - DIA) ? "ayer" : dia === diaDe(ahora + DIA) ? "mañana" : `el ${new Date(t).toLocaleDateString("es-CO", { ...zona, weekday: "long", day: "numeric", month: "long" })}`;
  return `${nombre} a las ${horaDe(t)}`;
}
function hace(t: number, ahora: number): string {
  const h = Math.floor((ahora - t) / HORA);
  return h < 1 ? "hace menos de una hora" : h < 24 ? `hace ${h} ${h === 1 ? "hora" : "horas"}` : `hace ${Math.floor(h / 24)} ${h < 48 ? "día" : "días"}`;
}
const chat = (numero: string) => ({ text: "Abrir el chat", url: `https://wa.me/${numero}` });

/** Los chats de los últimos 30 días. */
async function chatsRecientes(admin: SupabaseClient, ahora: number): Promise<Conversacion[]> {
  const { data } = await admin.from("wa_conversaciones").select("*").gte("actualizado_en", new Date(ahora - 30 * DIA).toISOString());
  return (data ?? []) as Conversacion[];
}
const ultimaDe = (c: Conversacion) => [...(c.historial ?? [])].reverse().find((h) => h.de === "persona");

/**
 * Lo que la persona espera. Además de lo anotado, cuenta el mensaje que se quedó sin respuesta porque
 * algo se cortó a mitad de camino (lleva más de diez minutos y nadie dijo nada).
 */
function esperaDe(c: Conversacion, ahora: number): Espera | null {
  if (c.datos?.despedido) return null;
  if (c.datos?.espera) return c.datos.espera;
  const ultimo = (c.historial ?? [])[(c.historial ?? []).length - 1];
  const lleva = ahora - Date.parse(ultimo?.en ?? "");
  if (c.etapa === "pausado" || ultimo?.de !== "persona" || lleva < HORA / 6 || lleva > 2 * DIA || esCortesia(ultimo.texto)) return null;
  return { tipo: "fallo", que: "una respuesta: Rafael no alcanzó a contestarle", desde: ultimo.en, avisos: 0 };
}

const AFAN: Espera["tipo"][] = ["visita", "listo", "fallo"];
function tocaRecordar(c: Conversacion, e: Espera, ahora: number): boolean {
  if (!deDia(ahora) || e.avisos >= 2) return false;
  if (e.avisos === 1) return ahora - Date.parse(e.avisado ?? e.desde) >= 4 * HORA;
  return ahora - Date.parse(e.desde) >= (!c.datos?.espera ? 0 : AFAN.includes(e.tipo) || conPlata(c.datos ?? {}) ? HORA : 3 * HORA);
}

/** Rafael puede seguir solo cuando lo que falta es contestar; la hora de una visita o un dato solo los sabe Laura. */
const puedeSeguir = (c: Conversacion, e: Espera) => e.tipo === "mensaje" || e.tipo === "fallo" || (e.tipo === "laura" && c.etapa === "pausado");

export async function revisarPendientes(admin: SupabaseClient, ahora = Date.now()): Promise<number> {
  let avisos = 0;
  for (const c of await chatsRecientes(admin, ahora)) {
    const e = esperaDe(c, ahora);
    if (!e || !tocaRecordar(c, e, ahora)) continue;
    const dijo = ultimaDe(c);
    const limite = dijo ? Date.parse(dijo.en) + VENTANA : 0;
    const salio = await avisarLauraBotones(
      [
        `<b>${escaparHtml(quienEs(c))} te está esperando</b>`,
        [numeroLocal(c.numero), resumenDatos(c.datos ?? {})].filter(Boolean).map(escaparHtml).join(" · "),
        "",
        ...(e.tipo === "mensaje" ? [] : [`Espera: ${escaparHtml(e.que)}, ${hace(Date.parse(e.desde), ahora)}`]),
        ...(dijo ? [`Lo último que escribió, ${cuando(Date.parse(dijo.en), ahora)}: «${escaparHtml(dijo.texto.slice(0, 300))}»`] : []),
        "",
        limite > ahora
          ? `Responde a este mensaje y yo se lo mando (se puede hasta ${cuando(limite, ahora)}). Después, solo tú desde tu celular.`
          : "Ya pasaron 24 horas desde su último mensaje: escríbele tú desde tu celular.",
      ].join("\n"),
      [[chat(c.numero), { text: "Ya quedó", callback_data: `wa_ok:${c.numero}` }], ...(puedeSeguir(c, e) && limite > ahora ? [[{ text: "Que siga Rafael", callback_data: `wa_bot:${c.numero}` }]] : [])]
    );
    if (!salio) continue; // se intenta en la próxima revisión
    await admin.from("wa_conversaciones").update({ datos: { ...(c.datos ?? {}), espera: { ...e, avisos: e.avisos + 1, avisado: new Date(ahora).toISOString() } } }).eq("numero", c.numero).eq("actualizado_en", (c as Conversacion & { actualizado_en: string }).actualizado_en).select("numero");
    avisos++;
  }
  return avisos;
}

/** Laura tocó «Ya quedó»: deja de recordárselo. */
export async function yaQuedo(admin: SupabaseClient, numero: string): Promise<string> {
  const c = await conversacion(admin, numero);
  if (!c) return "No encontré esa conversación.";
  await admin.from("wa_conversaciones").update({ datos: yaContestado(c.datos ?? {}) }).eq("numero", numero).select("numero");
  return `Listo, ya no te recuerdo a ${quienEs(c)}.`;
}

async function conversacion(admin: SupabaseClient, numero: string): Promise<Conversacion | null> {
  const { data } = await admin.from("wa_conversaciones").select("*").eq("numero", numero).maybeSingle();
  return (data as Conversacion | null) ?? null;
}

// ── «Me interesa» en la página del portafolio ──
/** Lo que el comprador marca en su página se guarda directo en la base; aquí se le cuenta a Laura, una vez por inmueble. */
export async function revisarIntereses(admin: SupabaseClient, ahora = Date.now()): Promise<number> {
  if (!deDia(ahora)) return 0;
  const { data } = await admin
    .from("portafolio_items")
    .select("id, propiedad_id, portafolios(token, cliente_id, clientes(nombre))")
    .eq("reaccion", "interesa")
    .gte("reaccion_at", new Date(ahora - 14 * DIA).toISOString()); // una de ejemplo espera a que la persona termine de contar qué busca
  let avisos = 0;
  for (const it of (data ?? []) as unknown as { id: string; propiedad_id: string; portafolios: { token: string; cliente_id: string; clientes: { nombre: string } | null } | null }[]) {
    const pf = it.portafolios;
    if (!pf) continue;
    const { data: conv } = await admin.from("wa_conversaciones").select("*").eq("cliente_id", pf.cliente_id).maybeSingle();
    const c = conv as Conversacion | null;
    if (c && faltaCalificar(c, it.propiedad_id)) continue;
    if (await seExcede(admin, [{ clave: `aviso:interes:${it.id}`, maximo: 1, horas: 24 * 30 }])) continue;
    const opcion = (await opcionesDe(admin, pf.cliente_id))?.opciones.find((o) => o.item_id === it.id);
    if (!opcion) continue;
    await avisarInteres({ quien: c ? quienEs(c) : pf.clientes?.nombre ?? "tu comprador", numero: c?.numero ?? null, datos: c?.datos ?? {}, opcion, token: pf.token });
    avisos++;
  }
  return avisos;
}

// ── El parte del día ──
const MAXIMO = 8;
const seccion = (titulo: string, lineas: string[]) =>
  lineas.length ? [`<b>${titulo} (${lineas.length})</b>`, ...lineas.slice(0, MAXIMO).map((l) => `• ${l}`), ...(lineas.length > MAXIMO ? [`• y ${lineas.length - MAXIMO} más`] : []), ""] : [];

/** Lo que hay para hoy. null si no hay nada pendiente. */
export async function parteDelDia(admin: SupabaseClient, ahora = Date.now()): Promise<{ texto: string; botones: { text: string; url?: string; callback_data?: string }[][] } | null> {
  const chats = await chatsRecientes(admin, ahora);
  const botones: { text: string; url?: string; callback_data?: string }[][] = [];

  const hoy = diaDe(ahora);
  const { data: vs } = await admin
    .from("visitas")
    .select("fecha, clientes(nombre), propiedades(titulo, consecutivo)")
    .eq("estado", "programada")
    .gte("fecha", new Date(`${hoy}T00:00:00-05:00`).toISOString())
    .order("fecha", { ascending: true });
  const visitas = ((vs ?? []) as unknown as { fecha: string; clientes: { nombre: string } | null; propiedades: { titulo: string } | null }[])
    .filter((v) => v.fecha && diaDe(Date.parse(v.fecha)) === hoy)
    .map((v) => escaparHtml([horaDe(Date.parse(v.fecha)), v.clientes?.nombre, v.propiedades?.titulo].filter(Boolean).join(", ")));

  const esperan: string[] = [];
  const cierran: string[] = [];
  const sinOpciones: string[] = [];
  const sinMandar: string[] = [];
  for (const c of chats) {
    const e = esperaDe(c, ahora);
    if (e) {
      esperan.push(`${escaparHtml(quienEs(c))}: ${escaparHtml(e.tipo === "mensaje" ? `«${(ultimaDe(c)?.texto ?? e.que).slice(0, 90)}»` : e.que)}, ${hace(Date.parse(e.desde), ahora)}`);
      if (esperan.length <= 5) botones.push([{ text: `Abrir el chat con ${nombreDe(c) || numeroLocal(c.numero)}`.slice(0, 60), url: `https://wa.me/${c.numero}` }]);
    }
    const p = pendienteDe(c);
    const cierre = p ? p.ultimaPersona + VENTANA : 0;
    if (p && !e && cierre > ahora + HORA && diaDe(cierre) === hoy) {
      cierran.push(`${escaparHtml(quienEs(c))}, hasta las ${horaDe(cierre)} No ha contestado: ${escaparHtml(p.lista ? "lo que busca" : p.falta)}`);
      botones.push([{ text: `Recordarle a ${nombreDe(c) || numeroLocal(c.numero)}`.slice(0, 60), callback_data: `wa_rec:${c.numero}` }]);
    }
    if (c.etapa === "buscando" && c.cliente_id && !noEscribirle(c)) {
      const { data: pf } = await admin.from("portafolios").select("estado").eq("cliente_id", c.cliente_id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      const n = (await opcionesDe(admin, c.cliente_id))?.opciones.filter((o) => !c.datos?.ejemplos?.includes(o.propiedad_id)).length ?? 0; // las de ejemplo no cuentan
      if (!n) sinOpciones.push(`${escaparHtml(quienEs(c))}: ${escaparHtml(resumenDatos(c.datos ?? {}))}`);
      else if (pf?.estado === "borrador") {
        sinMandar.push(`${escaparHtml(quienEs(c))}: ${n} ${n === 1 ? "opción" : "opciones"}`);
        botones.push([{ text: `Mandarle las opciones a ${nombreDe(c) || "tu comprador"}`.slice(0, 60), callback_data: `pf_env:${c.cliente_id}` }]);
      }
    }
  }

  const cuerpo = [
    ...seccion("Visitas de hoy", visitas),
    ...seccion("Te esperan", esperan),
    ...seccion("Se les cierra WhatsApp hoy", cierran),
    ...seccion("Opciones aprobadas sin mandar", sinMandar),
    ...seccion("Compradores sin opciones", sinOpciones),
    ...(sinOpciones.length ? ["Para buscarles, abre Claude y escribe /buscar-inmuebles.", ""] : []),
  ];
  if (!cuerpo.length) return null;
  const ayer = chats.filter((c) => (c.historial ?? []).some((h) => h.de === "persona" && diaDe(Date.parse(h.en)) === diaDe(ahora - DIA)));
  if (ayer.length) cuerpo.push(`Ayer te ${ayer.length === 1 ? "escribió 1 persona" : `escribieron ${ayer.length} personas`}; ${ayer.filter((c) => conPlata(c.datos ?? {})).length} con la plata lista.`);
  const fecha = new Date(ahora).toLocaleDateString("es-CO", { ...zona, weekday: "long", day: "numeric", month: "long" });
  return { texto: [`<b>${fecha.charAt(0).toUpperCase() + fecha.slice(1)}</b>`, "", ...cuerpo].join("\n").trim(), botones: botones.slice(0, 10) };
}

/** El de las 7 a. m. sale una sola vez, y solo si hay algo que hacer. */
export async function mandarParte(admin: SupabaseClient, ahora = Date.now()): Promise<boolean> {
  if (new Date(ahora - 5 * HORA).getUTCHours() !== 7) return false;
  const parte = await parteDelDia(admin, ahora);
  if (!parte || (await seExcede(admin, [{ clave: `aviso:parte:${diaDe(ahora)}`, maximo: 1 }]))) return false;
  return avisarLauraBotones(parte.texto, parte.botones);
}

// ── Contestarle a un comprador desde Telegram ──
/** De quién habla un aviso: sale de sus botones o, si Telegram no los manda, del celular que trae escrito. Si habla de varias personas, «varios»: no se adivina. */
export function numeroDelAviso(aviso: { text?: string; reply_markup?: { inline_keyboard?: { url?: string; callback_data?: string }[][] } } | undefined): string | null {
  const deBotones = (aviso?.reply_markup?.inline_keyboard ?? []).flat().map((b) => /^https:\/\/wa\.me\/(\d{8,15})/.exec(b.url ?? "")?.[1] ?? /^wa_\w+:(\d{8,15})$/.exec(b.callback_data ?? "")?.[1]).filter(Boolean) as string[];
  const uno = (xs: string[]) => (new Set(xs).size > 1 ? "varios" : xs[0] ?? null);
  return deBotones.length ? uno(deBotones) : uno((aviso?.text?.match(/(?<!\d)3\d{9}(?!\d)/g) ?? []).map((x) => `57${x}`));
}

const SEPARA = "\n\n";
/** La pregunta y el inmueble con los que queda guardada: Laura los ve antes de tocar, y si cambian ya no se guarda. */
const seGuarda = (ref: string, que: string) => `Si lo guardas, queda en ${ref} como respuesta a «${que.replace(/\s+/g, " ").trim()}»`;
/** Le muestra a Laura lo que va a salir, antes de mandarlo. null si el aviso no es de un comprador. */
export async function prepararRespuesta(admin: SupabaseClient, numero: string, texto: string) {
  const c = await conversacion(admin, numero);
  if (!c) return null;
  const ref = c.datos?.inmueble_ref;
  const dato = c.datos?.espera?.tipo === "dato" && ref;
  const cierre = dato ? `. ${seGuarda(ref, c.datos.espera!.que)}` : "";
  const ojo = noEscribirle(c) ? "Ojo: pidió que no le escriban o no autorizó sus datos. " : "";
  return {
    texto: `${ojo}Le va a llegar a ${escaparHtml(quienEs(c))} (${escaparHtml(numeroLocal(numero))})${escaparHtml(cierre)}:${SEPARA}${escaparHtml(texto.trim().slice(0, 3500))}`,
    botones: [
      ...(dato ? [[{ text: `Mandar y guardar en ${ref}`, callback_data: `env_g:${numero}` }]] : []),
      [{ text: dato ? "Solo mandar" : "Mandar", callback_data: `env_m:${numero}` }, { text: "Cancelar", callback_data: "env_no" }],
    ],
  };
}

/** Laura tocó «Mandar». El texto viene en el mismo mensaje del botón: lo que ella vio es lo que sale. */
export async function mandarRespuesta(admin: SupabaseClient, numero: string, vista: string, guardarla: boolean): Promise<{ salio: boolean; mensaje: string; botones?: { text: string; url?: string; callback_data?: string }[][] }> {
  const texto = vista.slice(vista.indexOf(SEPARA) + SEPARA.length).trim();
  const c = vista.includes(SEPARA) && texto ? await conversacion(admin, numero) : null;
  if (!c) return { salio: false, mensaje: "No encontré ese mensaje o esa conversación. No mandé nada." };
  const e = c.datos?.espera;
  let guardada = "";
  if (guardarla && !(c.datos?.inmueble_ref && e?.tipo === "dato" && vista.slice(0, vista.indexOf(SEPARA)).includes(seGuarda(c.datos.inmueble_ref, e.que)))) guardada = " No lo guardé en la ficha: ya preguntó otra cosa.";
  else if (guardarla && c.datos?.inmueble_ref && e) {
    guardada = (await guardarRespuesta(admin, c.datos.inmueble_ref, e.que, texto)) ? ` Quedó guardado en ${c.datos.inmueble_ref}: la próxima vez Rafael lo contesta solo.` : " Ojo: no lo pude guardar en la ficha.";
  }
  const r = await enviarTexto(numero, texto);
  if (!r.ok) {
    const tarde = r.codigo === FUERA_DE_VENTANA;
    return {
      salio: false,
      mensaje: `${tarde ? "No salió: ya pasaron 24 horas desde su último mensaje. Mándalo tú desde tu celular, con el botón." : `No salió (${r.mensaje ?? "error"}). Mándalo tú con el botón.`}${guardada}`,
      botones: [[{ text: "Abrir WhatsApp con el mensaje", url: enlaceConTexto(numero, texto) }]],
    };
  }
  const hoy = (await conversacion(admin, numero)) ?? c; // pudo escribir mientras salía
  await guardar(admin, hoy, { historial: [...(hoy.historial ?? []), { de: "bot", texto, en: new Date().toISOString() }], datos: yaContestado(hoy.datos ?? {}) });
  const callado = c.etapa === "pausado";
  return {
    salio: true,
    mensaje: `Listo, ya le llegó a ${quienEs(c)}.${guardada}${callado ? " Rafael sigue callado en ese chat; si quieres que siga él, tócalo." : ""}`,
    botones: callado ? [[{ text: "Que siga Rafael", callback_data: `wa_bot:${numero}` }]] : undefined,
  };
}

/** Telegram no acepta enlaces muy largos: si el texto no cabe, abre solo el chat. */
export function enlaceConTexto(numero: string, texto: string): string {
  const completo = `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
  return completo.length <= 1900 ? completo : `https://wa.me/${numero}`;
}
