// Cada hora: revisa qué compradores dejaron de contestar y le avisa a Laura por Telegram.
import { createHash } from "node:crypto";

export default async () => {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return new Response("falta TELEGRAM_BOT_TOKEN");
  const clave = createHash("sha256").update(`${token}|recordatorios`).digest("hex");
  const r = await fetch("https://kyrelocorp.com/api/whatsapp/recordatorios", { method: "POST", headers: { "x-kyrelo-clave": clave } });
  return new Response(`${r.status} ${await r.text()}`);
};

export const config = { schedule: "0 * * * *" };
