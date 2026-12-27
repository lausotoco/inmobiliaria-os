// Seguir trabajando después de contestar el aviso (WhatsApp y Telegram esperan pocos segundos).
// waitUntil es de Netlify; si no está (por ejemplo, en el computador), devuelve null y se trabaja antes de contestar.
type Seguir = (tarea: Promise<unknown>) => void;

export function seguirAparte(): Seguir | null {
  const contexto = (globalThis as { Netlify?: { context?: { waitUntil?: Seguir } | null } }).Netlify?.context;
  return contexto?.waitUntil ? (tarea) => contexto.waitUntil!(tarea) : null;
}
