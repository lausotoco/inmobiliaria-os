"use client";

/* ============================================================
   Píxel de Meta (Facebook / Instagram Ads)
   ------------------------------------------------------------
   Solo carga en las páginas públicas y en el portal de agentes,
   que es donde se miden las campañas. Nunca en el panel interno,
   los portafolios (/p/…), los acuerdos (/acuerdo/…) ni en entrar
   o cambiar la clave.

   Va sin eventos automáticos: Meta recibe solo la visita y las
   conversiones que el código manda a propósito (Lead,
   CompleteRegistration, SubmitApplication, Contact).

   Una ruta nueva no lleva píxel hasta que se agregue aquí.
   ============================================================ */

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const META_PIXEL_ID = "1661622884916619";

const RUTAS = new Set([
  "/",
  "/brokers",
  "/inmobiliaria",
  "/plataforma",
  "/marketing",
  "/video-inmueble",
  "/registro-broker",
  "/oportunidades",
  "/gracias",
  "/politica-de-datos",
  "/verificacion",
  "/inmuebles",
  "/broker",
]);
const PREFIJOS = ["/casas/", "/para/", "/inmuebles/", "/legal/", "/broker/"];

export function llevaPixel(ruta: string): boolean {
  return RUTAS.has(ruta) || PREFIJOS.some((p) => ruta.startsWith(p));
}

type Fbq = {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
};
type Ventana = Window & { fbq?: Fbq; _fbq?: Fbq; pixelKyrelo?: boolean };

/* El fragmento oficial de Meta, con la configuración antes de «init». */
function cargarPixel(w: Ventana) {
  if (w.pixelKyrelo) return;
  w.pixelKyrelo = true;
  if (!w.fbq) {
    const n = function (...args: unknown[]) {
      if (n.callMethod) n.callMethod.apply(n, args);
      else n.queue.push(args);
    } as Fbq;
    w.fbq = n;
    if (!w._fbq) w._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(s);
  }
  // Las visitas se cuentan aquí, ruta por ruta, no solas
  w.fbq.disablePushState = true;
  w.fbq("set", "autoConfig", false, META_PIXEL_ID);
  w.fbq("init", META_PIXEL_ID);
}

export default function PixelMeta() {
  const ruta = usePathname();

  useEffect(() => {
    const w = window as Ventana;
    if (!llevaPixel(ruta)) {
      // Se llegó aquí desde una página con píxel sin recargar: se
      // recarga para que esta página arranque sin él.
      if (w.pixelKyrelo) window.location.reload();
      return;
    }
    cargarPixel(w);
    w.fbq?.("track", "PageView");
  }, [ruta]);

  return null;
}
