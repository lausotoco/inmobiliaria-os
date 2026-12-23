import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * true si en esta sesión ya se escribió el código del celular.
 * Se llama después de getUser(), que es quien confirma que la sesión es buena.
 * El equipo de KYRELO lo necesita siempre; los agentes entran solo con su contraseña.
 */
export async function conCodigo(supabase: SupabaseClient): Promise<boolean> {
  try {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    return data?.currentLevel === "aal2";
  } catch {
    return false; // lo que no se puede confirmar, no entra
  }
}
