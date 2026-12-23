"use client";

// Copia de seguridad: baja a este computador todos los datos y las fotos de los inmuebles.
// Se arma aquí mismo, en el navegador; no pasa por ningún otro servicio.

import { useEffect, useState } from "react";
import { armarZip, type Archivo } from "@/lib/zip";
import { api } from "@/lib/videos/subir";

type Fila = Record<string, unknown>;
type Foto = { ruta: string; url: string };

const MARCA = "kyrelo_ultima_copia";
const EN_EXCEL: Record<string, string> = {
  clientes: "Compradores",
  requerimientos: "Requerimientos",
  leads_compradores: "Formulario de la página",
  propiedades: "Inmuebles",
  negocios: "Negocios",
  visitas: "Visitas",
  tareas: "Tareas",
  wa_conversaciones: "Conversaciones de WhatsApp",
};

const aBytes = (t: string) => new TextEncoder().encode(t);
const pedir = <T,>(cuerpo: unknown) => intentar(() => api<T>("/api/respaldo", "POST", cuerpo));

async function intentar<T>(f: () => Promise<T>, veces = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= veces) throw e;
      await new Promise((r) => setTimeout(r, 800 * i));
    }
  }
}

/** Hace la tarea con cada uno, de a cuatro a la vez. La lista puede crecer mientras tanto. Si uno falla, paran todos. */
async function deACuatro<T>(lista: T[], hacer: (x: T) => Promise<void>) {
  let i = 0;
  let enCurso = 0;
  let falla: unknown = null;
  const trabajar = async () => {
    while (!falla && (i < lista.length || enCurso > 0)) {
      if (i >= lista.length) {
        await new Promise((r) => setTimeout(r, 50));
        continue;
      }
      const x = lista[i++];
      enCurso++;
      try {
        await hacer(x);
      } catch (e) {
        falla ??= e;
      } finally {
        enCurso--;
      }
    }
  };
  await Promise.all([1, 2, 3, 4].map(trabajar));
  if (falla) throw falla;
}

