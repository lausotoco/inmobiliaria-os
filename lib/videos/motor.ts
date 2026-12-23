// Motor automático de video por inmueble. Corre en GitHub (proyecto privado lausotoco/kyrelo-motor-video):
// cuando el agente envía su material, la plataforma lo dispara; el motor edita, sube las entregas y avisa a
// /api/videos/motor. El video NO se publica solo: Laura lo mira y toca «Aprobar» en Telegram.
// Llaves en Netlify: GITHUB_MOTOR_TOKEN (para disparar) y MOTOR_SECRETO (el motor lo manda al avisar).
// Sin GITHUB_MOTOR_TOKEN todo sigue como antes: Laura edita a mano.
import { timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TOPES, claveDe, seExcede } from "@/lib/limites";

const REPO_MOTOR = "lausotoco/kyrelo-motor-video";

/** Pide a GitHub que edite el video. Nunca lanza error: dice si arrancó y, si no, por qué. */
export async function dispararMotor(id: string): Promise<{ ok: boolean; motivo?: string }> {
  const token = process.env.GITHUB_MOTOR_TOKEN;
  if (!token) return { ok: false, motivo: "falta la variable GITHUB_MOTOR_TOKEN en Netlify" };
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO_MOTOR}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ event_type: "pedido", client_payload: { id } }),
    });
    if (r.status === 204) return { ok: true };
    if (r.status === 401) return { ok: false, motivo: "GitHub no aceptó el token (GITHUB_MOTOR_TOKEN vencido o mal copiado)" };
    if (r.status === 403 || r.status === 404)
      return { ok: false, motivo: "el token no tiene permiso sobre kyrelo-motor-video (Contents: Read and write)" };
    return { ok: false, motivo: `GitHub respondió ${r.status}` };
  } catch {
    return { ok: false, motivo: "no hubo conexión con GitHub" };
  }
}

/**
 * Lanza el motor cuando llega un pedido, si no se ha pasado ningún tope. Si se pasó, el pedido queda
 * recibido y espera a que Laura toque «Editar con el motor» (ese botón no tiene tope: decide ella).
 */
export async function lanzarMotor(admin: SupabaseClient, id: string, conexion?: string | null): Promise<{ ok: boolean; motivo?: string }> {
  const gasto = await gastoMotorMes(admin);
  if (gasto >= limiteMotorUsd()) return { ok: false, motivo: `ya se gastó el tope de Claude de este mes: US$${gasto.toFixed(2)}` };
  const mes = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 7);
  const pasado = await seExcede(admin, [
    ...(conexion ? [{ clave: claveDe("motor-conexion", conexion), maximo: TOPES.motorConexion }] : []),
    { clave: "motor-dia", maximo: TOPES.motorDia },
    { clave: `motor-mes:${mes}`, maximo: TOPES.motorMes, horas: 24 * 32 },
  ]);
  if (pasado) return { ok: false, motivo: pasado.startsWith("motor-mes") ? "ya se hicieron los videos automáticos de este mes" : "hoy llegaron más pedidos de lo normal, revisa si este es de verdad" };
  return dispararMotor(id);
}

/** Lo que el motor ha gastado de Claude en el mes, en dólares. */
export async function gastoMotorMes(admin: SupabaseClient): Promise<number> {
  const inicioMes = new Date(Date.now() - 5 * 3600000); // hora de Colombia
  inicioMes.setUTCDate(1);
  inicioMes.setUTCHours(5, 0, 0, 0); // 1.º del mes, medianoche en Colombia
  const { data } = await admin.from("videos_inmueble").select("motor").gte("edicion_at", inicioMes.toISOString());
  return (data ?? []).reduce((s, v) => s + (Number((v.motor as { costo_usd?: number } | null)?.costo_usd) || 0), 0);
}

/** El motor se identifica con el secreto compartido (MOTOR_SECRETO, igual en Netlify y en GitHub). */
export function secretoMotorValido(dado: string | null): boolean {
  const esperado = process.env.MOTOR_SECRETO;
  if (!esperado || !dado) return false;
  const [a, b] = [Buffer.from(dado), Buffer.from(esperado)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Tope de gasto de Claude del motor en el mes (dólares). Al pasar la mitad, Laura recibe un aviso. */
export function limiteMotorUsd(): number {
  const n = Number(process.env.LIMITE_MOTOR_USD ?? "15");
  return Number.isFinite(n) && n > 0 ? n : 15;
}

/** Enlace de WhatsApp con el mensaje para el agente (número colombiano de 10 dígitos). */
export function enlaceWhatsapp(numero: string | null | undefined, texto: string): string | null {
  const n = String(numero ?? "").replace(/\D/g, "");
  const completo = n.length === 10 ? `57${n}` : n.length === 12 && n.startsWith("57") ? n : null;
  return completo ? `https://wa.me/${completo}?text=${encodeURIComponent(texto)}` : null;
}
