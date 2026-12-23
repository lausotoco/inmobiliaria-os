import Image from "next/image";
import { createClient } from "@/lib/supabase/server";
import { formatoCOP } from "@/lib/utils";
import { APP } from "@/lib/config";
import Carrusel from "@/components/portafolio/Carrusel";
import {
  ReaccionesProvider,
  Reaccion,
  ReaccionesCierre,
  type Reaccion as ReaccionGuardada,
} from "@/components/portafolio/Reacciones";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

/* eslint-disable @typescript-eslint/no-explicit-any */

// ── Estética: minimalismo editorial · quiet luxury · diseño suizo ──
// Paleta reducida: blanco cálido, negro profundo, grises suaves.
const C = {
  fondo: "#F1EFE8",
  negro: "#1A1A18",
  gris: "#5F5E5A",
  grisClaro: "#A8A69E",
  linea: "#E0DDD2",
  cobre: "#B87333",
};

export default async function PortafolioPublicoPage({ params: ruta }: Props) {
  const params = await ruta;
  const supabase = await createClient();

  const { data: portafolio, error } = await supabase.rpc(
    "portafolio_publico",
    { p_token: params.token }
  );

  if (error || !portafolio) {
    return (
      <main
        className="flex min-h-screen items-center justify-center px-6"
        style={{ backgroundColor: C.fondo, fontFamily: "Inter, sans-serif" }}
      >
        <div className="text-center">
          <p
            className="text-2xl font-semibold tracking-tight"
            style={{ color: C.negro }}
          >
            Este portafolio no está disponible
          </p>
          <p className="mt-3 text-sm" style={{ color: C.gris }}>
            El enlace puede ser incorrecto o haber sido retirado.
          </p>
        </div>
      </main>
    );
  }

  const propiedades: any[] = portafolio.propiedades ?? [];

  // Reacciones ya guardadas (para que se vean igual al recargar)
  const reaccionesIniciales: Record<string, ReaccionGuardada> = {};
  for (const p of propiedades) {
    if (p.reaccion === "interesa") {
      reaccionesIniciales[p.id] = { interesa: true, motivo: null };
    } else if (p.reaccion === "no_interesa") {
      reaccionesIniciales[p.id] = { interesa: false, motivo: p.reaccion_motivo ?? null };
    }
  }

  // Agrupar: las que le gustaron pasan a "Propiedades con visita agendada"
  const agendadas = propiedades.filter((p: any) => p.estatus === "le gustó");
  const resto = propiedades.filter((p: any) => p.estatus !== "le gustó");
  let numero = 0;
  const conNumero = (p: any) => ({ ...p, __num: ++numero });
  const lista: any[] = [
    ...(agendadas.length > 0
      ? [{ __seccion: "Propiedades con visita agendada" }]
      : []),
    ...agendadas.map((p: any) => ({ ...conNumero(p), __agendada: true })),
    ...(agendadas.length > 0 && resto.length > 0
      ? [{ __seccion: "Selección de propiedades" }]
      : []),
    ...resto.map(conNumero),
  ];

  const primerNombre =
    (portafolio.cliente_nombre as string | null)?.split(" ")[0] ?? "";
  const waDigits = APP.whatsapp.replace(/\D/g, "");

  function urlImagen(ruta: string) {
    return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/propiedades/${ruta}`;
  }

  return (
    <main
      className="min-h-screen antialiased"
      style={{
        backgroundColor: C.fondo,
        color: C.negro,
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
      <div className="mx-auto max-w-2xl px-6 sm:px-8">
        {/* ── Cabecera editorial ── */}
        <header className="pb-16 pt-20 sm:pt-28">
          <Image
            src="/kyrelo-logo.png"
            alt={APP.marca}
            width={497}
            height={441}
            priority
            className="mb-10 h-16 w-auto"
          />
          <p
            className="text-[11px] font-semibold uppercase"
            style={{ color: C.cobre, letterSpacing: "0.28em" }}
          >
            Portafolio privado
          </p>

          <h1
            className="mt-6 text-[40px] font-bold leading-[1.04] sm:text-[56px]"
            style={{ letterSpacing: "-0.035em" }}
          >
            {portafolio.titulo || `Selección para ${primerNombre}`}
          </h1>

          {portafolio.mensaje_personal && (
            <p
              className="mt-8 max-w-md text-[15px] font-light leading-[1.8]"
              style={{ color: C.gris }}
            >
              {portafolio.mensaje_personal}
            </p>
          )}

          <div
            className="mt-12 flex items-baseline justify-between border-t pt-5"
            style={{ borderColor: C.linea }}
          >
            <p
              className="text-[11px] font-medium uppercase"
              style={{ color: C.grisClaro, letterSpacing: "0.14em" }}
            >
              {propiedades.length} propiedad{propiedades.length !== 1 ? "es" : ""}
            </p>
            <p
              className="text-[11px] font-medium uppercase"
              style={{ color: C.grisClaro, letterSpacing: "0.14em" }}
            >
              {APP.marca}
            </p>
          </div>
        </header>

        {/* ── Propiedades ── */}
        <ReaccionesProvider
          token={params.token}
          total={propiedades.length}
          inicial={reaccionesIniciales}
        >
        <div className="space-y-24 pb-24">
          {lista.map((p: any) => {
            if (p.__seccion) {
              return (
                <div key={p.__seccion} className="!mt-16 first:!mt-0">
                  <p
                    className="border-b pb-4 text-[11px] font-semibold uppercase"
                    style={{
                      color: C.negro,
                      borderColor: C.linea,
                      letterSpacing: "0.28em",
                    }}
                  >
                    {p.__seccion}
                  </p>
                </div>
              );
            }
            const imgs: string[] = (p.imagenes ?? []).map((r: string) =>
              urlImagen(r)
            );
            const amenidades: string[] = p.amenidades ?? [];

            const mapsQuery = encodeURIComponent(
              [p.direccion, p.barrio, p.ciudad, "Colombia"]
                .filter(Boolean)
                .join(", ")
            );

            const waTexto = encodeURIComponent(
              `Hola, me interesa la propiedad "${p.titulo ?? `nº ${p.__num}`}" del portafolio que me compartiste.`
            );

            const datos = [
              { v: p.area ? `${p.area} m²` : null, k: "Área" },
              { v: p.habitaciones, k: "Habitaciones" },
              { v: p.banos, k: "Baños" },
              { v: p.parqueaderos, k: "Parqueaderos" },
              {
                v: p.administracion ? formatoCOP(p.administracion) : null,
                k: "Administración",
              },
              { v: p.estrato ? `Estrato ${p.estrato}` : null, k: "Estrato" },
            ].filter((d) => d.v !== null && d.v !== undefined);

            return (
              <article key={p.id}>
                {/* Número editorial */}
                <div className="mb-5 flex items-baseline justify-between">
                  <span className="flex items-baseline gap-3">
                    <span
                      className="text-[11px] font-semibold"
                      style={{ color: C.grisClaro, letterSpacing: "0.14em" }}
                    >
                      {String(p.__num).padStart(2, "0")}
                    </span>
                    {p.__agendada && (
                      <span
                        className="rounded-full border px-3 py-1 text-[10px] font-semibold uppercase"
                        style={{
                          borderColor: C.negro,
                          color: C.negro,
                          letterSpacing: "0.14em",
                        }}
                      >
                        Visita agendada
                      </span>
                    )}
                  </span>
                  <span
                    className="text-[11px] font-medium uppercase"
                    style={{ color: C.grisClaro, letterSpacing: "0.14em" }}
                  >
                    {[p.barrio, p.ciudad].filter(Boolean).join(" · ")}
                  </span>
                </div>

                {/* Imagen */}
                <div className="overflow-hidden rounded-[6px]">
                  <Carrusel imagenes={imgs} alt={p.titulo ?? "Propiedad"} />
                </div>

                {/* Precio + título */}
                <div className="mt-8">
                  <p
                    className="text-[32px] font-bold leading-none sm:text-[38px]"
                    style={{ letterSpacing: "-0.03em" }}
                  >
                    {formatoCOP(p.precio)}
                  </p>
                  <h2
                    className="mt-3 text-[17px] font-medium"
                    style={{ letterSpacing: "-0.01em" }}
                  >
                    {p.titulo || "Propiedad"}
                  </h2>
                </div>

                {/* Datos — tabla suiza */}
                {datos.length > 0 && (
                  <div
                    className="mt-8 grid grid-cols-2 gap-x-8 sm:grid-cols-3"
                  >
                    {datos.map((d) => (
                      <div
                        key={d.k}
                        className="border-t py-3.5"
                        style={{ borderColor: C.linea }}
                      >
                        <p
                          className="text-[10px] font-medium uppercase"
                          style={{ color: C.grisClaro, letterSpacing: "0.12em" }}
                        >
                          {d.k}
                        </p>
                        <p className="mt-1 text-[14px] font-semibold">{d.v}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Nota personal */}
                {p.nota && (
                  <p
                    className="mt-8 border-l pl-5 text-[14px] font-light italic leading-[1.8]"
                    style={{ borderColor: C.negro, color: C.gris }}
                  >
                    {p.nota}
                  </p>
                )}

                {/* Descripción */}
                {p.descripcion && (
                  <p
                    className="mt-8 max-w-xl text-[14px] font-light leading-[1.85]"
                    style={{ color: C.gris }}
                  >
                    {p.descripcion}
                  </p>
                )}

                {/* Amenidades — línea editorial */}
                {amenidades.length > 0 && (
                  <p
                    className="mt-6 text-[12px] font-light leading-[2]"
                    style={{ color: C.grisClaro, letterSpacing: "0.02em" }}
                  >
                    {amenidades.join("  ·  ")}
                  </p>
                )}

                {/* Reacción del comprador: se guarda sin login */}
                <Reaccion
                  propiedadId={p.id}
                  waHref={waDigits ? `https://wa.me/${waDigits}?text=${waTexto}` : null}
                />

                {/* Acciones */}
                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${mapsQuery}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border px-8 py-3.5 text-center text-[13px] font-medium transition-colors duration-300"
                    style={{ borderColor: C.linea, color: C.negro }}
                  >
                    Ver ubicación
                  </a>
                </div>
              </article>
            );
          })}
          <ReaccionesCierre />
        </div>
        </ReaccionesProvider>

        {/* ── Pie ── */}
        <footer
          className="border-t pb-16 pt-12 text-center"
          style={{ borderColor: C.linea }}
        >
          <p
            className="text-[15px] font-semibold"
            style={{ letterSpacing: "-0.01em" }}
          >
            {APP.marca}
          </p>
          {waDigits && (
            <a
              href={`https://wa.me/${waDigits}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 inline-block rounded-full border px-8 py-3 text-[13px] font-medium transition-colors duration-300"
              style={{ borderColor: C.linea, color: C.negro }}
            >
              Escribirme por WhatsApp
            </a>
          )}
          <p
            className="mt-10 text-[10px] font-medium uppercase"
            style={{ color: C.grisClaro, letterSpacing: "0.18em" }}
          >
            Preparado exclusivamente para {portafolio.cliente_nombre ?? "ti"}
          </p>
        </footer>
      </div>
    </main>
  );
}
