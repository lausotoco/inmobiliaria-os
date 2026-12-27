"use client";

// components/propiedades/PanelRafael.tsx
// Lo que Laura averigua al captar, para que Rafael (el asistente de WhatsApp) conteste solo.
// Se guarda en inmueble_ficha (SQL 24), que solo lee el equipo interno. Las preguntas y lo que
// recibe Rafael están en lib/captacion/ficha.ts.

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Propiedad } from "@/lib/types";
import { aNumero, aplica, CAMPOS, faltantes, GRUPOS, paraAgentes, TOTAL_DATOS, type Campo, type Valores } from "@/lib/captacion/ficha";

const inputCls =
  "mt-1 w-full rounded-lg border border-linea bg-fondo px-3 py-2 text-sm text-tinta outline-none transition focus:border-[#1A1A18]";

const enPropiedad = CAMPOS.filter((c) => c.en === "propiedad");
const dePropiedad = (p: Propiedad): Valores =>
  Object.fromEntries(enPropiedad.map((c) => [c.clave, String((p as unknown as Record<string, unknown>)[c.clave] ?? "")]));

const limpio = (v: Valores, campos: Campo[]) =>
  Object.fromEntries(campos.filter((c) => aplica(c, v) && v[c.clave]?.trim()).map((c) => [c.clave, v[c.clave].trim()]));

const dias = (iso: string) => Math.floor((Date.now() - new Date(`${iso}T12:00:00-05:00`).getTime()) / 86400000);