function enCsv(filas: Fila[]): string {
  const columnas = Object.keys(filas[0] ?? {});
  const celda = (v: unknown) => {
    let t = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    // Excel ejecuta lo que empieza por estos signos: se deja como texto
    if (/^[=+\-@\t\r]/.test(t) && !/^[+-]?\d+([.,]\d+)?$/.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  };
  return "\uFEFF" + [columnas.map(celda), ...filas.map((f) => columnas.map((c) => celda(f[c])))].map((l) => l.join(";")).join("\r\n");
}

export default function Respaldo() {
  const [paso, setPaso] = useState("");
  const [error, setError] = useState("");
  const [listo, setListo] = useState("");
  const [ultima, setUltima] = useState<number | null>(null);

  useEffect(() => setUltima(Number(localStorage.getItem(MARCA)) || null), []);

  async function descargar() {
    setError("");
    setListo("");
    setPaso("Preparando la copia…");
    try {
      const { permiso, tablas } = await api<{ permiso: string; tablas: string[] }>("/api/respaldo", "POST", { accion: "empezar" });
      const archivos: Archivo[] = [];
      const cuentas: string[] = [];
      let registros = 0;

      const guardar = (tabla: string, filas: Fila[]) => {
        archivos.push({ nombre: `datos/${tabla}.json`, datos: aBytes(JSON.stringify(filas, null, 1)) });
        if (EN_EXCEL[tabla] && filas.length) archivos.push({ nombre: `para abrir en Excel/${EN_EXCEL[tabla]}.csv`, datos: aBytes(enCsv(filas)) });
        cuentas.push(`${tabla}: ${filas.length}`);
        registros += filas.length;
      };

      let van = 0;
      await deACuatro([...tablas], async (tabla) => {
        const filas: Fila[] = [];
        for (;;) {
          const r = await pedir<{ filas: Fila[]; total: number; noExiste?: boolean }>({ accion: "tabla", permiso, tabla, desde: filas.length });
          if (r.noExiste) break;
          filas.push(...r.filas);
          if (filas.length >= r.total) break;
          if (!r.filas.length) throw new Error("Una parte de los datos llegó incompleta. Inténtalo de nuevo.");
        }
        guardar(tabla, filas);
        setPaso(`Datos: ${++van} de ${tablas.length}`);
      });
      const usuarios = await pedir<{ filas: Fila[] }>({ accion: "cuentas", permiso });
      guardar("cuentas_de_acceso", usuarios.filas);

      setPaso("Buscando las fotos…");
      const fotos: Foto[] = [];
      const carpetas = [""];
      await deACuatro(carpetas, async (carpeta) => {
        for (let desde: number | null = 0; desde !== null; ) {
          const r: { carpetas: string[]; fotos: Foto[]; sigue: number | null } = await pedir({ accion: "carpeta", permiso, carpeta, desde });
          carpetas.push(...r.carpetas);
          fotos.push(...r.fotos);
          desde = r.sigue;
        }
      });
      const faltaron: string[] = [];
      let bajadas = 0;
      await deACuatro([...fotos], async (f) => {
        try {
          const datos = await intentar(async () => {
            const r = await fetch(f.url, { cache: "no-store" });
            if (!r.ok) throw new Error(String(r.status));
            return new Uint8Array(await r.arrayBuffer());
          });
          archivos.push({ nombre: `fotos/${f.ruta.split("/").filter((p) => p && p !== "." && p !== "..").join("/")}`, datos });
        } catch {
          faltaron.push(f.ruta);
        }
        setPaso(`Fotos: ${++bajadas} de ${fotos.length}`);
      });

      const hoy = new Date();
      const fecha = hoy.toLocaleDateString("en-CA");
      const buenas = fotos.length - faltaron.length;
      archivos.unshift({
        nombre: "LEEME.txt",
        datos: aBytes(
          [
            `COPIA DE SEGURIDAD DE KYRELO · ${hoy.toLocaleString("es-CO")}`,
            "",
            "Tiene datos personales de tus clientes. Guárdala en tu computador y no la mandes por WhatsApp ni por correo.",
            "",
            `Registros: ${registros}`,
            `Fotos de inmuebles: ${buenas} de ${fotos.length}`,
            ...(faltaron.length ? ["Fotos que no se pudieron bajar:", ...faltaron.map((f) => `  ${f}`)] : []),
            "",
            "No incluye las contraseñas de las cuentas ni los videos por inmueble.",
            "Para mirar tus datos: carpeta «para abrir en Excel».",
            "Para recuperar algo que se borró: dile a Claude «recupera esto de la copia» y dale este archivo.",
            "",
            "Lo que hay en la carpeta «datos»:",
            ...cuentas.sort().map((c) => `  ${c}`),
          ].join("\r\n")
        ),
      });

      const nombre = `KYRELO - copia ${fecha}.zip`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(armarZip(archivos, hoy));
      a.download = nombre;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);

      if (faltaron.length) {
        setError(`Se descargaron todos los datos, pero ${faltaron.length === 1 ? "faltó 1 foto" : `faltaron ${faltaron.length} fotos`}. Vuelve a intentarlo en un rato.`);
      } else {
        localStorage.setItem(MARCA, String(hoy.getTime()));
        setUltima(hoy.getTime());
        setListo(`Quedó en tus Descargas como «${nombre}»: ${registros} registros y ${buenas} fotos.`);
      }
    } catch (e) {
      setError(`No se descargó la copia. ${(e as Error).message}`);
    } finally {
      setPaso("");
    }
  }

  const dias = ultima ? Math.floor((Date.now() - ultima) / 86400000) : null;

  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[#A8A69E]">Seguridad</p>
      <h1 className="mt-2 text-[40px] font-bold leading-none tracking-tight">Copia de seguridad</h1>
      <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-[#5F5E5A]">
        Descarga a tu computador todos los datos de la plataforma y las fotos de los inmuebles. Hazlo una vez por semana: si algo se borra, con esta copia se recupera.
      </p>

      <p className={`mt-6 text-[13px] ${dias === null || dias > 7 ? "font-semibold text-[#B87333]" : "text-[#5F5E5A]"}`}>
        {dias === null
          ? "Todavía no has hecho una copia desde este navegador."
          : dias === 0
            ? "La última copia es de hoy."
            : `La última copia fue hace ${dias} ${dias === 1 ? "día" : "días"}.${dias > 7 ? " Ya toca otra." : ""}`}
      </p>

      <button
        onClick={descargar}
        disabled={!!paso}
        className="mt-5 rounded-full bg-[#1A1A18] px-6 py-3 text-sm font-medium text-white transition hover:opacity-80 disabled:opacity-60"
      >
        {paso || "Descargar copia"}
      </button>
      {paso && <p className="mt-3 text-[13px] text-[#5F5E5A]">No cierres esta página hasta que termine.</p>}
      {listo && <p role="status" className="mt-5 max-w-xl text-[14px] font-medium text-[#1A1A18]">{listo}</p>}
      {error && <p role="alert" className="mt-5 max-w-xl text-[14px] font-medium text-red-700">{error}</p>}

      <p className="mt-10 max-w-xl border-t border-[#E0DDD2] pt-5 text-[13px] leading-relaxed text-[#5F5E5A]">
        El archivo tiene datos personales de tus clientes. Guárdalo en tu computador y no lo mandes por WhatsApp ni por correo. No incluye las contraseñas ni los videos por inmueble.
      </p>
    </div>
  );
}
