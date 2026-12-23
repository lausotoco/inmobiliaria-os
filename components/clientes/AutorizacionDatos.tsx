"use client";

// La autorización de datos de un cliente (Ley 1581): cuándo la dio, por dónde y con qué frase.
// Si no hay, Laura la registra aquí cuando el cliente se la dé.

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { FORMAS, PREGUNTA_LAURA, constancia, guardarAutorizacion, type Forma } from "@/lib/autorizaciones";

type Guardada = { canal: string; como: string | null; texto: string | null; autorizado_en: string };

const campo =
  "mt-1.5 w-full rounded-lg border border-linea bg-fondo px-3 py-2.5 text-sm text-tinta outline-none transition focus:border-bosque focus:ring-2 focus:ring-bosque-suave";

const DE_PALABRA = ["llamada", "en persona"];
const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Bogota" });
const hoy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

/** El día que Laura escogió. Si es hoy, la hora de ahora; si fue antes, el mediodía de ese día. */
export function diaDeAutorizacion(dia: string): string {
  return dia && dia < hoy() ? new Date(`${dia}T12:00:00-05:00`).toISOString() : new Date().toISOString();
}

/** Las dos preguntas. Las usan la ficha y el formulario de cliente nuevo. */
export function PreguntaAutorizacion({ onForma, conTodaviaNo = false }: { onForma?: (f: string) => void; conTodaviaNo?: boolean }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <label className="block text-sm font-medium text-tinta">
        ¿Cómo te autorizó a usar sus datos?{conTodaviaNo ? " *" : ""}
        <select name="autorizo_como" required={conTodaviaNo} defaultValue="" onChange={(e) => onForma?.(e.target.value)} className={campo}>
          <option value="">Escoge una</option>
          {Object.entries(FORMAS).map(([valor, texto]) => (
            <option key={valor} value={valor}>
              {texto}
            </option>
          ))}
          {conTodaviaNo && <option value="no">Todavía no me ha autorizado</option>}
        </select>
      </label>
      <label className="block text-sm font-medium text-tinta">
        ¿Qué día?
        <input name="autorizo_dia" type="date" defaultValue={hoy()} max={hoy()} className={campo} />
      </label>
      <p className="text-xs leading-relaxed text-neutro sm:col-span-2">Para pedírsela: «{PREGUNTA_LAURA.texto}»</p>
    </div>
  );
}

export default function AutorizacionDatos({ clienteId, nombre, whatsapp }: { clienteId: string; nombre: string; whatsapp: string | null }) {
  const [guardada, setGuardada] = useState<Guardada | null | undefined>(undefined); // undefined: aún no se sabe
  const [forma, setForma] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const supabase = createClient();
    const [mia, calificacion] = await Promise.all([
      supabase.from("autorizaciones").select("canal, como, texto, autorizado_en").eq("cliente_id", clienteId).order("autorizado_en", { ascending: false }).limit(1),
      supabase.from("calificaciones").select("autorizacion_fecha, autorizacion_version").eq("cliente_id", clienteId).maybeSingle(),
    ]);
    if (mia.data?.length) return setGuardada(mia.data[0]);
    const c = calificacion.data;
    if (c?.autorizacion_fecha) return setGuardada({ canal: c.autorizacion_version?.startsWith("verbal") ? "laura" : "pagina", como: "llamada", texto: null, autorizado_en: c.autorizacion_fecha });
    setGuardada(mia.error ? undefined : null);
  }, [clienteId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function guardar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setGuardando(true);
    setAviso(null);
    const quedo = await guardarAutorizacion(createClient(), {
      canal: "laura",
      como: String(fd.get("autorizo_como")) as Forma,
      telefono: whatsapp,
      cliente_id: clienteId,
      ...PREGUNTA_LAURA,
      autorizado_en: diaDeAutorizacion(String(fd.get("autorizo_dia") ?? "")),
    });
    if (quedo) await cargar();
    else setAviso("No se pudo guardar. Intenta otra vez.");
    setGuardando(false);
  }

  if (guardada === undefined) return null;

  if (guardada) {
    const por =
      guardada.canal === "whatsapp"
        ? "por WhatsApp, con el asistente"
        : guardada.canal === "pagina"
          ? "en el formulario de la página"
          : { mensaje: "por mensaje", llamada: "en una llamada", "en persona": "en persona", formulario: "en un formulario" }[guardada.como ?? ""] ?? "";
    const numero = (whatsapp ?? "").replace(/\D/g, "");
    return (
      <div className="mt-4 text-sm text-neutro">
        <p>
          Autorizó el uso de sus datos el {fecha(guardada.autorizado_en)} {por}.{" "}
          {guardada.canal === "laura" && DE_PALABRA.includes(guardada.como ?? "") && numero && (
            <a
              href={`https://wa.me/${numero.length === 10 ? `57${numero}` : numero}?text=${encodeURIComponent(constancia(nombre))}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-bosque underline underline-offset-4"
            >
              Dejarle constancia por WhatsApp
            </a>
          )}
        </p>
        {guardada.canal === "whatsapp" && guardada.texto && <p className="mt-1 text-xs italic">Leyó: «{guardada.texto}»</p>}
      </div>
    );
  }

  return (
    <form onSubmit={guardar} className="mt-4 rounded-lg border border-[#EBDBC8] bg-[#F6EFE4] p-4">
      <p className="mb-3 text-sm font-medium text-tinta">Falta guardar su autorización de datos</p>
      <PreguntaAutorizacion onForma={setForma} />
      {aviso && <p className="mt-3 text-sm text-[#8E3B31]">{aviso}</p>}
      <button type="submit" disabled={!forma || guardando} className="mt-4 rounded-lg bg-bosque px-5 py-2.5 text-sm font-medium text-white transition hover:bg-bosque-oscuro disabled:opacity-60">
        {guardando ? "Guardando…" : "Guardar autorización"}
      </button>
    </form>
  );
}