export default function PanelRafael({ propiedad, onCambio }: { propiedad: Propiedad; onCambio: () => void }) {
  const supabase = createClient();
  const caja = useRef<HTMLDivElement>(null);
  const [v, setV] = useState<Valores>(() => dePropiedad(propiedad));
  const [estado, setEstado] = useState<"cargando" | "listo" | "guardando" | "guardado">("cargando");
  const [cambios, setCambios] = useState(false);
  const [error, setError] = useState("");
  const [bloqueado, setBloqueado] = useState(false);

  useEffect(() => {
    if (!propiedad.es_captacion) return;
    let vivo = true;
    supabase
      .from("inmueble_ficha")
      .select("datos, privado")
      .eq("propiedad_id", propiedad.id)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (!vivo) return;
        if (err) {
          // Sin haber leído lo guardado no se puede guardar: se borraría
          setBloqueado(true);
          setError(/inmueble_ficha|schema cache/i.test(err.message) ? "Falta correr el SQL 24 en Supabase." : "No se pudo leer lo guardado. Recarga la página.");
        }
        if (data) setV((x) => ({ ...x, ...(data.datos as Valores), ...(data.privado as Valores) }));
        setEstado("listo");
        if (window.location.hash === "#rafael") caja.current?.scrollIntoView({ block: "start" });
      });
    return () => {
      vivo = false;
    };
  }, [propiedad.id, propiedad.es_captacion]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!propiedad.es_captacion) return null;

  const poner = (clave: string, valor: string) => {
    setV((x) => ({ ...x, [clave]: valor }));
    setCambios(true);
    setEstado("listo");
  };

  async function guardar() {
    setEstado("guardando");
    setError("");
    const ficha = await supabase
      .from("inmueble_ficha")
      .upsert({
        propiedad_id: propiedad.id,
        datos: limpio(v, CAMPOS.filter((c) => !c.en)),
        privado: limpio(v, CAMPOS.filter((c) => c.en === "privado")),
        actualizado_en: new Date().toISOString(),
      })
      .select("propiedad_id");
    const inmueble = ficha.error
      ? ficha
      : await supabase
          .from("propiedades")
          .update({
            ...Object.fromEntries(enPropiedad.map((c) => [c.clave, c.tipo === "numero" ? aNumero(v[c.clave]) : v[c.clave]?.trim() || null])),
            ...paraAgentes(v),
          })
          .eq("id", propiedad.id)
          .select("id");
    const err = ficha.error ?? inmueble.error;
    if (err || !ficha.data?.length || !inmueble.data?.length) {
      setEstado("listo");
      setError("No se guardó: " + (err?.message ?? "tu usuario no tiene permiso. Cierra sesión y vuelve a entrar."));
      return;
    }
    setCambios(false);
    setEstado("guardado");
    onCambio();
  }

  const faltan = faltantes(v, propiedad);
  const listos = TOTAL_DATOS - faltan.length;
  const avisos = [
    (v.lista_escriturar === "si" || v.hipoteca === "no") && !v.certificado_fecha
      ? "Falta la fecha del certificado de tradición. Sin ella, Rafael no dice que está libre para escriturar ni que no tiene hipoteca."
      : null,
    v.certificado_fecha && dias(v.certificado_fecha) > 30 ? "El certificado de tradición tiene más de 30 días. Saca uno nuevo antes de pautar." : null,
    (v.avisos ?? "").split("\n").some((l) => l.trim() && !/\d{6}/.test(l.split(/[?#]/)[0]))
      ? "Uno de los enlaces de los avisos no trae el código del portal. Ábrelo y copia la dirección completa."
      : null,
    v.lista_escriturar === "no" ? "No está libre para escriturar: no lo pautes hasta resolverlo." : null,
  ].filter(Boolean) as string[];

  const control = (c: Campo) => {
    const valor = v[c.clave] ?? "";
    if (c.tipo === "si_no" || c.tipo === "opciones") {
      const opciones: [string, string][] = c.tipo === "si_no" ? [["si", "Sí"], ["no", "No"]] : (c.opciones ?? []).map((o) => [o, o]);
      return (
        <select value={valor} onChange={(e) => poner(c.clave, e.target.value)} className={inputCls}>
          <option value="">Sin confirmar</option>
          {opciones.map(([x, l]) => (
            <option key={x} value={x}>{l}</option>
          ))}
        </select>
      );
    }
    if (c.tipo === "largo")
      return <textarea rows={2} value={valor} placeholder={c.ejemplo} onChange={(e) => poner(c.clave, e.target.value)} className={inputCls} />;
    return (
      <input
        type={c.tipo === "fecha" ? "date" : "text"}
        inputMode={c.tipo === "numero" ? "numeric" : undefined}
        value={valor}
        placeholder={c.ejemplo}
        onChange={(e) => poner(c.clave, e.target.value)}
        className={inputCls}
      />
    );
  };

  return (
    <div id="rafael" ref={caja} className="mt-6 scroll-mt-4 rounded-xl border border-linea bg-superficie p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-medium text-tinta">Datos para Rafael</p>
        {estado !== "cargando" && !bloqueado && (
          <p className={`text-xs font-medium ${faltan.length ? "text-[#B87333]" : "text-tinta"}`}>
            {listos} de {TOTAL_DATOS} listos
          </p>
        )}
      </div>
      <p className="mt-0.5 text-xs text-neutro">
        Con esto Rafael contesta solo. Si no sabes un dato, déjalo vacío: él dice que lo confirman y te avisa.
      </p>

      {estado === "cargando" ? (
        <p className="mt-5 text-xs text-neutro">Cargando…</p>
      ) : bloqueado ? (
        <p className="mt-4 text-xs text-[#8E3B31]">{error}</p>
      ) : (
        <>
          {faltan.length > 0 && <p className="mt-3 text-xs leading-relaxed text-neutro">Faltan: {faltan.join(", ")}.</p>}
          {avisos.map((a) => (
            <p key={a} className="mt-2 text-xs leading-relaxed text-[#8E3B31]">{a}</p>
          ))}

          {GRUPOS.map((g) => (
            <fieldset key={g.titulo} className="mt-5 border-t border-linea pt-4">
              <legend className="sr-only">{g.titulo}</legend>
              <p className="text-sm text-tinta">{g.titulo}</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {g.campos.filter((c) => aplica(c, v)).map((c) => (
                  <label key={c.clave} className="block text-xs text-neutro">
                    {c.pregunta}
                    {control(c)}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={guardar}
              disabled={estado === "guardando" || !cambios}
              className="rounded-full bg-[#1A1A18] px-5 py-2 text-xs font-semibold text-white transition hover:opacity-80 disabled:opacity-60"
            >
              {estado === "guardando" ? "Guardando…" : estado === "guardado" ? "Guardado ✓" : "Guardar datos para Rafael"}
            </button>
            {cambios && estado !== "guardando" && <p className="text-xs text-neutro">Tienes cambios sin guardar.</p>}
          </div>
          {error && <p className="mt-2 text-xs text-[#8E3B31]">{error}</p>}
        </>
      )}
    </div>
  );
}
