"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { APP } from "@/lib/config";

// Segundo paso para entrar al panel: el código de 6 números del celular.
// La primera vez muestra el cuadro (QR) para guardarlo; después solo lo pide.

type Paso = { factorId: string; qr?: string; clave?: string };

export default function CodigoPage() {
  const [paso, setPaso] = useState<Paso | null>(null);
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const empezo = useRef(false);

  useEffect(() => {
    if (empezo.current) return;
    empezo.current = true;
    preparar();
  }, []);

  async function preparar() {
    setError(null);
    const { mfa } = createClient().auth;
    const { data, error } = await mfa.listFactors();
    if (error) return setError("No se pudo abrir este paso. Recarga la página.");
    const listo = data.totp[0]; // solo trae los ya confirmados
    if (listo) return setPaso({ factorId: listo.id });

    // Un intento anterior sin terminar no sirve: se empieza de nuevo
    for (const f of data.all.filter((x) => x.status !== "verified")) await mfa.unenroll({ factorId: f.id });
    const nuevo = await mfa.enroll({ factorType: "totp", issuer: "KYRELO", friendlyName: `Celular ${Date.now()}` });
    if (nuevo.error)
      return setError(
        nuevo.error.code === "mfa_totp_enroll_not_enabled"
          ? "El código del celular está apagado en Supabase. Avísale a Claude con esta pantalla."
          : "No se pudo crear el código. Recarga la página."
      );
    setPaso({ factorId: nuevo.data.id, qr: nuevo.data.totp.qr_code, clave: nuevo.data.totp.secret });
  }

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    if (!paso) return;
    setError(null);
    setCargando(true);
    const { error } = await createClient().auth.mfa.challengeAndVerify({ factorId: paso.factorId, code: codigo });
    if (error) {
      setCargando(false);
      setCodigo("");
      setError(
        error.status === 429
          ? "Van muchos intentos seguidos. Espera un minuto y vuelve a probar."
          : error.code === "mfa_verification_failed"
            ? paso.qr
              ? "Ese código no es. Si recargaste la página, guarda otra vez este cuadro en tu celular y escribe el código nuevo."
              : "Ese código no es. Espera a que cambie en tu celular y escribe el nuevo."
            : "No se pudo revisar el código. Recarga la página y prueba otra vez."
      );
      return;
    }
    // Carga completa: el servidor vuelve a revisar la sesión, ya con el código
    window.location.assign("/dashboard");
  }

  async function salir() {
    await createClient().auth.signOut({ scope: "local" });
    window.location.assign("/login");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F1EFE8] px-6 py-12">
      <div className="w-full max-w-sm">
        <div className="text-center">
          <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[#A8A69E]">Segundo paso</p>
          <h1 className="mt-4 text-[28px] font-bold tracking-tight text-[#1A1A18]">{APP.nombre}</h1>
        </div>

        <div className="mt-10 border-t border-[#E0DDD2] pt-8">
          {!paso && !error && <p className="text-center text-[14px] text-[#5F5E5A]">Un momento…</p>}

          {paso?.qr && (
            <div className="text-[14px] leading-relaxed text-[#1A1A18]">
              <p className="font-semibold">Guarda el código en tu celular. Se hace una sola vez.</p>
              <p className="mt-2 text-[13px] text-[#8E3B31] md:hidden">Abre esta página en un computador: así puedes apuntarle con la cámara.</p>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[#5F5E5A]">
                <li>Abre la cámara de tu iPhone y apunta al cuadro.</li>
                <li>Toca el aviso que sale y guárdalo en Contraseñas.</li>
                <li>Escribe aquí abajo los 6 números que te muestra.</li>
              </ol>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={paso.qr} alt="Cuadro para guardar el código en tu celular" width={208} height={208} className="mx-auto mt-6 h-52 w-52 rounded-lg bg-white p-2" />
              <details className="mt-4 text-[12px] text-[#5F5E5A]">
                <summary className="cursor-pointer text-center underline underline-offset-4">¿No funciona la cámara?</summary>
                <p className="mt-3">En Contraseñas o en Google Authenticator elige escribir la clave a mano y copia esta:</p>
                <p className="mt-2 select-all break-all rounded-lg bg-white px-3 py-2 font-mono text-[12px] text-[#1A1A18]">{paso.clave}</p>
                <p className="mt-2">Es secreta: no la mandes por mensaje ni le tomes pantallazo.</p>
              </details>
            </div>
          )}

          {paso && (
            <form onSubmit={confirmar} className={paso.qr ? "mt-8" : ""}>
              <label className="block">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#5F5E5A]">Código de tu celular</span>
                <input
                  type="text"
                  name="codigo"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  title="Son 6 números"
                  required
                  autoFocus
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="mt-2 w-full rounded-lg border border-[#E0DDD2] bg-white px-4 py-3 text-center text-[22px] tracking-[0.4em] text-[#1A1A18] outline-none transition placeholder:text-[#C9C9C3] focus:border-[#1A1A18]"
                  placeholder="000000"
                />
              </label>
              <button
                type="submit"
                disabled={cargando || codigo.length !== 6}
                className="mt-6 w-full rounded-full bg-[#1A1A18] py-3.5 text-[13px] font-semibold tracking-[0.02em] text-white transition-all duration-300 hover:opacity-80 disabled:opacity-50"
              >
                {cargando ? "Revisando…" : "Entrar"}
              </button>
            </form>
          )}

          {error && <p className="mt-5 border-l-2 border-[#8E3B31] pl-4 text-[13px] text-[#8E3B31]">{error}</p>}

          <div className="mt-6 text-center">
            <button type="button" onClick={salir} className="text-[12px] text-[#5F5E5A] underline underline-offset-4 transition hover:text-[#1A1A18]">
              Salir y entrar con otra cuenta
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
