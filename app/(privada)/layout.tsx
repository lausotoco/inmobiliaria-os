import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { conCodigo } from "@/lib/supabase/codigo";
import Sidebar from "@/components/ui/Sidebar";

export default async function LayoutPrivado({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");
  const { data: perfil } = await supabase.from("profiles").select("rol").eq("id", user.id).maybeSingle();
  if (!perfil || perfil.rol === "broker") redirect("/broker");
  if (!(await conCodigo(supabase))) redirect("/codigo");

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Sidebar email={user.email ?? ""} />
      <main className="flex-1 overflow-x-hidden px-5 py-7 md:px-8 lg:px-10">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
